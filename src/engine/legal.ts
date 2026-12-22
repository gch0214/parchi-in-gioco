import { activePerk, qualified, slotsLeft } from './milestones.ts';
import { ATTRIBUTES } from './ruleset.ts';
import type { Action, CardId, EventId, GameState, PlayerId, PlayerState, Ruleset } from './types.ts';

/** 系统推进（亮牌、结算事件、进入下一轮）时使用的“玩家”编号。 */
export const SYSTEM: PlayerId = -1;

/**
 * 对局正在等谁。扣牌阶段可能同时等多位玩家，先后不限；其余时候只等一位。
 * 返回 [SYSTEM] 表示只需系统推进；游戏结束时为空。
 */
export function waitingFor(s: GameState): PlayerId[] {
  const p = s.pending;
  if (p) {
    switch (p.type) {
      case 'trapianto':
        return [p.to];
      case 'call_choice':
        return [p.from];
      case 'after_trade':
      case 'must_plant':
      case 'after_skill':
      case 'order_events':
      case 'skill':
        return [p.player];
      case 'draw_discard':
      case 'swap_planted':
        return [p.queue[0]!.player];
      default:
        return [p.queue[0]!];
    }
  }
  if (s.next) return [SYSTEM];
  const seats = s.players.map((_, i) => seatAt(s, i));
  if (s.phase === 'trade') return seats.filter((i) => !s.players[i]!.doneTrading).slice(0, 1);
  if (s.phase === 'commit') return seats.filter((i) => !s.players[i]!.ready);
  return [];
}

export function seatAt(s: GameState, offset: number): PlayerId {
  return (s.startPlayer + offset) % s.players.length;
}

export function combinations<T>(items: readonly T[], k: number): T[][] {
  if (k === 0) return [[]];
  const out: T[][] = [];
  for (let i = 0; i <= items.length - k; i++) {
    for (const rest of combinations(items.slice(i + 1), k - 1)) out.push([items[i]!, ...rest]);
  }
  return out;
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [items.slice()];
  return items.flatMap((x, i) => permutations(items.filter((_, j) => j !== i)).map((r) => [x, ...r]));
}

function swaps(hand: readonly CardId[], nursery: readonly CardId[], max: number, min = 1): { give: CardId[]; take: CardId[] }[] {
  const out: { give: CardId[]; take: CardId[] }[] = [];
  for (let k = min; k <= Math.min(max, hand.length, nursery.length); k++) {
    const takes = combinations(nursery, k);
    for (const give of combinations(hand, k)) for (const take of takes) out.push({ give, take });
  }
  return out;
}

/** 接下来的 n 张事件，按公布顺序。 */
export function upcomingEvents(s: GameState, n: number): EventId[] {
  return s.eventDeck.slice(-n).reverse();
}

export function tradeLimit(s: GameState, id: PlayerId): number {
  const base = s.ruleset.config.trades_per_round;
  return base > 0 ? Math.max(base, activePerk(s.ruleset, s.players[id]!, 'trades')?.trades ?? 0) : 0;
}

/** 还能成交：没到上限，手里有牌。都是公开信息。 */
export function canTrade(s: GameState, id: PlayerId): boolean {
  const p = s.players[id]!;
  return p.trades < tradeLimit(s, id) && p.hand.length > 0;
}

export function exchangeLimit(s: GameState, id: PlayerId): number {
  return Math.max(s.ruleset.abilities.nurseryExchangeCards, activePerk(s.ruleset, s.players[id]!, 'nursery_exchange')?.cards ?? 0);
}

export function nurseryExchangeBlocked(s: GameState): boolean {
  return s.ruleset.events[s.currentEvent]!.effect.block_nursery_trade === true;
}

/** 列出某位玩家此刻的全部合法动作；没轮到则为空。界面和电脑玩家只能从中选择。 */
export function legalActions(s: GameState, player: PlayerId): Action[] {
  if (player === SYSTEM) return waitingFor(s)[0] === SYSTEM ? [{ type: 'advance' }] : [];
  const me = s.players[player];
  if (!me) return [];
  // 扣牌阶段：已确认的玩家在所有人确认之前可以撤回
  if (s.phase === 'commit' && me.ready) return s.next || me.placed.length === 0 ? [] : [{ type: 'unready' }];
  if (!waitingFor(s).includes(player)) return [];
  if (s.pending) return pendingActions(s, player);
  return s.phase === 'trade' ? tradeActions(s, player) : commitActions(s, player);
}

function tradeActions(s: GameState, player: PlayerId): Action[] {
  const me = s.players[player]!;
  const out: Action[] = [];
  if (!me.called && canTrade(s, player) && s.players.some((_, i) => i !== player && canTrade(s, i))) {
    for (const give of me.hand) for (const want of ATTRIBUTES) out.push({ type: 'call', give, want });
  }
  if (!me.exchanged && !nurseryExchangeBlocked(s)) {
    for (const x of swaps(me.hand, s.nursery, exchangeLimit(s, player))) out.push({ type: 'exchange', ...x });
  }
  const rule = me.abilityUsed ? null : s.ruleset.abilities.parks[me.park];
  switch (rule?.type) {
    case 'refresh_nursery':
      if (s.deck.length + s.discard.length > 0) out.push({ type: 'ability', ability: rule.type });
      break;
    case 'draw_discard':
      if (me.trades > 0) out.push({ type: 'ability', ability: rule.type });
      break;
    case 'swap_discard':
      for (const give of me.hand) for (const take of s.discard) out.push({ type: 'ability', ability: rule.type, give, take });
      break;
    case 'order_events':
      if (s.eventDeck.length >= rule.cards) out.push({ type: 'ability', ability: rule.type });
      break;
    case 'exchange':
      for (const x of swaps(me.hand, s.nursery, rule.maxCards)) out.push({ type: 'ability', ability: rule.type, ...x });
  }
  out.push({ type: 'trade_done' });
  return out;
}

/** 移栽此刻有没有目标：自己和某位没有“浓荫庇护”的对手，都至少种有一张。只看公开信息。 */
export function canTransplant(rs: Ruleset, players: readonly { planted: readonly CardId[]; milestones: PlayerState['milestones'] }[], player: PlayerId): boolean {
  return players[player]!.planted.length > 0 && players.some((q, i) => i !== player && q.planted.length > 0 && !activePerk(rs, q, 'shelter'));
}

/** 可扣 1 + extraPlants 张，其中至多一张竖放（技能），其余横放。 */
function commitActions(s: GameState, player: PlayerId): Action[] {
  const me = s.players[player]!;
  const { abilities, cards } = s.ruleset;
  const out: Action[] = [];
  const free = 1 + me.extraPlants - me.placed.length;
  if (free > 0) {
    // 移栽要有目标才能竖放：按此刻公开的植物判断
    const transplantable = canTransplant(s.ruleset, s.players, player);
    const skillFree = !me.placed.some((p) => p.use === 'skill');
    for (const card of me.hand) {
      out.push({ type: 'place', card, use: 'plant' });
      const skill = cards[card]!.skill;
      if (skillFree && skill !== 'protezione' && abilities.skills[skill].enabled && (skill !== 'trapianto' || transplantable)) out.push({ type: 'place', card, use: 'skill' });
    }
  }
  for (const p of me.placed) out.push({ type: 'unplace', card: p.card });
  const rule = me.abilityUsed ? null : abilities.parks[me.park];
  // 弃牌之后，手里要够扣满所有名额，否则发动了也用不上
  if (rule?.type === 'discard_extra_plant' && me.hand.length >= rule.discard + rule.cards + free) {
    for (const c of combinations(me.hand, rule.discard)) out.push({ type: 'ability', ability: rule.type, cards: c });
  }
  if (me.placed.length > 0 || me.hand.length === 0) out.push({ type: 'ready' });
  return out;
}

/** 此刻可以种下的手牌：本轮用庇护得到的除外。 */
export function plantable(me: PlayerState): CardId[] {
  return me.hand.filter((c) => !me.fresh.includes(c));
}

/** 够格且还有名额的里程碑。 */
export function milestoneOptions(s: GameState, player: PlayerId): Extract<Action, { type: 'milestone' }>[] {
  return qualified(s.ruleset, s.players[player]!)
    .filter((q) => slotsLeft(s.ruleset, s.players, q.attribute) > 0)
    .map((q) => ({ type: 'milestone', ...q }));
}

/** 亮牌后，某技能可选的目标。为空表示没有可用目标。 */
function skillActions(s: GameState, player: PlayerId): Action[] {
  const p = s.pending;
  if (p?.type !== 'skill') return [];
  const me = s.players[player]!;
  switch (p.skill) {
    case 'propagazione':
      return s.nursery.map((take) => ({ type: 'skill', skill: 'propagazione', take }));
    case 'rigenerazione':
      return s.discard.map((take) => ({ type: 'skill', skill: 'rigenerazione', take }));
    case 'trapianto':
      return s.players.flatMap((other, target) =>
        target === player || activePerk(s.ruleset, other, 'shelter') ? []
          : me.planted.flatMap((own) => other.planted.map((theirs): Action => ({ type: 'skill', skill: 'trapianto', own, target, theirs }))));
    case 'scambio':
      // “最多两张”：可以一张都不换，直接种植
      return swaps(me.hand, s.nursery, s.ruleset.abilities.skills.scambio.maxCards ?? 0, 0)
        .filter((x) => x.take.length > 0 || plantable(me).length > 0)
        .map((x) => ({ type: 'skill', skill: 'scambio', ...x }));
    case 'protezione':
      return [];
  }
}

/** Parco delle Cave 的专属技能还没用。 */
function canExempt(s: GameState, me: PlayerState): boolean {
  return !me.abilityUsed && s.ruleset.abilities.parks[me.park]?.type === 'block';
}

/** 某位玩家要付几份暴风雨的代价。 */
export function stormCosts(rs: Ruleset, p: { planted: readonly CardId[]; milestones: PlayerState['milestones'] }, costs: number): number {
  return Math.max(0, costs - (activePerk(rs, p, 'shelter')?.stormDiscount ?? 0));
}

/** 抵消移栽的办法。 */
function blockActions(s: GameState, player: PlayerId): Action[] {
  const me = s.players[player]!;
  const { abilities, cards } = s.ruleset;
  const out: Action[] = [];
  if (abilities.skills.protezione.enabled) for (const card of me.hand) {
    if (cards[card]!.skill === 'protezione') out.push({ type: 'respond', with: 'protezione', card });
  }
  if (canExempt(s, me)) out.push({ type: 'respond', with: 'ability' });
  return out;
}

function pendingActions(s: GameState, player: PlayerId): Action[] {
  const p = s.pending!;
  const me = s.players[player]!;
  switch (p.type) {
    case 'opening':
      return combinations(me.hand, s.ruleset.config.starting_planted).map((cards) => ({ type: 'open', cards }));
    case 'draw_discard':
      return combinations(me.hand, p.queue[0]!.cards).map((cards) => ({ type: 'discard', cards }));
    case 'call':
      return [{ type: 'call_answer', give: null }, ...me.hand.filter((c) => s.ruleset.cards[c]!.attributes.includes(p.want)).map((give): Action => ({ type: 'call_answer', give }))];
    case 'call_choice':
      return [{ type: 'call_choose', player: null }, ...p.answers.map((o): Action => ({ type: 'call_choose', player: o.player }))];
    case 'swap_planted':
      return [{ type: 'swap_planted', swap: null }, ...p.queue[0]!.cards.flatMap((give) => s.nursery.map((take): Action => ({ type: 'swap_planted', swap: { give, take } })))];
    case 'after_trade':
      return [{ type: 'ability', ability: 'draw_discard' }, { type: 'skip_ability' }];
    case 'order_events':
      return permutations(me.knownEvents).map((order) => ({ type: 'order_events', order }));
    case 'skill': {
      const options = skillActions(s, player);
      return options.length ? [...options, { type: 'skip_skill' }] : [];
    }
    case 'must_plant':
    case 'after_skill': {
      const out: Action[] = plantable(me).map((card) => ({ type: 'plant', card }));
      if (p.draw > 0) out.push({ type: 'skill_draw' });
      if (p.type === 'after_skill') out.push({ type: 'skip_plant' });
      return out;
    }
    case 'trapianto':
      return [{ type: 'respond', with: 'pass' }, ...blockActions(s, player)];
    case 'milestone':
      return [...milestoneOptions(s, player), { type: 'milestone_pass' }];
    case 'event_bonus':
      return [{ type: 'event_bonus', use: true }, { type: 'event_bonus', use: false }];
    case 'storm': {
      const e = s.ruleset.events[s.currentEvent]!.effect;
      if (e.type !== 'storm') throw new Error('事件与待决状态不符');
      const most = Math.min(stormCosts(s.ruleset, me, e.costs), me.hand.length);
      const least = e.options.includes('lose_1_point') ? 0 : most;
      const out: Action[] = [];
      for (let k = most; k >= least; k--) for (const discard of combinations(me.hand, k)) out.push({ type: 'storm_pay', discard });
      return canExempt(s, me) ? [...out, { type: 'respond', with: 'ability' }] : out;
    }
  }
}

export function sameAction(a: Action, b: Action): boolean {
  if (a.type !== b.type) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  if (keys.length !== Object.keys(y).length) return false;
  return keys.every((k) => {
    const u = x[k];
    const v = y[k];
    if (Array.isArray(u) && Array.isArray(v)) return u.length === v.length && u.every((e, i) => e === v[i]);
    if (u && v && typeof u === 'object' && typeof v === 'object') return JSON.stringify(u) === JSON.stringify(v);
    return u === v;
  });
}
