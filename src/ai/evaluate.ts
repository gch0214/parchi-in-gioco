// 局面估值：只用某位玩家的 PlayerView（公开信息＋自己的手牌）。单位大致等于终局积分。
import { ATTRIBUTES, countSpecies, goalPoints, type Attribute, type CardId, type EventEffect, type PlayerView } from '../engine/index.ts';

const INDEX = Object.fromEntries(ATTRIBUTES.map((a, i) => [a, i])) as Record<Attribute, number>;

interface WeightedEvent {
  effect: EventEffect;
  /** 该事件（再次）结算的概率。 */
  p: number;
  now: boolean;
}

export interface Context {
  view: PlayerView;
  /** 本轮之后自己还有几个回合。 */
  turnsAfter: number;
  /** 本轮还有几位对手会在自己之后行动。 */
  toAct: number;
  events: WeightedEvent[];
  /** 对手各属性的最大值、属性种类最大值、植物种类最大值。 */
  rivalMax: number[];
  rivalTypes: number;
  rivalSpecies: number;
  bonus: number;
  /** 查表缓存：同一次决策中反复估值，各属性的贡献只取决于张数。 */
  tables: Map<string, Tables>;
  /** 换出某张牌、换回随机一张后的平均估值。 */
  tradeMeans: Map<CardId, number>;
}

interface Tables {
  /** [属性][张数] */
  attribute: (number | undefined)[][];
  types: (number | undefined)[];
  usesSpecies: boolean;
}

function counts(view: PlayerView, planted: readonly CardId[]): number[] {
  const out = [0, 0, 0, 0, 0, 0];
  for (const c of planted) for (const a of view.ruleset.cards[c]!.attributes) out[INDEX[a]]!++;
  return out;
}

export function makeContext(view: PlayerView): Context {
  const { ruleset: rs, me, players } = view;
  const n = players.length;
  const rivals = players.filter((_, i) => i !== me);
  const rc = rivals.map((p) => counts(view, p.planted));
  const seat = (me - view.startPlayer + n) % n;
  const actorSeat = view.actor === null ? 0 : (view.actor - view.startPlayer + n) % n;
  const first = view.phase === 'turn' ? Math.max(actorSeat, seat) : seat;

  const known = new Set([...view.pastEvents, view.currentEvent, ...view.knownEvents]);
  const unknown = Object.values(rs.events).filter((e) => !known.has(e.id));
  const pUnknown = unknown.length ? (view.eventsLeft - view.knownEvents.length) / unknown.length : 0;
  const events: WeightedEvent[] = [
    { effect: rs.events[view.currentEvent]!.effect, p: 1, now: true },
    ...view.knownEvents.map((id) => ({ effect: rs.events[id]!.effect, p: 1, now: false })),
    ...unknown.map((e) => ({ effect: e.effect, p: pUnknown, now: false })),
  ];
  const ability = rs.rules.abilities[players[me]!.park];
  return {
    view, events,
    turnsAfter: rs.rules.rounds - view.round,
    toAct: view.phase === 'event' ? 0 : n - 1 - first,
    rivalMax: ATTRIBUTES.map((_, i) => Math.max(...rc.map((c) => c[i]!))),
    rivalTypes: Math.max(...rc.map((c) => c.filter((x) => x > 0).length)),
    rivalSpecies: Math.max(...rivals.map((p) => countSpecies(rs, p.planted))),
    bonus: ability?.type === 'event_bonus' && !players[me]!.abilityUsed ? ability.points : 0,
    tables: new Map(),
    tradeMeans: new Map(),
  };
}

/** 成为“最多”之一的概率。 */
function chanceMost(ctx: Context, mine: number, rival: number, now: boolean): number {
  if (mine === 0) return 0;
  const d = mine - rival;
  if (now) return d < 0 ? 0 : Math.max(0.3, (d === 0 ? 1 - 0.12 * ctx.toAct : 1 - 0.04 * ctx.toAct));
  return 1 / (1 + Math.exp(-1.3 * (d - 0.2)));
}

/** 目标的预期得分：已达到的档位，加上打折后的更高档位。 */
function goalValue(ctx: Context, count: number): number {
  const rs = ctx.view.ruleset;
  let best = goalPoints(rs, count);
  for (let k = 1, w = 0.75; k <= Math.min(3, ctx.turnsAfter); k++, w *= 0.7) {
    best = Math.max(best, goalPoints(rs, count) + (goalPoints(rs, count + k) - goalPoints(rs, count)) * w);
  }
  return best;
}

/** 某座公园已种植部分的价值；forMe 为假时只计植物和目标。 */
export function plantedValue(ctx: Context, park: string, planted: readonly CardId[], forMe = true): number {
  const { ruleset: rs } = ctx.view;
  const key = forMe ? `me:${park}` : park;
  let t = ctx.tables.get(key);
  if (!t) {
    t = { attribute: ATTRIBUTES.map(() => []), types: [], usesSpecies: forMe && ctx.events.some((e) => e.effect.type === 'most_species') };
    ctx.tables.set(key, t);
  }
  const c = counts(ctx.view, planted);
  let v = planted.length * rs.rules.scoring.perPlanted;
  let types = 0;
  for (let i = 0; i < c.length; i++) {
    const n = c[i]!;
    if (n > 0) types++;
    v += t.attribute[i]![n] ??= attributeValue(ctx, park, i, n, forMe);
  }
  if (!forMe) return v;
  v += t.types[types] ??= eventValue(ctx, (e, now) => (e.type === 'most_attribute_types' ? chanceMost(ctx, types, ctx.rivalTypes, now) : 0));
  if (t.usesSpecies) {
    const species = countSpecies(rs, planted);
    v += eventValue(ctx, (e, now) => (e.type === 'most_species' ? chanceMost(ctx, species, ctx.rivalSpecies, now) : 0));
  }
  return v;
}

function attributeValue(ctx: Context, park: string, i: number, n: number, forMe: boolean): number {
  const attribute = ATTRIBUTES[i]!;
  let v = ctx.view.ruleset.parks[park]!.goals.includes(attribute) ? goalValue(ctx, n) : 0;
  if (!forMe) return v;
  v += eventValue(ctx, (e, now) => {
    if (e.type === 'most' && e.attribute === attribute) return chanceMost(ctx, n, ctx.rivalMax[i]!, now);
    return e.type === 'threshold' && e.attribute === attribute && n >= e.min ? 1 : 0;
  });
  for (const { effect: e, p } of ctx.events) if (e.type === 'penalty' && e.attribute === attribute && n > 0) v += p * e.points;
  return v;
}

/** 得分类事件的期望分：概率 × 分数（含 Montanelli 的可能加分）。 */
function eventValue(ctx: Context, chance: (e: EventEffect, now: boolean) => number): number {
  let v = 0;
  for (const { effect: e, p, now } of ctx.events) {
    if ('points' in e && e.points > 0) v += p * (e.points + ctx.bonus * (now ? 0.8 : 0.3)) * chance(e, now);
  }
  return v;
}

/** 手牌的价值：终局计分＋以后种下的潜力＋庇护的防御作用。 */
function handValue(ctx: Context, planted: readonly CardId[], hand: readonly CardId[]): number {
  const { view, turnsAfter } = ctx;
  const { rules, cards } = view.ruleset;
  const per = rules.scoring.handCardsPerPoint;
  const mine = view.players[view.me]!;
  const canBlock = !mine.abilityUsed && rules.abilities[mine.park]?.type === 'block';
  const shield = rules.skills.protezione.enabled && hand.some((c) => cards[c]!.skill === 'protezione');
  // 以后每回合抽一张、种一张，手牌数大致不变
  let v = per ? (turnsAfter === 0 ? Math.floor(hand.length / per) : hand.length / per) : 0;
  if (turnsAfter > 0) {
    const base = plantedValue(ctx, mine.park, planted);
    const gains = hand.map((c) => plantedValue(ctx, mine.park, [...planted, c]) - base).sort((a, b) => b - a);
    [0.5, 0.25, 0.12, 0.06].forEach((w, i) => (v += w * (gains[i] ?? 0)));
  }
  if (shield) v += 0.15;
  const now = ctx.events[0]!.effect;
  if (now.type === 'discard' && view.phase !== 'event' && !canBlock) {
    if (shield) v -= 0.6;
    else if (hand.length >= now.cards) v -= now.cards * 0.7;
    else v -= now.otherwise === 'lose_one_planted' ? 2 : 1;
  }
  return v;
}

export function positionValue(ctx: Context, planted: readonly CardId[], hand: readonly CardId[]): number {
  return plantedValue(ctx, ctx.view.players[ctx.view.me]!.park, planted) + handValue(ctx, planted, hand);
}
