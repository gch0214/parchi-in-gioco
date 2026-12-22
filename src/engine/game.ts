import {
  canTrade, exchangeLimit, legalActions, milestoneOptions, plantable, sameAction, seatAt, stormCosts, SYSTEM, upcomingEvents,
} from './legal.ts';
import { activePerk, qualified, slotsLeft } from './milestones.ts';
import { nextInt, seedToState, shuffled } from './rng.ts';
import { ATTRIBUTES, createRuleset } from './ruleset.ts';
import { countAttribute, countAttributeTypes } from './scoring.ts';
import type {
  Action, Attribute, CardId, EventId, GameEvent, GameState, LogEntry, Offer, ParkId, PlayerId, PlayerState, Ruleset, StepResult,
} from './types.ts';

export interface NewGameOptions {
  playerCount: number;
  seed: string | number;
  ruleset?: Ruleset;
  /** 指定各座位的公园；省略则随机。 */
  parks?: readonly ParkId[];
  /** 固定牌序（教程和测试用）：deck 从最上面一张开始，未列出的牌洗匀接在后面。 */
  stacked?: { deck?: readonly CardId[]; events?: readonly EventId[]; startPlayer?: PlayerId };
}

export function newGame(opts: NewGameOptions): StepResult {
  const ruleset = opts.ruleset ?? createRuleset();
  const { config } = ruleset;
  const [min = 3, max = 6] = config.players;
  const n = opts.playerCount;
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`人数须为 ${min}–${max}：${n}`);
  if (opts.parks && (opts.parks.length !== n || new Set(opts.parks).size !== n || opts.parks.some((p) => !ruleset.parks[p]))) {
    throw new Error('公园身份须与人数一致、有效且不重复');
  }
  if (config.starting_planted > config.starting_hand) throw new Error('开局种植张数不能多于起始手牌');

  const holder = { rng: seedToState(opts.seed) };
  // 即使指定了公园也照常洗牌，使其余随机结果不受影响
  const randomParks = shuffled(holder, Object.keys(ruleset.parks)).slice(0, n);
  const deck = stack(shuffled(holder, Object.keys(ruleset.cards)), opts.stacked?.deck);
  const eventDeck = stack(shuffled(holder, Object.keys(ruleset.events)), opts.stacked?.events).slice(-config.rounds);
  if (eventDeck.length < config.rounds) throw new Error('事件牌不足');

  const players = (opts.parks ?? randomParks).map((park): PlayerState => ({
    park, hand: [], planted: [], placed: [], eventPoints: 0, milestones: {}, milestonePoints: 0, abilityUsed: false, perkUses: {}, knownEvents: [], fresh: [],
    trades: 0, called: false, exchanged: false, extraPlants: 0, doneTrading: false, ready: false,
  }));
  for (let i = 0; i < config.starting_hand; i++) for (const p of players) p.hand.push(deck.pop()!);

  const s: GameState = {
    ruleset, seed: String(opts.seed), rng: holder.rng,
    round: 0, phase: 'opening', startPlayer: 0, pending: null,
    skillQueue: [], acting: null, next: null,
    players, deck, discard: [], nursery: [], eventDeck, currentEvent: '', pastEvents: [], log: [],
  };
  // 起始玩家在开局种植之后才公布，但随机数在此取定
  s.startPlayer = nextInt(s, n);
  if (opts.stacked?.startPlayer !== undefined) s.startPlayer = opts.stacked.startPlayer;
  const events: GameEvent[] = [];
  if (config.starting_planted > 0) {
    s.pending = { type: 'opening', queue: players.map((_, i) => i), chosen: players.map(() => null) };
  } else {
    startFirstRound(s, events);
  }
  return { state: s, events };
}

/** 把指定的牌放到最上面（数组末尾）。 */
function stack(shuffledPile: string[], top: readonly string[] = []): string[] {
  if (new Set(top).size !== top.length || top.some((c) => !shuffledPile.includes(c))) throw new Error('固定牌序有误');
  return [...shuffledPile.filter((c) => !top.includes(c)), ...top.toReversed()];
}

/** 执行某位玩家的一个动作，返回新状态；不修改传入的状态。非法动作抛出错误。 */
export function applyAction(state: GameState, player: PlayerId, action: Action): StepResult {
  if (state.phase === 'over') throw new Error('游戏已结束');
  if (!legalActions(state, player).some((a) => sameAction(a, action))) {
    throw new Error(`非法动作：玩家${player} ${JSON.stringify(action)}`);
  }
  const s = cloneState(state);
  s.log.push({ player, action });
  const events: GameEvent[] = [];
  if (player === SYSTEM) advance(s, events);
  else perform(s, player, action, events);
  return { state: s, events };
}

/** 用同样的开局参数和动作日志重放整局。 */
export function replay(opts: NewGameOptions, log: readonly LogEntry[]): GameState {
  return log.reduce((s, e) => applyAction(s, e.player, e.action).state, newGame(opts).state);
}

function cloneState(s: GameState): GameState {
  return {
    ...s,
    pending: clonePending(s.pending),
    skillQueue: s.skillQueue.slice(),
    players: s.players.map((p) => ({
      ...p, milestones: { ...p.milestones }, perkUses: { ...p.perkUses }, hand: p.hand.slice(), planted: p.planted.slice(), placed: p.placed.slice(),
      knownEvents: p.knownEvents.slice(), fresh: p.fresh.slice(),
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
  if (p.type === 'storm') return { ...p, queue: p.queue.slice(), chosen: p.chosen.slice() };
  if (p.type === 'call') return { ...p, queue: p.queue.slice(), answers: p.answers.slice() };
  return 'queue' in p ? ({ ...p, queue: p.queue.slice() } as GameState['pending']) : { ...p };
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

/** 返回实际抽到的张数；牌堆和弃牌堆都空时跳过。 */
function drawToHand(s: GameState, player: PlayerId, n: number, ev: GameEvent[]): number {
  for (let i = 0; i < n; i++) {
    const card = draw(s, ev);
    if (!card) {
      ev.push({ type: 'draw_failed', player });
      return i;
    }
    s.players[player]!.hand.push(card);
    ev.push({ type: 'drew', player, card, visibleTo: [player] });
  }
  return n;
}

function refillNursery(s: GameState, ev: GameEvent[]): void {
  while (s.nursery.length < s.ruleset.config.nursery) {
    const card = draw(s, ev);
    if (!card) return;
    s.nursery.push(card);
  }
}

function exchange(s: GameState, player: PlayerId, give: CardId[], take: CardId[], pile: 'nursery' | 'discard', ev: GameEvent[]): void {
  if (give.length === 0) return;
  const { hand } = s.players[player]!;
  for (const c of take) remove(s[pile], c);
  for (const c of give) move(hand, s[pile], c);
  hand.push(...take);
  ev.push({ type: 'exchanged', player, give, take, with: pile });
}

// ---------- 里程碑阶段 ----------

/** 所有技能结算完之后：按座位顺序，每人可占领有名额的里程碑。 */
function startMilestones(s: GameState, ev: GameEvent[]): void {
  const { milestone_enabled, milestones_per_round: left } = s.ruleset.config;
  if (!milestone_enabled || left < 1) {
    s.next = 'event';
    return;
  }
  s.phase = 'milestone';
  s.pending = { type: 'milestone', queue: s.players.map((_, i) => seatAt(s, i)), left };
  reportMissed(s, s.startPlayer, ev);
  askMilestone(s, ev);
}

/** 跳过没有选择的玩家；是否够格是公开信息，不会泄露手牌。 */
function askMilestone(s: GameState, ev: GameEvent[]): void {
  const p = s.pending;
  if (p?.type !== 'milestone') return;
  while (p.queue.length > 0 && (p.left < 1 || milestoneOptions(s, p.queue[0]!).length === 0)) {
    p.queue.shift();
    p.left = s.ruleset.config.milestones_per_round;
    if (p.queue.length > 0) reportMissed(s, p.queue[0]!, ev);
  }
  if (p.queue.length > 0) return;
  s.pending = null;
  s.next = 'event';
}

function reportMissed(s: GameState, player: PlayerId, ev: GameEvent[]): void {
  for (const attribute of new Set(qualified(s.ruleset, s.players[player]!).map((q) => q.attribute))) {
    if (slotsLeft(s.ruleset, s.players, attribute) < 1) ev.push({ type: 'milestone_missed', player, attribute });
  }
}

// ---------- 流程 ----------

function startFirstRound(s: GameState, ev: GameEvent[]): void {
  refillNursery(s, ev);
  startRound(s, ev);
}

/** 公布事件，全员抽牌。 */
function startRound(s: GameState, ev: GameEvent[]): void {
  s.round++;
  s.currentEvent = s.eventDeck.pop()!;
  s.phase = 'draw';
  const e = s.ruleset.events[s.currentEvent]!.effect;
  for (const p of s.players) {
    Object.assign(p, { fresh: [], trades: 0, called: false, exchanged: false, doneTrading: false, ready: false, extraPlants: e.type === 'extra_plant' ? e.cards : 0 });
    p.knownEvents.shift();
  }
  ev.push({ type: 'event_revealed', round: s.round, event: s.currentEvent });

  const queue: { player: PlayerId; cards: number }[] = [];
  const more = (player: PlayerId, last: boolean): void => {
    const perk = activePerk(s.ruleset, s.players[player]!, 'draw_discard');
    if (perk?.last !== last) return;
    const cards = perk ? drawToHand(s, player, perk.cards, ev) : 0;
    if (perk && cards > 0) {
      ev.push({ type: 'perk', player, attribute: perk.attribute });
      queue.push({ player, cards });
    }
  };
  const seats = s.players.map((_, i) => seatAt(s, i));
  for (const player of seats) {
    drawToHand(s, player, 1, ev);
    more(player, false);
  }
  for (const player of seats) more(player, true);
  if (queue.length > 0) s.pending = { type: 'draw_discard', queue };
  else s.phase = 'trade';
}

function startCommit(s: GameState, ev: GameEvent[]): void {
  s.phase = 'commit';
  ev.push({ type: 'commit_started' });
  for (const p of s.players) if (p.hand.length === 0) p.ready = true; // 没有手牌的玩家跳过
  checkAllReady(s);
}

function checkAllReady(s: GameState): void {
  if (s.players.every((p) => p.ready)) s.next = 'reveal';
}

function advance(s: GameState, ev: GameEvent[]): void {
  const step = s.next;
  s.next = null;
  if (step === 'reveal') return reveal(s, ev);
  if (step === 'event') return resolveEvent(s, ev);
  s.pastEvents.push(s.currentEvent);
  s.startPlayer = seatAt(s, 1);
  if (s.round >= s.ruleset.config.rounds) {
    s.phase = 'over';
    ev.push({ type: 'game_over' });
  } else {
    startRound(s, ev);
  }
}

/** 同时亮牌：所有种植先生效，再按座位顺序结算技能。 */
function reveal(s: GameState, ev: GameEvent[]): void {
  s.phase = 'reveal';
  const seats = s.players.map((_, i) => seatAt(s, i));
  ev.push({ type: 'revealed', placements: seats.map((player) => ({ player, cards: s.players[player]!.placed.slice() })) });
  const swaps: { player: PlayerId; cards: CardId[] }[] = [];
  for (const player of seats) {
    const p = s.players[player]!;
    const cards = p.placed.flatMap((x) => (x.use === 'plant' ? [x.card] : []));
    for (const { card, use } of p.placed) {
      if (use !== 'plant') continue;
      p.planted.push(card);
      ev.push({ type: 'planted', player, card, from: 'hand' });
    }
    p.placed = p.placed.filter((x) => x.use === 'skill');
    if (cards.length > 0 && activePerk(s.ruleset, p, 'swap_planted')) swaps.push({ player, cards });
  }
  s.skillQueue = seats.filter((i) => s.players[i]!.placed.length > 0);
  if (swaps.length > 0 && s.nursery.length > 0) s.pending = { type: 'swap_planted', queue: swaps };
  else nextSkill(s, ev);
}

function nextSkill(s: GameState, ev: GameEvent[]): void {
  s.acting = null;
  const player = s.skillQueue.shift();
  if (player === undefined) return startMilestones(s, ev);
  s.acting = player;
  const { card } = s.players[player]!.placed[0]!;
  const { skill } = s.ruleset.cards[card]!;
  s.pending = { type: 'skill', player, skill, card };
  if (legalActions(s, player).length > 0) return;
  s.pending = null;
  dropSkillCard(s, player);
  ev.push({ type: 'skill_failed', player, skill, card, reason: 'no_target' });
  if (skill === 'scambio' || skill === 'protezione') return nextSkill(s, ev);
  afterSkill(s, ev); // 失去目标的，仍可再种一棵
}

function skillDraw(s: GameState, player: PlayerId): number {
  return activePerk(s.ruleset, s.players[player]!, 'draw_after_skill')?.cards ?? 0;
}

/** 育苗、再生、移栽结算完毕：可再种一张手牌（先锋能力可改为抽牌），然后轮到下一位。 */
function afterSkill(s: GameState, ev: GameEvent[]): void {
  const player = s.acting!;
  const draw = skillDraw(s, player);
  if (draw === 0 && plantable(s.players[player]!).length === 0) return nextSkill(s, ev);
  s.pending = { type: 'after_skill', player, draw };
}

function dropSkillCard(s: GameState, player: PlayerId): void {
  for (const { card } of s.players[player]!.placed.splice(0)) s.discard.push(card);
}

// ---------- 事件结算 ----------

function resolveEvent(s: GameState, ev: GameEvent[]): void {
  s.phase = 'event';
  const rs = s.ruleset;
  const e = rs.events[s.currentEvent]!.effect;
  const seats = s.players.map((_, i) => seatAt(s, i));

  switch (e.type) {
    case 'most':
      return awardMost(s, e.points, (p) => countAttribute(rs, p.planted, e.attribute), ev);
    case 'most_attribute_types':
      return awardMost(s, e.points, (p) => countAttributeTypes(rs, p.planted), ev);
    case 'storm': {
      s.pending = { type: 'storm', queue: seats, chosen: s.players.map(() => null) };
      return;
    }
    case 'pass_left_random': {
      // 先全部抽出，再同时交付
      const passed = s.players.map((p) => shuffled(s, p.hand).slice(0, e.cards));
      passed.forEach((cards, from) => {
        const to = (from + 1) % s.players.length;
        for (const c of cards) move(s.players[from]!.hand, s.players[to]!.hand, c);
        if (cards.length) ev.push({ type: 'passed_left', player: from, to, cards, visibleTo: [from, to] });
      });
      s.next = 'round';
      return;
    }
    case 'extra_plant':
      s.next = 'round'; // 效果已在扣牌时生效
  }
}

function awardMost(s: GameState, points: number, measure: (p: PlayerState) => number, ev: GameEvent[]): void {
  const actual = s.players.map(measure);
  const perks = s.players.map((p, i) => (actual[i]! > 0 ? activePerk(s.ruleset, p, 'event_count') : null));
  const values = actual.map((v, i) => v + (perks[i]?.plus ?? 0));
  const top = Math.max(...values);
  const winners = top > 0 ? s.players.map((_, i) => seatAt(s, i)).filter((i) => values[i] === top) : [];
  for (const player of winners) {
    // 只有加成影响了结果时才提示：没有它就不得分，或要与别人平分
    const perk = perks[player];
    if (perk && values.some((v, i) => i !== player && v >= actual[player]!)) {
      countPerk(s.players[player]!, perk.attribute);
      ev.push({ type: 'perk', player, attribute: perk.attribute });
    }
  }
  for (const player of winners) addPoints(s, player, points, 'event', ev);
  s.pending = {
    type: 'event_bonus',
    queue: winners.filter((i) => {
      const p = s.players[i]!;
      return !p.abilityUsed && s.ruleset.abilities.parks[p.park]?.type === 'event_bonus';
    }),
  };
  settleQueue(s);
}

function countPerk(p: PlayerState, a: Attribute, n = 1): void {
  p.perkUses[a] = (p.perkUses[a] ?? 0) + n;
}

function addPoints(s: GameState, player: PlayerId, points: number, reason: 'event' | 'ability', ev: GameEvent[]): void {
  s.players[player]!.eventPoints += points;
  ev.push({ type: 'points', player, points, reason });
}

function settleQueue(s: GameState): void {
  if (s.pending && 'queue' in s.pending && s.pending.queue.length > 0) return;
  s.pending = null;
  s.next = 'round';
}

function nextInQueue(s: GameState): void {
  if (s.pending && 'queue' in s.pending) s.pending.queue.shift();
  settleQueue(s);
}

// ---------- 执行动作 ----------

function perform(s: GameState, player: PlayerId, a: Action, ev: GameEvent[]): void {
  const me = s.players[player]!;
  const p = s.pending;
  switch (a.type) {
    case 'open': {
      if (p?.type !== 'opening') break;
      p.chosen[player] = a.cards;
      p.queue.shift();
      if (p.queue.length > 0) return;
      s.pending = null;
      p.chosen.forEach((cards, i) => {
        const owner = s.players[i]!;
        for (const c of cards!) move(owner.hand, owner.planted, c);
        ev.push({ type: 'opened', player: i, cards: cards! });
      });
      return startFirstRound(s, ev);
    }

    case 'milestone':
      if (p?.type !== 'milestone') break;
      me.milestones[a.attribute] = a.choice;
      if (a.choice === 'points') me.milestonePoints += s.ruleset.config.milestone_points;
      ev.push({ type: 'milestone', player, attribute: a.attribute, choice: a.choice });
      p.left--;
      return askMilestone(s, ev);

    case 'milestone_pass':
      if (p?.type !== 'milestone') break;
      ev.push({ type: 'milestone_passed', player });
      p.left = 0;
      return askMilestone(s, ev);

    case 'discard':
      for (const c of a.cards) move(me.hand, s.discard, c);
      ev.push({ type: 'discarded', player, cards: a.cards });
      if (p?.type !== 'draw_discard') return nextInQueue(s);
      p.queue.shift();
      if (p.queue.length > 0) return;
      s.pending = null;
      if (s.phase === 'draw') s.phase = 'trade';
      return;

    // ----- 交易阶段 -----
    case 'call':
      me.called = true;
      ev.push({ type: 'called', player, give: a.give, want: a.want });
      // 没有合适牌的玩家也会被问到，避免泄露手牌
      s.pending = {
        type: 'call', from: player, give: a.give, want: a.want, answers: [],
        queue: s.players.map((_, i) => (player + i) % s.players.length).filter((i) => i !== player && canTrade(s, i)),
      };
      return;

    case 'call_answer':
      if (p?.type !== 'call') break;
      if (a.give !== null) p.answers.push({ player, give: a.give });
      p.queue.shift();
      if (p.queue.length > 0) return;
      s.pending = { type: 'call_choice', from: p.from, give: p.give, want: p.want, answers: p.answers };
      if (p.answers.length === 0) failCall(s, p.from, ev);
      return;

    case 'call_choose': {
      if (p?.type !== 'call_choice') break;
      const offer = p.answers.find((o) => o.player === a.player);
      return offer ? completeTrade(s, p.from, p.give, offer, ev) : failCall(s, p.from, ev);
    }

    case 'skip_ability':
      s.pending = null;
      return;

    case 'exchange': {
      const limit = s.ruleset.abilities.nurseryExchangeCards;
      if (a.give.length > limit && exchangeLimit(s, player) > limit) {
        ev.push({ type: 'perk', player, attribute: activePerk(s.ruleset, me, 'nursery_exchange')!.attribute });
      }
      me.exchanged = true;
      return exchange(s, player, a.give, a.take, 'nursery', ev);
    }

    case 'trade_done':
      me.doneTrading = true;
      if (s.players.every((q) => q.doneTrading)) startCommit(s, ev);
      return;

    // ----- 扣牌阶段 -----
    case 'place':
      remove(me.hand, a.card);
      me.placed.push({ card: a.card, use: a.use });
      ev.push({ type: 'placed', player, use: a.use, card: a.card, visibleTo: [player] });
      return;

    case 'unplace':
      me.placed = me.placed.filter((x) => x.card !== a.card);
      me.hand.push(a.card);
      return;

    case 'ready':
      me.ready = true;
      return checkAllReady(s);

    case 'unready':
      me.ready = false;
      return;

    case 'ability':
      return useParkAbility(s, player, a, ev);

    case 'order_events':
      s.eventDeck.splice(-a.order.length, a.order.length, ...a.order.toReversed());
      me.knownEvents = a.order.slice();
      s.pending = null;
      return;

    // ----- 技能结算 -----
    case 'swap_planted':
      if (p?.type !== 'swap_planted') break;
      if (a.swap) {
        const { give, take } = a.swap;
        move(me.planted, s.nursery, give);
        move(s.nursery, me.planted, take);
        ev.push({ type: 'perk', player, attribute: activePerkOf(s, 'swap_planted') }, { type: 'swapped_planted', player, give, take });
      }
      p.queue.shift();
      if (p.queue.length > 0) return;
      s.pending = null;
      return nextSkill(s, ev);

    case 'skill': {
      if (p?.type !== 'skill') break;
      ev.push({ type: 'skill_used', player, skill: a.skill, card: p.card });
      s.pending = null;
      switch (a.skill) {
        case 'rigenerazione':
        case 'propagazione': {
          const pile = a.skill === 'propagazione' ? 'nursery' : 'discard';
          move(s[pile], me.planted, a.take);
          dropSkillCard(s, player);
          ev.push({ type: 'planted', player, card: a.take, from: pile });
          if (pile === 'nursery') refillNursery(s, ev);
          return afterSkill(s, ev);
        }
        case 'scambio':
          dropSkillCard(s, player);
          exchange(s, player, a.give, a.take, 'nursery', ev);
          s.pending = { type: 'must_plant', player, draw: skillDraw(s, player) };
          return;
        case 'trapianto':
          // 总是询问对方，以免“没有响应窗口”泄露对方手牌
          s.pending = { type: 'trapianto', from: player, to: a.target, card: p.card, own: a.own, theirs: a.theirs };
          ev.push({ type: 'trapianto_declared', player, to: a.target, own: a.own, theirs: a.theirs });
          return;
      }
      break;
    }

    case 'skip_skill':
      if (p?.type !== 'skill') break;
      s.pending = null;
      dropSkillCard(s, player);
      ev.push({ type: 'skill_failed', player, skill: p.skill, card: p.card, reason: 'skipped' });
      return nextSkill(s, ev);

    case 'plant': // 资源调配附带的，或用完技能后再种的
      s.pending = null;
      move(me.hand, me.planted, a.card);
      ev.push({ type: 'planted', player, card: a.card, from: 'hand' });
      return nextSkill(s, ev);

    case 'skip_plant':
      s.pending = null;
      return nextSkill(s, ev);

    case 'skill_draw': {
      if (p?.type !== 'after_skill' && p?.type !== 'must_plant') break;
      s.pending = null;
      const perk = activePerk(s.ruleset, me, 'draw_after_skill')!;
      countPerk(me, perk.attribute);
      if (drawToHand(s, player, p.draw, ev) > 0) ev.push({ type: 'perk', player, attribute: perk.attribute });
      return nextSkill(s, ev);
    }

    // ----- 响应与事件 -----
    case 'respond':
      return respond(s, player, a, ev);

    case 'storm_pay':
      return chooseStorm(s, player, { discard: a.discard }, ev);

    case 'event_bonus': {
      const rule = s.ruleset.abilities.parks[me.park];
      if (a.use && rule?.type === 'event_bonus') {
        markAbility(s, player, ev);
        addPoints(s, player, rule.points, 'ability', ev);
      }
      return nextInQueue(s);
    }
  }
  throw new Error(`动作与状态不符：${a.type}`);
}

/** 换走一张后能力可能当即暂停，所以按类型找属性。 */
function activePerkOf(s: GameState, type: 'swap_planted'): Attribute {
  return ATTRIBUTES.find((x) => s.ruleset.abilities.milestones[x].type === type)!;
}

function markAbility(s: GameState, player: PlayerId, ev: GameEvent[]): void {
  const p = s.players[player]!;
  p.abilityUsed = true;
  ev.push({ type: 'ability_used', player, park: p.park });
}

function useParkAbility(s: GameState, player: PlayerId, a: Extract<Action, { type: 'ability' }>, ev: GameEvent[]): void {
  const me = s.players[player]!;
  const rule = s.ruleset.abilities.parks[me.park]!;
  if (s.pending?.type === 'after_trade') s.pending = null;
  markAbility(s, player, ev);
  switch (a.ability) {
    case 'refresh_nursery': {
      const cards = s.nursery.splice(0);
      s.discard.push(...cards);
      ev.push({ type: 'nursery_refreshed', player, cards });
      return refillNursery(s, ev);
    }
    case 'draw_discard': {
      const cards = rule.type === 'draw_discard' ? drawToHand(s, player, rule.cards, ev) : 0;
      if (cards > 0) s.pending = { type: 'draw_discard', queue: [{ player, cards }] };
      return;
    }
    case 'swap_discard':
      return exchange(s, player, [a.give], [a.take], 'discard', ev);
    case 'exchange':
      return exchange(s, player, a.give, a.take, 'nursery', ev);
    case 'order_events':
      if (rule.type === 'order_events') me.knownEvents = upcomingEvents(s, rule.cards);
      s.pending = { type: 'order_events', player };
      ev.push({ type: 'events_seen', player, events: me.knownEvents.slice(), visibleTo: [player] });
      return;
    case 'discard_extra_plant':
      for (const c of a.cards) move(me.hand, s.discard, c);
      ev.push({ type: 'discarded', player, cards: a.cards });
      if (rule.type === 'discard_extra_plant') me.extraPlants += rule.cards;
  }
}

function failCall(s: GameState, player: PlayerId, ev: GameEvent[]): void {
  s.pending = null;
  ev.push({ type: 'call_failed', player });
}

function completeTrade(s: GameState, from: PlayerId, give: CardId, offer: Offer, ev: GameEvent[]): void {
  const to = offer.player;
  s.pending = null;
  move(s.players[from]!.hand, s.players[to]!.hand, give);
  move(s.players[to]!.hand, s.players[from]!.hand, offer.give);
  ev.push({ type: 'trade_done', player: from, to, give, get: offer.give, visibleTo: [from, to] });
  for (const player of [from, to]) {
    const p = s.players[player]!;
    p.trades++;
    const perk = activePerk(s.ruleset, p, 'trades');
    const points = perk && p.trades === 1 && (perk.maxPoints === 0 || (p.perkUses[perk.attribute] ?? 0) < perk.maxPoints) ? perk.points : 0;
    if (perk && (points > 0 || p.trades > s.ruleset.config.trades_per_round)) ev.push({ type: 'perk', player, attribute: perk.attribute });
    if (perk && points > 0) {
      countPerk(p, perk.attribute, points);
      addPoints(s, player, points, 'ability', ev);
    }
  }
  // 回合未到或正在进行的玩家，可以在自己的回合里发动
  const other = s.players[to]!;
  if (other.doneTrading && !other.abilityUsed && s.ruleset.abilities.parks[other.park]?.type === 'draw_discard') s.pending = { type: 'after_trade', player: to };
}

function respond(s: GameState, player: PlayerId, a: Extract<Action, { type: 'respond' }>, ev: GameEvent[]): void {
  const p = s.pending!;
  if (p.type === 'storm') return chooseStorm(s, player, 'exempt', ev);
  if (p.type !== 'trapianto') return;
  const me = s.players[player]!;
  const from = s.players[p.from]!;
  s.pending = null;
  if (a.with === 'pass') {
    dropSkillCard(s, p.from);
    move(from.planted, me.planted, p.own);
    move(me.planted, from.planted, p.theirs);
    ev.push({ type: 'trapianto_done', player: p.from, to: player, own: p.own, theirs: p.theirs });
  } else if (a.with === 'ability') {
    dropSkillCard(s, p.from);
    markAbility(s, player, ev);
    ev.push({ type: 'blocked', player, by: 'ability', what: 'trapianto' });
  } else {
    move(me.hand, s.discard, a.card);
    ev.push({ type: 'skill_used', player, skill: 'protezione', card: a.card });
    const { gainCard: gain = false, drawCards = 0 } = s.ruleset.abilities.skills.protezione;
    if (gain) {
      from.placed = [];
      me.hand.push(p.card);
      me.fresh.push(p.card);
    } else dropSkillCard(s, p.from);
    ev.push({ type: 'blocked', player, by: 'protezione', what: 'trapianto', ...(gain && { gained: p.card }) });
    if (drawCards > 0) drawToHand(s, player, drawCards, ev);
  }
  afterSkill(s, ev);
}

/** 所有人秘密选好暴风雨的付法之后，一起公开并执行。 */
function chooseStorm(s: GameState, player: PlayerId, choice: { discard: CardId[] } | 'exempt', ev: GameEvent[]): void {
  const p = s.pending;
  const e = s.ruleset.events[s.currentEvent]!.effect;
  if (p?.type !== 'storm' || e.type !== 'storm') return;
  p.chosen[player] = choice;
  p.queue.shift();
  if (p.queue.length > 0) return;
  for (let i = 0; i < s.players.length; i++) {
    const who = seatAt(s, i);
    const me = s.players[who]!;
    const c = p.chosen[who]!;
    if (c === 'exempt') {
      markAbility(s, who, ev);
      ev.push({ type: 'blocked', player: who, by: 'ability', what: 'event' });
      continue;
    }
    for (const card of c.discard) move(me.hand, s.discard, card);
    const points = e.options.includes('lose_1_point') ? stormCosts(s.ruleset, me, e.costs) - c.discard.length : 0;
    const perk = stormCosts(s.ruleset, me, e.costs) < e.costs ? activePerk(s.ruleset, me, 'shelter') : null;
    if (perk) ev.push({ type: 'perk', player: who, attribute: perk.attribute });
    me.eventPoints -= points; // 可以为负
    ev.push({ type: 'storm_paid', player: who, cards: c.discard, points });
  }
  settleQueue(s);
}
