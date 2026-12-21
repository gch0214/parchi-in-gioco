import { currentActor, legalActions, nurseryExchangeBlocked, sameAction, seatAt, upcomingEvents } from './legal.ts';
import { nextInt, seedToState, shuffled } from './rng.ts';
import { createRuleset } from './ruleset.ts';
import { countAttribute, countAttributeTypes, countSpecies } from './scoring.ts';
import type {
  Action, CardId, GameEvent, GameState, LogEntry, ParkId, PlayerId, PlayerState, Ruleset, StepResult,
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
  const { rules } = ruleset;
  const n = opts.playerCount;
  if (!Number.isInteger(n) || n < rules.minPlayers || n > rules.maxPlayers) {
    throw new Error(`人数须为 ${rules.minPlayers}–${rules.maxPlayers}：${n}`);
  }
  if (opts.parks && (opts.parks.length !== n || new Set(opts.parks).size !== n || opts.parks.some((p) => !ruleset.parks[p]))) {
    throw new Error('公园身份须与人数一致、有效且不重复');
  }

  const holder = { rng: seedToState(opts.seed) };
  // 即使指定了公园也照常洗牌，使其余随机结果不受影响
  const randomParks = shuffled(holder, Object.keys(ruleset.parks)).slice(0, n);
  const deck = shuffled(holder, Object.keys(ruleset.cards));
  const eventDeck = shuffled(holder, Object.keys(ruleset.events)).slice(0, rules.rounds);
  if (eventDeck.length < rules.rounds) throw new Error('事件牌不足');
  const startPlayer = nextInt(holder, n);

  const players = (opts.parks ?? randomParks).map((park): PlayerState => ({
    park, hand: [], planted: [], eventPoints: 0, abilityUsed: false, trades: 0, proposals: 0, knownEvents: [],
  }));
  for (let i = 0; i < rules.startingHand; i++) for (const p of players) p.hand.push(deck.pop()!);

  const s: GameState = {
    ruleset, seed: String(opts.seed), rng: holder.rng,
    round: 0, phase: 'trade', startPlayer, cursor: 0, turn: null, pending: null,
    players, deck, discard: [], nursery: [], eventDeck, currentEvent: '', pastEvents: [], log: [],
  };
  const events: GameEvent[] = [];
  refillNursery(s, events);
  startRound(s, events);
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
    pending: s.pending && ('queue' in s.pending ? { ...s.pending, queue: s.pending.queue.slice() } : { ...s.pending }),
    players: s.players.map((p) => ({
      ...p, hand: p.hand.slice(), planted: p.planted.slice(), knownEvents: p.knownEvents.slice(),
    })),
    deck: s.deck.slice(),
    discard: s.discard.slice(),
    nursery: s.nursery.slice(),
    eventDeck: s.eventDeck.slice(),
    pastEvents: s.pastEvents.slice(),
    log: s.log.slice(),
  };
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
  while (s.nursery.length < s.ruleset.rules.nurserySize) {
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

// ---------- 流程 ----------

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
  const card = draw(s, ev);
  if (card) {
    s.players[player]!.hand.push(card);
    ev.push({ type: 'drew', player, card, visibleTo: [player] });
  }
  const e = s.ruleset.events[s.currentEvent]!.effect;
  s.turn = {
    exchangeOpen: !nurseryExchangeBlocked(s),
    actionLeft: true,
    extraPlants: e.type === 'extra_plant' ? e.cards : 0,
    acted: false,
  };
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
  if (s.round >= s.ruleset.rules.rounds) {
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
    case 'most_species':
      return awardMost(s, e.points, (p) => countSpecies(rs, p.planted), ev);
    case 'threshold':
      return award(s, seats.filter((i) => countAttribute(rs, s.players[i]!.planted, e.attribute) >= e.min), e.points, ev);
    case 'penalty':
      s.pending = {
        type: 'event_penalty',
        queue: seats.filter((i) => countAttribute(rs, s.players[i]!.planted, e.attribute) > 0),
      };
      return settleQueue(s, ev);
    case 'discard':
      s.pending = {
        type: 'event_discard',
        // 手牌不足且无植物可失去的玩家不受影响
        queue: seats.filter((i) => {
          const p = s.players[i]!;
          return p.hand.length >= e.cards || (e.otherwise === 'lose_one_planted' ? p.planted.length > 0 : !!e.otherwise_points);
        }),
      };
      return settleQueue(s, ev);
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
    case 'block_nursery_trade':
      return endRound(s, ev); // 效果已在行动阶段生效
  }
}

function awardMost(s: GameState, points: number, measure: (p: PlayerState) => number, ev: GameEvent[]): void {
  const values = s.players.map(measure);
  const top = Math.max(...values);
  award(s, top > 0 ? values.flatMap((v, i) => (v === top ? [i] : [])) : [], points, ev);
}

function award(s: GameState, winners: PlayerId[], points: number, ev: GameEvent[]): void {
  for (const player of winners) addPoints(s, player, points, 'event', ev);
  s.pending = {
    type: 'event_bonus',
    queue: points > 0
      ? winners.filter((i) => {
          const p = s.players[i]!;
          return !p.abilityUsed && s.ruleset.rules.abilities[p.park]?.type === 'event_bonus';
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
      exchange(s, actor, [a.give], [a.take], ev);
      return settleTurn(s, ev);

    case 'plant': {
      move(me.hand, me.planted, a.card);
      ev.push({ type: 'planted', player: actor, card: a.card, from: 'hand' });
      if (s.pending?.type === 'must_plant') {
        s.pending = null; // 资源调配附带的种植，行动次数已扣
      } else {
        const t = s.turn!;
        t.exchangeOpen = false;
        t.acted = true;
        // 先用额外种植次数，使玩家种植后仍可发动技能
        if (t.extraPlants > 0) t.extraPlants--;
        else t.actionLeft = false;
      }
      return settleTurn(s, ev);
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
        return settleTurn(s, ev);
      }
      move(me.hand, s.discard, a.card);
      switch (a.skill) {
        case 'propagazione':
          move(s.nursery, me.planted, a.take);
          ev.push({ type: 'planted', player: actor, card: a.take, from: 'nursery' });
          refillNursery(s, ev);
          return settleTurn(s, ev);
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
          const rule = s.ruleset.rules.abilities[me.park]!;
          if (rule.type === 'extra_plant') s.turn!.extraPlants += rule.cards;
          break;
        }
        case 'order_events': {
          const rule = s.ruleset.rules.abilities[me.park]!;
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
      return nextInQueue(s, ev);

    case 'lose_planted':
      move(me.planted, s.discard, a.card);
      ev.push({ type: 'lost_planted', player: actor, card: a.card });
      return nextInQueue(s, ev);

    case 'event_bonus': {
      const rule = s.ruleset.rules.abilities[me.park];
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
    a.trades++;
    b.trades++;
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
    return settleTurn(s, ev);
  }

  if (!blocked) {
    const e = s.ruleset.events[s.currentEvent]!.effect;
    if (e.type === 'penalty') addPoints(s, actor, e.points, 'event', ev);
    else if (e.type === 'discard' && e.otherwise_points) addPoints(s, actor, e.otherwise_points, 'event', ev);
  }
  nextInQueue(s, ev);
}

