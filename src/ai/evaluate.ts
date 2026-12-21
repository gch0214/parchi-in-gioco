// 局面估值：只用某位玩家的 PlayerView（公开信息＋自己的手牌）。单位大致等于终局积分。
import tuning from './tuning.json' with { type: 'json' };
import { activePerk, ATTRIBUTES, goalPoints, slotsLeft, type Attribute, type CardId, type EventEffect, type PlayerView } from '../engine/index.ts';

const INDEX = Object.fromEntries(ATTRIBUTES.map((a, i) => [a, i])) as Record<Attribute, number>;

interface WeightedEvent {
  effect: EventEffect;
  /** 该事件（再次）结算的概率。 */
  p: number;
  now: boolean;
}

export interface Context {
  view: PlayerView;
  /** 本轮之后还有几轮。 */
  turnsAfter: number;
  /** 本轮还能扣几张牌（已亮牌则为0）。 */
  slots: number;
  /** 对手本轮还可能让属性增加几次；按公开的扣牌方向估计，横放必定种下，竖放未必。 */
  toAct: number;
  /** 本轮的里程碑阶段还没过。 */
  canClaimNow: boolean;
  /** 各属性名额仍在的概率：本轮轮到自己时、下一轮轮到自己时。 */
  slotNow: number[];
  slotNext: number[];
  events: WeightedEvent[];
  /** 对手各属性的最大值、属性种类最大值（含生态栖息能力的加成）。 */
  rivalMax: number[];
  rivalTypes: number;
  bonus: number;
  /** 查表缓存：同一次决策中反复估值，各属性的贡献只取决于张数。 */
  tables: Map<string | number, Tables>;
  /** 换出某张牌后，换回每种植物各能获益多少（只在成交划算时才成交，所以不小于0）。 */
  callGains: Map<CardId, Map<CardId, number>>;
}

interface Tables {
  /** [属性][张数] */
  attribute: (number | undefined)[][];
  types: (number | undefined)[];
}

/** 牌 → 两种属性的序号。估值中查得最多，按规则集缓存。 */
const ATTRS = new WeakMap<object, Map<CardId, readonly number[]>>();
function attrsOf(view: PlayerView): Map<CardId, readonly number[]> {
  const { cards } = view.ruleset;
  let m = ATTRS.get(cards);
  if (!m) ATTRS.set(cards, (m = new Map(Object.entries(cards).map(([id, p]) => [id, p.attributes.map((a) => INDEX[a])]))));
  return m;
}

function counts(view: PlayerView, planted: readonly CardId[]): number[] {
  const attrs = attrsOf(view);
  const out = [0, 0, 0, 0, 0, 0];
  for (const c of planted) for (const i of attrs.get(c)!) out[i]!++;
  return out;
}

/** 在已种植的基础上，逐张试种候选牌后的 plantedValue。 */
export function valuesAdding(ctx: Context, planted: readonly CardId[], candidates: readonly CardId[]): number[] {
  const attrs = attrsOf(ctx.view);
  const c = counts(ctx.view, planted);
  const park = ctx.view.players[ctx.view.me]!.park;
  return candidates.map((card) => {
    const add = attrs.get(card)!;
    for (const i of add) c[i]!++;
    const v = countsValue(ctx, park, c, planted.length + 1, true);
    for (const i of add) c[i]!--;
    return v;
  });
}

export function makeContext(view: PlayerView): Context {
  const { ruleset: rs, me, players } = view;
  const n = players.length;
  const rivals = players.filter((_, i) => i !== me);
  const rc = rivals.map((p) => counts(view, p.planted));
  const plus = rivals.map((p) => activePerk(rs, p, 'event_count')?.plus ?? 0);
  const boosted = (n: number, i: number): number => (n > 0 ? n + plus[i]! : 0);
  const { phase } = view;
  const settled = phase === 'milestone' || phase === 'event';
  const threat = (p: PlayerView['players'][number]): number => {
    if (phase === 'reveal') return p.placed.length * 0.6; // 还没结算的技能
    if (phase !== 'commit' || p.placed.length === 0) return 1;
    return p.placed.reduce((v, x) => v + (x.use === 'plant' ? 1 : 0.6), 0);
  };
  const mine = players[me]!;
  const start = view.startPlayer ?? me;
  const before = (i: number): boolean => (i - start + n) % n < (me - start + n) % n;
  /** 名额不被别人占满的概率。 */
  const survive = (a: number, who: number[]): number => {
    const left = slotsLeft(rs, players, ATTRIBUTES[a]!);
    if (left < 1) return 0;
    let dist = [1];
    for (const i of who) {
      if (players[i]!.milestones[ATTRIBUTES[a]!]) continue;
      const take = [0.02, 0.12, 0.35][counts(view, players[i]!.planted)[a]!] ?? 0.55;
      const next = [...dist, 0].map((_, k) => (dist[k] ?? 0) * (1 - take) + (dist[k - 1] ?? 0) * take);
      dist = next;
    }
    return dist.slice(0, left).reduce((x, y) => x + y, 0);
  };
  const others = players.map((_, i) => i).filter((i) => i !== me);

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
    slots: phase === 'trade' || phase === 'draw' || phase === 'commit' ? 1 + mine.extraPlants - mine.placed.length : phase === 'opening' ? 1 : 0,
    toAct: settled ? 0 : rivals.reduce((v, p) => v + threat(p), 0),
    canClaimNow: phase !== 'event' && phase !== 'over' && view.next !== 'event' && view.next !== 'round',
    slotNow: ATTRIBUTES.map((_, a) => survive(a, others.filter(before))),
    slotNext: ATTRIBUTES.map((_, a) => survive(a, others)),
    rivalMax: ATTRIBUTES.map((_, i) => Math.max(...rc.map((c, r) => boosted(c[i]!, r)))),
    rivalTypes: Math.max(...rc.map((c, r) => boosted(c.filter((x) => x > 0).length, r))),
    bonus: ability?.type === 'event_bonus' && !players[me]!.abilityUsed ? ability.points : 0,
    tables: new Map(),
    callGains: new Map(),
  };
}

/** 成为“最多”之一的概率。 */
function chanceMost(ctx: Context, actual: number, plus: number, rival: number, now: boolean): number {
  if (actual === 0) return 0;
  const mine = actual + plus;
  const d = mine - rival;
  if (now) return d < 0 ? 0 : Math.max(0.3, (d === 0 ? 1 - 0.1 * ctx.toAct : 1 - 0.03 * ctx.toAct));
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
  return countsValue(ctx, park, counts(ctx.view, planted), planted.length, forMe);
}

function countsValue(ctx: Context, park: string, c: readonly number[], size: number, forMe: boolean): number {
  const { ruleset: rs } = ctx.view;
  // 生态栖息能力会随数量启停，影响其他属性的比较，因此分表
  const plus = forMe ? myPlus(ctx, c[INDEX.habitat]!) : 0;
  const key = forMe ? plus : park;
  let t = ctx.tables.get(key);
  if (!t) {
    t = { attribute: ATTRIBUTES.map(() => []), types: [] };
    ctx.tables.set(key, t);
  }
  let v = size * rs.config.points_per_plant;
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
  return rule.type === 'event_count' && players[me]!.milestones.habitat === 'ability' && habitat >= rs.config.milestone_ability_threshold ? rule.plus : 0;
}

/** 里程碑阶段拿到某项能力的价值。长期部分来自模拟（tuning.json），本轮事件按眼前局面算。 */
export function abilityValue(ctx: Context, a: Attribute, waited = 0): number {
  const { view } = ctx;
  const t = tuning[a];
  const rounds = ctx.turnsAfter - waited;
  if (rounds < 0) return 0;
  const later = Math.max(0, t[Math.min(rounds, t.length - 1)]! - t[0]!);
  const now = ctx.events.find((e) => e.now)?.effect;
  if (waited > 0 || !now || !ctx.canClaimNow) return later + t[0]!;
  if (a === 'ombra' && now.type === 'storm') return later + 1.2;
  if (a === 'habitat' && (now.type === 'most' || now.type === 'most_attribute_types')) {
    const c = counts(view, view.players[view.me]!.planted);
    const [actual, rival] = now.type === 'most' ? [c[INDEX[now.attribute]]!, ctx.rivalMax[INDEX[now.attribute]]!] : [c.filter((x) => x > 0).length, ctx.rivalTypes];
    return later + (now.points + ctx.bonus) * (chanceMost(ctx, actual, 1, rival, true) - chanceMost(ctx, actual, 0, rival, true));
  }
  return later;
}

/** 下一轮再占某属性里程碑的期望价值：名额可能被抢，也可能凑够拿分。 */
export function waitValue(ctx: Context, a: Attribute, n: number, crowd: number): number {
  const { config: c, cards } = ctx.view.ruleset;
  if (ctx.turnsAfter < 1) return 0;
  const ability = abilityValue(ctx, a, 1);
  const held = ctx.view.hand.some((x) => cards[x]!.attributes.includes(a));
  const reach = n >= c.milestone_points_threshold ? 1 : held ? 0.75 : 0.35;
  const value = reach * Math.max(c.milestone_points, ability) + (1 - reach) * ability;
  // 每轮只能占一个，等着占的越多，越轮不过来。0.6 由不同取值同桌对打选出，见 docs/balance-log.md
  return 0.6 * value * ctx.slotNext[INDEX[a]]! * Math.min(1, (ctx.turnsAfter * c.milestones_per_round) / Math.max(1, crowd));
}

/** 属性数量带来的里程碑价值：可能占领的，或已激活能力的保持。 */
function milestoneValue(ctx: Context, park: string, a: Attribute, n: number, forMe: boolean): number {
  const { ruleset: rs, players } = ctx.view;
  const c = rs.config;
  if (!c.milestone_enabled) return 0;
  const chosen = players.find((p) => p.park === park)!.milestones[a];
  if (chosen === 'points') return 0;
  const need = c.milestone_ability_threshold;
  // 还差几个：越远、剩余轮数越少，越不可能达到
  const near = n >= need ? 1 : n === 0 || ctx.turnsAfter < need - n ? 0 : 0.35;
  if (chosen === 'ability') return near * (forMe ? abilityValue(ctx, a) : 0.8);
  if (slotsLeft(rs, players, a) < 1 || near === 0) return 0;
  if (!forMe) return near * (n >= c.milestone_points_threshold ? c.milestone_points / 2 : 0.6);
  const claim = ctx.canClaimNow && n >= need
    ? ctx.slotNow[INDEX[a]]! * Math.max(abilityValue(ctx, a), n >= c.milestone_points_threshold ? c.milestone_points : 0) : 0;
  // 每轮只能占一个，因此各属性的价值不能全额相加
  return 0.7 * near * Math.max(claim, waitValue(ctx, a, n, 1));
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
  // 以后每轮抽一张、种一张，手牌数大致不变
  let v = per ? (turnsAfter === 0 ? Math.floor(hand.length / per) : hand.length / per) : 0;
  if (turnsAfter > 0) {
    const base = plantedValue(ctx, mine.park, planted);
    const gains = valuesAdding(ctx, planted, hand).map((v) => v - base).sort((a, b) => b - a);
    [0.5, 0.25, 0.12, 0.06].forEach((w, i) => (v += w * (gains[i] ?? 0)));
  }
  if (shield) v += 0.15;
  const now = ctx.events.find((e) => e.now)?.effect;
  const sheltered = activePerk(view.ruleset, { planted, milestones: mine.milestones }, 'shelter');
  if (now?.type === 'storm' && view.phase !== 'event' && view.next !== 'round' && !canBlock && !sheltered) {
    if (shield) v -= 0.6;
    else if (hand.length >= now.discard) v -= now.discard * 0.7;
    else if (planted.length > 0) v -= 2;
  }
  return v;
}

export function positionValue(ctx: Context, planted: readonly CardId[], hand: readonly CardId[]): number {
  return plantedValue(ctx, ctx.view.players[ctx.view.me]!.park, planted) + handValue(ctx, planted, hand);
}
