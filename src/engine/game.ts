import { activePerk } from './milestones.ts';
import { currentActor, legalActions, nurseryExchangeBlocked, sameAction, seatAt, upcomingEvents } from './legal.ts';
import { nextInt, seedToState, shuffled } from './rng.ts';
import { ATTRIBUTES, createRuleset } from './ruleset.ts';
import { countAttribute, countAttributeTypes } from './scoring.ts';
import type {
  Action, CardId, GameEvent, GameState, LogEntry, ParkId, PlayerId, PlayerState, Resume, Ruleset, StepResult,
} from './types.ts';

export interface NewGameOptions {
  playerCount: number;
  seed: string | number;
  ruleset?: Ruleset;
  /** 指定各座位的公园；省略则随机。 */
  parks?: readonly ParkId[];
}

export function newGame(opts: NewGameOptions): StepResult {
  const ruleset = opts.ruleset ?? createRuleset();
  const { config } = ruleset;
  const [min = 3, max = 6] = config.players;
  const n = opts.playerCount;
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`人数须为 ${min}–${max}：${n}`);
  }
  if (opts.parks && (opts.parks.length !== n || new Set(opts.parks).size !== n || opts.parks.some((p) => !ruleset.parks[p]))) {
    throw new Error('公园身份须与人数一致、有效且不重复');
  }

  const holder = { rng: seedToState(opts.seed) };
  // 即使指定了公园也照常洗牌，使其余随机结果不受影响
  const randomParks = shuffled(holder, Object.keys(ruleset.parks)).slice(0, n);
  const deck = shuffled(holder, Object.keys(ruleset.cards));
  const eventDeck = shuffled(holder, Object.keys(ruleset.events)).slice(0, config.rounds);
  if (eventDeck.length < config.rounds) throw new Error('事件牌不足');
  if (config.starting_planted > config.starting_hand) throw new Error('开局种植张数不能多于起始手牌');

  const players = (opts.parks ?? randomParks).map((park): PlayerState => ({
    park, hand: [], planted: [], eventPoints: 0, milestones: {}, milestonePoints: 0, abilityUsed: false, trades: 0, proposals: 0, knownEvents: [],
  }));
  for (let i = 0; i < config.starting_hand; i++) for (const p of players) p.hand.push(deck.pop()!);

  const s: GameState = {
    ruleset, seed: String(opts.seed), rng: holder.rng,
    round: 0, phase: 'opening', startPlayer: 0, cursor: 0, turn: null, pending: null, milestones: [], resume: null,
    players, deck, discard: [], nursery: [], eventDeck, currentEvent: '', pastEvents: [], log: [],
  };
  const events: GameEvent[] = [];
  if (config.starting_planted > 0) {
    s.pending = { type: 'opening', queue: players.map((_, i) => i), chosen: players.map(() => null) };
  } else {
    startFirstRound(s, events);
  }
  return { state: s, events };
}

/** 执行一个动作，返回新状态；不修改传入的状态。非法动作抛出错误。 */
export function applyAction(state: GameState, action: Action): StepResult {
  const actor = currentActor(state);
  if (actor === null) throw new Error('游戏已结束');
  if (!legalActions(state).some((a) => sameAction(a, action))) {
    throw new Error(`非法动作：玩家${actor} ${JSON.stringify(action)}`);
  }
  const s = cloneState(state);
  s.log.push({ player: actor, action });
  const events: GameEvent[] = [];
  perform(s, actor, action, events);
  return { state: s, events };
}

/** 用同样的开局参数和动作日志重放整局。 */
export function replay(opts: NewGameOptions, log: readonly LogEntry[]): GameState {
  return log.reduce((s, e) => applyAction(s, e.action).state, newGame(opts).state);
}

function cloneState(s: GameState): GameState {
  return {
    ...s,
    turn: s.turn && { ...s.turn },
    pending: clonePending(s.pending),
    milestones: s.milestones.slice(),
    players: s.players.map((p) => ({
      ...p, milestones: { ...p.milestones }, hand: p.hand.slice(), planted: p.planted.slice(), knownEvents: p.knownEvents.slice(),
    })),
    deck: s.deck.slice(),
    discard: s.discard.slice(),
    nursery: s.nursery.slice(),
    eventDeck: s.eventDeck.slice(),
    pastEvents: s.pastEvents.slice(),
    log: s.log.slice(),
  };
}

function clonePending(p: GameState['pending']): GameState['pending'] {
  if (!p) return null;
  if (p.type === 'opening') return { ...p, queue: p.queue.slice(), chosen: p.chosen.slice() };
  return 'queue' in p ? { ...p, queue: p.queue.slice() } : { ...p };
}

// ---------- 牌的移动 ----------

function remove(zone: CardId[], card: CardId): void {
  const i = zone.indexOf(card);
  if (i < 0) throw new Error(`找不到牌：${card}`);
  zone.splice(i, 1);
}

function move(from: CardId[], to: CardId[], card: CardId): void {
  remove(from, card);
  to.push(card);
}

function draw(s: GameState, ev: GameEvent[]): CardId | undefined {
  if (s.deck.length === 0 && s.discard.length > 0) {
    s.deck = shuffled(s, s.discard);
    s.discard = [];
    ev.push({ type: 'deck_reshuffled', cards: s.deck.length });
  }
  return s.deck.pop();
}

function refillNursery(s: GameState, ev: GameEvent[]): void {
  while (s.nursery.length < s.ruleset.config.nursery) {
    const card = draw(s, ev);
    if (!card) return;
    s.nursery.push(card);
  }
}

function exchange(s: GameState, player: PlayerId, give: CardId[], take: CardId[], ev: GameEvent[]): void {
  const hand = s.players[player]!.hand;
  for (const c of take) remove(s.nursery, c);
  for (const c of give) move(hand, s.nursery, c);
  hand.push(...take);
  ev.push({ type: 'exchanged', player, give, take });
}

// ---------- 里程碑 ----------

/** 已种植的牌变化后调用：找出首次达标的属性。全部选完（或没有）后从 resume 继续。 */
function checkMilestones(s: GameState, resume: Resume, ev: GameEvent[]): void {
  const { milestone_enabled, milestone_threshold } = s.ruleset.config;
  s.resume = resume;
  if (milestone_enabled) {
    // 当前行动者先选，其余按座位顺序
    const first = s.phase === 'turn' ? s.cursor : 0;
    s.players.forEach((_, i) => {
      const player = seatAt(s, first + i);
      const p = s.players[player]!;
      for (const attribute of ATTRIBUTES) {
        if (!p.milestones[attribute] && countAttribute(s.ruleset, p.planted, attribute) >= milestone_threshold) {
          s.milestones.push({ player, attribute });
        }
      }
    });
  }
  continueAfterMilestones(s, ev);
}

function continueAfterMilestones(s: GameState, ev: GameEvent[]): void {
  if (s.milestones.length > 0) return;
  const resume = s.resume;
  s.resume = null;
  if (resume === 'start') return startFirstRound(s, ev);
  if (resume === 'skill') drawAfterSkill(s, seatAt(s, s.cursor), ev);
  settleTurn(s, ev);
}

/** 先锋能力：技能（含庇护和被抵消的技能）结算后抽牌。 */
function drawAfterSkill(s: GameState, player: PlayerId, ev: GameEvent[]): void {
  const perk = activePerk(s.ruleset, s.players[player]!, 'draw_after_skill');
  if (perk && drawToHand(s, player, perk.cards, ev) > 0) ev.push({ type: 'perk', player, attribute: perk.attribute });
}

function drawToHand(s: GameState, player: PlayerId, n: number, ev: GameEvent[]): number {
  for (let i = 0; i < n; i++) {
    const card = draw(s, ev);
    if (!card) return i;
    s.players[player]!.hand.push(card);
    ev.push({ type: 'drew', player, card, visibleTo: [player] });
  }
  return n;
}

// ---------- 流程 ----------

/** 开局种植之后：翻苗圃、定起始玩家，进入第一轮。 */
function startFirstRound(s: GameState, ev: GameEvent[]): void {
  refillNursery(s, ev);
  s.startPlayer = nextInt(s, s.players.length);
  startRound(s, ev);
}

function startRound(s: GameState, ev: GameEvent[]): void {
  s.round++;
  s.currentEvent = s.eventDeck.pop()!;
  for (const p of s.players) {
    p.trades = 0;
    p.proposals = 0;
    p.knownEvents.shift();
  }
  ev.push({ type: 'event_revealed', round: s.round, event: s.currentEvent });
  s.phase = 'trade';
  s.cursor = 0;
  settleTrade(s, ev);
}

/** 跳过无法提议的玩家；全部轮完后进入行动阶段。 */
function settleTrade(s: GameState, ev: GameEvent[]): void {
  while (s.cursor < s.players.length) {
    if (legalActions(s).length > 1) return;
    s.cursor++;
  }
  s.phase = 'turn';
  s.cursor = 0;
  startTurn(s, ev);
}

function startTurn(s: GameState, ev: GameEvent[]): void {
  const player = seatAt(s, s.cursor);
  drawToHand(s, player, 1, ev);
  const e = s.ruleset.events[s.currentEvent]!.effect;
  s.turn = {
    exchangeOpen: !nurseryExchangeBlocked(s),
    actionLeft: true,
    extraPlants: e.type === 'extra_plant' ? e.cards : 0,
    acted: false,
  };
  const perk = activePerk(s.ruleset, s.players[player]!, 'draw_discard');
  const extra = perk ? drawToHand(s, player, perk.cards, ev) : 0;
  if (perk && extra > 0) {
    ev.push({ type: 'perk', player, attribute: perk.attribute });
    s.pending = { type: 'draw_discard', player, cards: extra };
    return;
  }
  settleTurn(s, ev);
}

/** 除结束回合外无事可做时，自动结束。 */
function settleTurn(s: GameState, ev: GameEvent[]): void {
  if (legalActions(s).every((a) => a.type === 'end_turn')) endTurn(s, ev);
}

function endTurn(s: GameState, ev: GameEvent[]): void {
  s.turn = null;
  s.cursor++;
  if (s.cursor < s.players.length) startTurn(s, ev);
  else resolveEvent(s, ev);
}

function endRound(s: GameState, ev: GameEvent[]): void {
  s.pending = null;
  s.pastEvents.push(s.currentEvent);
  s.startPlayer = seatAt(s, 1);
  if (s.round >= s.ruleset.config.rounds) {
    s.phase = 'over';
    ev.push({ type: 'game_over' });
  } else {
    startRound(s, ev);
  }
}

// ---------- 事件结算 ----------

function resolveEvent(s: GameState, ev: GameEvent[]): void {
  s.phase = 'event';
  s.cursor = 0;
  const rs = s.ruleset;
  const e = rs.events[s.currentEvent]!.effect;
  const seats = s.players.map((_, i) => seatAt(s, i));

  switch (e.type) {
    case 'most':
      return awardMost(s, e.points, (p) => countAttribute(rs, p.planted, e.attribute), ev);
    case 'most_attribute_types':
      return awardMost(s, e.points, (p) => countAttributeTypes(rs, p.planted), ev);
    case 'storm': {
      const queue: PlayerId[] = [];
      for (const i of seats) {
        const p = s.players[i]!;
        const perk = activePerk(rs, p, 'shelter');
        if (perk) ev.push({ type: 'perk', player: i, attribute: perk.attribute });
        // 两项都做不到的玩家不受影响
        else if (p.hand.length >= e.discard || p.planted.length >= e.or_lose_planted) queue.push(i);
      }
      s.pending = { type: 'storm', queue };
      return settleQueue(s, ev);
    }
    case 'pass_left_random': {
      // 先全部抽出，再同时交付
      const passed = s.players.map((p) => shuffled(s, p.hand).slice(0, e.cards));
      passed.forEach((cards, from) => {
        const to = (from + 1) % s.players.length;
        for (const c of cards) move(s.players[from]!.hand, s.players[to]!.hand, c);
        if (cards.length) ev.push({ type: 'passed_left', player: from, to, cards, visibleTo: [from, to] });
      });
      return endRound(s, ev);
    }
    case 'extra_plant':
      return endRound(s, ev); // 效果已在行动阶段生效
  }
}

function awardMost(s: GameState, points: number, measure: (p: PlayerState) => number, ev: GameEvent[]): void {
  const actual = s.players.map(measure);
  const perks = s.players.map((p, i) => (actual[i]! > 0 ? activePerk(s.ruleset, p, 'event_count') : null));
  const values = actual.map((v, i) => v + (perks[i]?.plus ?? 0));
  const top = Math.max(...values);
  const winners = top > 0 ? values.flatMap((v, i) => (v === top ? [i] : [])) : [];
  // 只有靠加成才得分时才提示
  const topActual = Math.max(...actual);
  for (const player of winners) {
    const perk = perks[player];
    if (perk && (actual[player]! < topActual || values.some((v, i) => i !== player && v === top))) {
      ev.push({ type: 'perk', player, attribute: perk.attribute });
    }
  }
  award(s, winners, points, ev);
}

function award(s: GameState, winners: PlayerId[], points: number, ev: GameEvent[]): void {
  for (const player of winners) addPoints(s, player, points, 'event', ev);
  s.pending = {
    type: 'event_bonus',
    queue: points > 0
      ? winners.filter((i) => {
          const p = s.players[i]!;
          return !p.abilityUsed && s.ruleset.abilities.parks[p.park]?.type === 'event_bonus';
        })
      : [],
  };
  settleQueue(s, ev);
}

function addPoints(s: GameState, player: PlayerId, points: number, reason: 'event' | 'ability', ev: GameEvent[]): void {
  s.players[player]!.eventPoints += points;
  ev.push({ type: 'points', player, points, reason });
}

function settleQueue(s: GameState, ev: GameEvent[]): void {
  if (s.pending && 'queue' in s.pending && s.pending.queue.length > 0) return;
  endRound(s, ev);
}

function nextInQueue(s: GameState, ev: GameEvent[]): void {
  if (s.pending && 'queue' in s.pending) s.pending.queue.shift();
  settleQueue(s, ev);
}

// ---------- 执行动作 ----------

function perform(s: GameState, actor: PlayerId, a: Action, ev: GameEvent[]): void {
  const me = s.players[actor]!;
  switch (a.type) {
    case 'open': {
      const p = s.pending;
      if (p?.type !== 'opening') break;
      p.chosen[actor] = a.cards;
      p.queue.shift();
      if (p.queue.length > 0) return;
      s.pending = null;
      p.chosen.forEach((cards, player) => {
        const owner = s.players[player]!;
        for (const c of cards!) move(owner.hand, owner.planted, c);
        ev.push({ type: 'opened', player, cards: cards! });
      });
      return checkMilestones(s, 'start', ev);
    }

    case 'milestone':
      s.milestones = s.milestones.filter((m) => m.player !== actor || m.attribute !== a.attribute);
      me.milestones[a.attribute] = a.choice;
      if (a.choice === 'points') me.milestonePoints += s.ruleset.config.milestone_points;
      ev.push({ type: 'milestone', player: actor, attribute: a.attribute, choice: a.choice });
      return continueAfterMilestones(s, ev);

    case 'trade_pass':
      s.cursor++;
      return settleTrade(s, ev);

    case 'trade_propose':
      me.proposals++;
      s.pending = { type: 'trade_answer', from: actor, to: a.to, give: a.give };
      ev.push({ type: 'trade_proposed', player: actor, to: a.to, give: a.give, visibleTo: [actor, a.to] });
      return;

    case 'trade_answer': {
      const p = s.pending;
      if (p?.type !== 'trade_answer') break;
      if (a.give !== null) {
        s.pending = { type: 'trade_confirm', from: p.from, to: p.to, give: p.give, get: a.give };
        return;
      }
      return finishTrade(s, p.from, p.to, null, ev);
    }

    case 'trade_confirm': {
      const p = s.pending;
      if (p?.type !== 'trade_confirm') break;
      return finishTrade(s, p.from, p.to, a.accept ? p : null, ev);
    }

    case 'exchange':
      s.turn!.exchangeOpen = false;
      exchange(s, actor, a.give, a.take, ev);
      if (a.give.length > s.ruleset.abilities.nurseryExchangeCards) {
        ev.push({ type: 'perk', player: actor, attribute: activePerk(s.ruleset, me, 'nursery_exchange')!.attribute });
      }
      return settleTurn(s, ev);

    case 'plant': {
      move(me.hand, me.planted, a.card);
      ev.push({ type: 'planted', player: actor, card: a.card, from: 'hand' });
      if (s.pending?.type === 'must_plant') {
        s.pending = null; // 资源调配附带的种植，行动次数已扣
        return checkMilestones(s, 'skill', ev);
      } else {
        const t = s.turn!;
        t.exchangeOpen = false;
        t.acted = true;
        // 先用额外种植次数，使玩家种植后仍可发动技能
        if (t.extraPlants > 0) t.extraPlants--;
        else t.actionLeft = false;
      }
      return checkMilestones(s, 'turn', ev);
    }

    case 'skill': {
      const t = s.turn!;
      t.exchangeOpen = false;
      t.actionLeft = false;
      t.acted = true;
      ev.push({ type: 'skill_used', player: actor, skill: a.skill, card: a.card });
      if (a.skill === 'rigenerazione') {
        move(s.discard, me.planted, a.take);
        move(me.hand, s.discard, a.card);
        ev.push({ type: 'planted', player: actor, card: a.take, from: 'discard' });
        return checkMilestones(s, 'skill', ev);
      }
      move(me.hand, s.discard, a.card);
      switch (a.skill) {
        case 'propagazione':
          move(s.nursery, me.planted, a.take);
          ev.push({ type: 'planted', player: actor, card: a.take, from: 'nursery' });
          refillNursery(s, ev);
          return checkMilestones(s, 'skill', ev);
        case 'scambio':
          exchange(s, actor, a.give, a.take, ev);
          s.pending = { type: 'must_plant', player: actor };
          return;
        case 'trapianto':
          // 总是询问对方，以免“没有响应窗口”泄露对方手牌
          s.pending = { type: 'trapianto', from: actor, to: a.target, own: a.own, theirs: a.theirs };
          ev.push({ type: 'trapianto_declared', player: actor, to: a.target, own: a.own, theirs: a.theirs });
          return;
      }
      return;
    }

    case 'ability':
      useAbility(s, actor, ev);
      switch (a.ability) {
        case 'take_from_nursery':
          move(s.nursery, me.hand, a.take);
          ev.push({ type: 'took', player: actor, card: a.take, from: 'nursery' });
          refillNursery(s, ev);
          break;
        case 'take_from_discard':
          move(s.discard, me.hand, a.take);
          ev.push({ type: 'took', player: actor, card: a.take, from: 'discard' });
          break;
        case 'exchange':
          exchange(s, actor, a.give, a.take, ev);
          break;
        case 'extra_plant': {
          const rule = s.ruleset.abilities.parks[me.park]!;
          if (rule.type === 'extra_plant') s.turn!.extraPlants += rule.cards;
          break;
        }
        case 'order_events': {
          const rule = s.ruleset.abilities.parks[me.park]!;
          if (rule.type === 'order_events') me.knownEvents = upcomingEvents(s, rule.cards);
          s.pending = { type: 'order_events', player: actor };
          ev.push({ type: 'events_seen', player: actor, events: me.knownEvents.slice(), visibleTo: [actor] });
          return;
        }
      }
      return settleTurn(s, ev);

    case 'order_events':
      s.eventDeck.splice(-a.order.length, a.order.length, ...a.order.toReversed());
      me.knownEvents = a.order.slice();
      s.pending = null;
      return settleTurn(s, ev);

    case 'end_turn':
      return endTurn(s, ev);

    case 'respond':
      return respond(s, actor, a, ev);

    case 'discard':
      for (const c of a.cards) move(me.hand, s.discard, c);
      ev.push({ type: 'discarded', player: actor, cards: a.cards });
      if (s.pending?.type === 'draw_discard') {
        s.pending = null;
        return settleTurn(s, ev);
      }
      return nextInQueue(s, ev);

    case 'lose_planted':
      for (const c of a.cards) move(me.planted, s.discard, c);
      ev.push({ type: 'lost_planted', player: actor, cards: a.cards });
      return nextInQueue(s, ev);

    case 'event_bonus': {
      const rule = s.ruleset.abilities.parks[me.park];
      if (a.use && rule?.type === 'event_bonus') {
        useAbility(s, actor, ev);
        addPoints(s, actor, rule.points, 'ability', ev);
      }
      return nextInQueue(s, ev);
    }
  }
  throw new Error(`动作与状态不符：${a.type}`);
}

function useAbility(s: GameState, player: PlayerId, ev: GameEvent[]): void {
  const p = s.players[player]!;
  p.abilityUsed = true;
  ev.push({ type: 'ability_used', player, park: p.park });
}

function finishTrade(
  s: GameState, from: PlayerId, to: PlayerId, deal: { give: CardId; get: CardId } | null, ev: GameEvent[],
): void {
  const a = s.players[from]!;
  const b = s.players[to]!;
  s.pending = null;
  if (deal) {
    move(a.hand, b.hand, deal.give);
    move(b.hand, a.hand, deal.get);
    for (const player of [from, to]) {
      const p = s.players[player]!;
      p.trades++;
      if (p.trades > s.ruleset.config.trades_per_round) {
        ev.push({ type: 'perk', player, attribute: activePerk(s.ruleset, p, 'trades')!.attribute });
      }
    }
    ev.push({ type: 'trade_done', player: from, to, give: deal.give, get: deal.get, visibleTo: [from, to] });
  } else {
    ev.push({ type: 'trade_failed', player: from, to });
  }
  settleTrade(s, ev);
}

function respond(s: GameState, actor: PlayerId, a: Extract<Action, { type: 'respond' }>, ev: GameEvent[]): void {
  const me = s.players[actor]!;
  const p = s.pending!;
  const blocked = a.with !== 'pass';
  if (a.with === 'protezione') {
    move(me.hand, s.discard, a.card);
    ev.push({ type: 'skill_used', player: actor, skill: 'protezione', card: a.card });
  } else if (a.with === 'ability') {
    useAbility(s, actor, ev);
  }
  if (a.with !== 'pass') {
    ev.push({ type: 'blocked', player: actor, by: a.with, what: p.type === 'trapianto' ? 'trapianto' : 'event' });
  }

  if (p.type === 'trapianto') {
    s.pending = null;
    if (!blocked) {
      const from = s.players[p.from]!;
      move(from.planted, me.planted, p.own);
      move(me.planted, from.planted, p.theirs);
      ev.push({ type: 'trapianto_done', player: p.from, to: actor, own: p.own, theirs: p.theirs });
    }
    if (a.with === 'protezione') drawAfterSkill(s, actor, ev);
    return checkMilestones(s, 'skill', ev);
  }

  if (a.with === 'protezione') drawAfterSkill(s, actor, ev);
  nextInQueue(s, ev);
}

