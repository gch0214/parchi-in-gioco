// 局面估值：只用某位玩家的 PlayerView（公开信息＋自己的手牌）。单位大致等于终局积分。
import tuning from './tuning.json' with { type: 'json' };
import { activePerk, ATTRIBUTES, goalPoints, type Attribute, type CardId, type EventEffect, type PlayerView } from '../engine/index.ts';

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
  /** 对手各属性的最大值、属性种类最大值（含生态栖息能力的加成）。 */
  rivalMax: number[];
  rivalTypes: number;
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
  const plus = rivals.map((p) => activePerk(rs, p, 'event_count')?.plus ?? 0);
  const boosted = (n: number, i: number): number => (n > 0 ? n + plus[i]! : 0);
  const seat = (me - view.startPlayer + n) % n;
  const actorSeat = view.actor === null ? 0 : (view.actor - view.startPlayer + n) % n;
  const first = view.phase === 'turn' ? Math.max(actorSeat, seat) : seat;

  const known = new Set([...view.pastEvents, ...(view.currentEvent ? [view.currentEvent] : []), ...view.knownEvents]);
  const unknown = Object.values(rs.events).filter((e) => !known.has(e.id));
  const pUnknown = unknown.length ? (view.eventsLeft - view.knownEvents.length) / unknown.length : 0;
  const events: WeightedEvent[] = [
    ...(view.currentEvent ? [{ effect: rs.events[view.currentEvent]!.effect, p: 1, now: true }] : []),
    ...view.knownEvents.map((id) => ({ effect: rs.events[id]!.effect, p: 1, now: false })),
    ...unknown.map((e) => ({ effect: e.effect, p: pUnknown, now: false })),
  ];
  const ability = rs.abilities.parks[players[me]!.park];
  return {
    view, events,
    turnsAfter: rs.config.rounds - view.round,
    toAct: view.phase === 'event' ? 0 : n - 1 - first,
    rivalMax: ATTRIBUTES.map((_, i) => Math.max(...rc.map((c, r) => boosted(c[i]!, r)))),
    rivalTypes: Math.max(...rc.map((c, r) => boosted(c.filter((x) => x > 0).length, r))),
    bonus: ability?.type === 'event_bonus' && !players[me]!.abilityUsed ? ability.points : 0,
    tables: new Map(),
    tradeMeans: new Map(),
  };
}

/** 成为“最多”之一的概率。 */
function chanceMost(ctx: Context, actual: number, plus: number, rival: number, now: boolean): number {
  if (actual === 0) return 0;
  const mine = actual + plus;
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
  const c = counts(ctx.view, planted);
  // 生态栖息能力会随数量启停，影响其他属性的比较，因此分表
  const plus = forMe ? myPlus(ctx, c[INDEX.habitat]!) : 0;
  const key = forMe ? `me:${park}:${plus}` : park;
  let t = ctx.tables.get(key);
  if (!t) {
    t = { attribute: ATTRIBUTES.map(() => []), types: [] };
    ctx.tables.set(key, t);
  }
  let v = planted.length * rs.config.points_per_plant;
  let types = 0;
  for (let i = 0; i < c.length; i++) {
    const n = c[i]!;
    if (n > 0) types++;
    v += t.attribute[i]![n] ??= attributeValue(ctx, park, i, n, plus, forMe);
  }
  if (!forMe) return v;
  v += t.types[types] ??= eventValue(ctx, (e, now) => (e.type === 'most_attribute_types' ? chanceMost(ctx, types, plus, ctx.rivalTypes, now) : 0));
  return v;
}

function attributeValue(ctx: Context, park: string, i: number, n: number, plus: number, forMe: boolean): number {
  const attribute = ATTRIBUTES[i]!;
  let v = ctx.view.ruleset.parks[park]!.goals.includes(attribute) ? goalValue(ctx, n) : 0;
  v += milestoneValue(ctx, park, attribute, n, forMe);
  if (!forMe) return v;
  return v + eventValue(ctx, (e, now) =>
    (e.type === 'most' && e.attribute === attribute ? chanceMost(ctx, n, plus, ctx.rivalMax[i]!, now) : 0));
}

function myPlus(ctx: Context, habitat: number): number {
  const { ruleset: rs, players, me } = ctx.view;
  const rule = rs.abilities.milestones.habitat;
  return rule.type === 'event_count' && players[me]!.milestones.habitat === 'ability' && habitat >= rs.config.milestone_threshold ? rule.plus : 0;
}

/** 从现在起拥有某项能力的价值。数值来自模拟，见 docs/balance-log.md。 */
export function abilityValue(ctx: Context, a: Attribute): number {
  const { view } = ctx;
  const t = tuning[a];
  let v = t[Math.min(ctx.turnsAfter, t.length - 1)]!;
  // 眼前就能用上的情形
  const now = ctx.events.find((e) => e.now)?.effect;
  const acting = view.phase === 'turn' || view.phase === 'opening';
  if (a === 'ombra' && acting && now?.type === 'storm') v += 1.2;
  if (a === 'habitat' && acting && now && 'points' in now) v += 0.4;
  if (a === 'pioniere' && view.turn && !view.turn.actionLeft) v += 0.2;
  return v;
}

/** 属性数量带来的里程碑价值：即将触发的二选一，或已激活能力的保持。 */
function milestoneValue(ctx: Context, park: string, a: Attribute, n: number, forMe: boolean): number {
  const { ruleset: rs, players } = ctx.view;
  const { milestone_enabled, milestone_points: points, milestone_threshold: need } = rs.config;
  if (!milestone_enabled) return 0;
  const chosen = players.find((p) => p.park === park)!.milestones[a];
  if (chosen === 'points') return 0;
  const ability = forMe ? abilityValue(ctx, a) : points / 2;
  // 还差几个：越远、剩余轮数越少，越不可能达到
  const reach = n >= need ? 1 : n === 0 || ctx.turnsAfter < need - n ? 0 : 0.35;
  return (chosen === 'ability' ? ability : Math.max(points, ability)) * reach;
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
  const { abilities, cards } = view.ruleset;
  const per = view.ruleset.config.hand_cards_per_point;
  const mine = view.players[view.me]!;
  const canBlock = !mine.abilityUsed && abilities.parks[mine.park]?.type === 'block';
  const shield = abilities.skills.protezione.enabled && hand.some((c) => cards[c]!.skill === 'protezione');
  // 以后每回合抽一张、种一张，手牌数大致不变
  let v = per ? (turnsAfter === 0 ? Math.floor(hand.length / per) : hand.length / per) : 0;
  if (turnsAfter > 0) {
    const base = plantedValue(ctx, mine.park, planted);
    const gains = hand.map((c) => plantedValue(ctx, mine.park, [...planted, c]) - base).sort((a, b) => b - a);
    [0.5, 0.25, 0.12, 0.06].forEach((w, i) => (v += w * (gains[i] ?? 0)));
  }
  if (shield) v += 0.15;
  const now = ctx.events.find((e) => e.now)?.effect;
  const sheltered = activePerk(view.ruleset, { planted, milestones: mine.milestones }, 'shelter');
  if (now?.type === 'storm' && view.phase !== 'event' && !canBlock && !sheltered) {
    if (shield) v -= 0.6;
    else if (hand.length >= now.discard) v -= now.discard * 0.7;
    else if (planted.length > 0) v -= 2;
  }
  return v;
}

export function positionValue(ctx: Context, planted: readonly CardId[], hand: readonly CardId[]): number {
  return plantedValue(ctx, ctx.view.players[ctx.view.me]!.park, planted) + handValue(ctx, planted, hand);
}
