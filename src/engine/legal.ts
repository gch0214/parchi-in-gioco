import { activePerk } from './milestones.ts';
import type { Action, CardId, EventId, GameState, PlayerId } from './types.ts';

/** 当前应作决定的玩家；游戏结束时为 null。任何时刻最多只有一位。 */
export function currentActor(s: GameState): PlayerId | null {
  if (s.milestones.length > 0) return s.milestones[0]!.player;
  const p = s.pending;
  if (p) {
    switch (p.type) {
      case 'trade_answer':
      case 'trapianto':
        return p.to;
      case 'trade_confirm':
        return p.from;
      case 'must_plant':
      case 'order_events':
      case 'draw_discard':
        return p.player;
      default:
        return p.queue[0]!;
    }
  }
  return s.phase === 'trade' || s.phase === 'turn' ? seatAt(s, s.cursor) : null;
}

export function seatAt(s: GameState, offset: number): PlayerId {
  return (s.startPlayer + offset) % s.players.length;
}

export function combinations<T>(items: readonly T[], k: number): T[][] {
  if (k === 0) return [[]];
  const out: T[][] = []; // 张数不足时为空
  for (let i = 0; i <= items.length - k; i++) {
    for (const rest of combinations(items.slice(i + 1), k - 1)) out.push([items[i]!, ...rest]);
  }
  return out;
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [items.slice()];
  return items.flatMap((x, i) => permutations(items.filter((_, j) => j !== i)).map((r) => [x, ...r]));
}

function swaps(hand: readonly CardId[], nursery: readonly CardId[], max: number): { give: CardId[]; take: CardId[] }[] {
  const out: { give: CardId[]; take: CardId[] }[] = [];
  for (let k = 1; k <= Math.min(max, hand.length, nursery.length); k++) {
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
  return Math.max(base, base > 0 ? activePerk(s.ruleset, s.players[id]!, 'trades')?.trades ?? 0 : 0);
}

function canTrade(s: GameState, id: PlayerId): boolean {
  const p = s.players[id]!;
  return p.trades < tradeLimit(s, id) && p.hand.length > 0;
}

export function exchangeLimit(s: GameState, id: PlayerId): number {
  const base = s.ruleset.abilities.nurseryExchangeCards;
  return Math.max(base, activePerk(s.ruleset, s.players[id]!, 'nursery_exchange')?.cards ?? 0);
}

export function nurseryExchangeBlocked(s: GameState): boolean {
  return s.ruleset.events[s.currentEvent]!.effect.block_nursery_trade === true;
}

/** 列出当前行动者的全部合法动作。界面和电脑玩家只能从中选择。 */
export function legalActions(s: GameState): Action[] {
  const actor = currentActor(s);
  if (actor === null) return [];
  if (s.milestones.length > 0) {
    // 同时达标时，由该玩家决定先选哪一个
    return s.milestones.filter((m) => m.player === actor).flatMap(({ attribute }): Action[] => [
      { type: 'milestone', attribute, choice: 'points' }, { type: 'milestone', attribute, choice: 'ability' },
    ]);
  }
  if (s.pending) return pendingActions(s, actor);
  return s.phase === 'trade' ? tradeActions(s, actor) : turnActions(s, actor);
}

function tradeActions(s: GameState, actor: PlayerId): Action[] {
  const out: Action[] = [{ type: 'trade_pass' }];
  const me = s.players[actor]!;
  if (!canTrade(s, actor) || me.proposals >= tradeLimit(s, actor)) return out;
  s.players.forEach((_, to) => {
    if (to !== actor && canTrade(s, to)) for (const give of me.hand) out.push({ type: 'trade_propose', to, give });
  });
  return out;
}

function turnActions(s: GameState, actor: PlayerId): Action[] {
  const me = s.players[actor]!;
  const t = s.turn!;
  const out: Action[] = [];

  if (t.exchangeOpen) for (const { give, take } of swaps(me.hand, s.nursery, exchangeLimit(s, actor))) {
    out.push({ type: 'exchange', give, take });
  }
  if (t.actionLeft || t.extraPlants > 0) for (const card of me.hand) out.push({ type: 'plant', card });
  if (t.actionLeft) for (const card of me.hand) skillActions(s, actor, card, out);
  abilityActions(s, actor, out);
  if (t.acted || me.hand.length === 0) out.push({ type: 'end_turn' });
  return out;
}

function skillActions(s: GameState, actor: PlayerId, card: CardId, out: Action[]): void {
  const { abilities, cards } = s.ruleset;
  const me = s.players[actor]!;
  const skill = cards[card]!.skill;
  if (!abilities.skills[skill].enabled) return;
  switch (skill) {
    case 'protezione':
      return; // 只能作为响应打出
    case 'propagazione':
      for (const take of s.nursery) out.push({ type: 'skill', skill, card, take });
      return;
    case 'rigenerazione':
      for (const take of s.discard) out.push({ type: 'skill', skill, card, take });
      return;
    case 'trapianto':
      s.players.forEach((other, target) => {
        if (target === actor || activePerk(s.ruleset, other, 'shelter')) return;
        for (const own of me.planted) for (const theirs of other.planted) {
          out.push({ type: 'skill', skill, card, own, target, theirs });
        }
      });
      return;
    case 'scambio':
      for (const x of swaps(me.hand.filter((c) => c !== card), s.nursery, abilities.skills.scambio.maxCards ?? 0)) {
        out.push({ type: 'skill', skill, card, ...x });
      }
  }
}

function abilityActions(s: GameState, actor: PlayerId, out: Action[]): void {
  const me = s.players[actor]!;
  const rule = s.ruleset.abilities.parks[me.park];
  if (!rule || me.abilityUsed) return;
  switch (rule.type) {
    case 'take_from_nursery':
      if (rule.requiresTrade && me.trades === 0) return;
      for (const take of s.nursery) out.push({ type: 'ability', ability: rule.type, take });
      return;
    case 'take_from_discard':
      for (const take of s.discard) out.push({ type: 'ability', ability: rule.type, take });
      return;
    case 'exchange':
      for (const x of swaps(me.hand, s.nursery, rule.maxCards)) out.push({ type: 'ability', ability: rule.type, ...x });
      return;
    case 'extra_plant':
      if (me.hand.length > 0) out.push({ type: 'ability', ability: rule.type });
      return;
    case 'order_events':
      if (s.eventDeck.length >= rule.cards) out.push({ type: 'ability', ability: rule.type });
      return;
    case 'block': // 在响应窗口中使用
    case 'event_bonus': // 在获得事件积分时使用
  }
}

function blockActions(s: GameState, actor: PlayerId): Action[] {
  const me = s.players[actor]!;
  const { abilities, cards } = s.ruleset;
  const out: Action[] = [];
  if (abilities.skills.protezione.enabled) for (const card of me.hand) {
    if (cards[card]!.skill === 'protezione') out.push({ type: 'respond', with: 'protezione', card });
  }
  if (!me.abilityUsed && abilities.parks[me.park]?.type === 'block') out.push({ type: 'respond', with: 'ability' });
  return out;
}

function pendingActions(s: GameState, actor: PlayerId): Action[] {
  const p = s.pending!;
  const me = s.players[actor]!;
  switch (p.type) {
    case 'opening':
      return combinations(me.hand, s.ruleset.config.starting_planted).map((cards) => ({ type: 'open', cards }));
    case 'draw_discard':
      return combinations(me.hand, p.cards).map((cards) => ({ type: 'discard', cards }));
    case 'trade_answer':
      return [{ type: 'trade_answer', give: null }, ...me.hand.map((give): Action => ({ type: 'trade_answer', give }))];
    case 'trade_confirm':
      return [{ type: 'trade_confirm', accept: true }, { type: 'trade_confirm', accept: false }];
    case 'must_plant':
      return me.hand.map((card) => ({ type: 'plant', card }));
    case 'order_events':
      return permutations(me.knownEvents).map((order) => ({ type: 'order_events', order }));
    case 'trapianto':
      return [{ type: 'respond', with: 'pass' }, ...blockActions(s, actor)];
    case 'event_bonus':
      return [{ type: 'event_bonus', use: true }, { type: 'event_bonus', use: false }];
    case 'storm': {
      const e = s.ruleset.events[s.currentEvent]!.effect;
      if (e.type !== 'storm') throw new Error('事件与待决状态不符');
      return [
        ...combinations(me.hand, e.discard).map((cards): Action => ({ type: 'discard', cards })),
        ...combinations(me.planted, e.or_lose_planted).map((cards): Action => ({ type: 'lose_planted', cards })),
        ...blockActions(s, actor),
      ];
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
    return u === v;
  });
}
