// 局面估值：只用某位玩家的 PlayerView（公开信息＋自己的手牌）。单位大致等于终局积分。
import { stormCosts } from '../engine/legal.ts';
import shipped from './tuning.json' with { type: 'json' };
import { activePerk, ATTRIBUTES, goalPoints, pointsAllowed, slotsLeft, type Attribute, type CardId, type EventEffect, type PlayerView } from '../engine/index.ts';

/** 属性 → 占领后剩余 0、1、2… 轮时，能力值多少分。 */
export type Tuning = Record<Attribute, number[]>;
let tuning: Tuning = shipped;
/** 换用另一套能力估值：里程碑规则不同，能力值多少也不同（模拟对比用）。 */
export function setTuning(t: Tuning): void {
  tuning = t;
}

/** 里程碑打法（模拟对照用）：free 自己决定；ability 只拿能力；points 只拿分；mix 前半程拿能力、后半程拿分。 */
export type MilestonePlan = 'free' | 'ability' | 'points' | 'mix';
export function planAllows(plan: MilestonePlan | undefined, round: number, rounds: number, choice: 'ability' | 'points'): boolean {
  if (!plan || plan === 'free') return true;
  return choice === (plan === 'mix' ? (round <= rounds / 2 ? 'ability' : 'points') : plan);
}

const INDEX = Object.fromEntries(ATTRIBUTES.map((a, i) => [a, i])) as Record<Attribute, number>;

interface WeightedEvent {
  effect: EventEffect;
  /** 该事件（再次）结算的概率。 */
  p: number;
  now: boolean;
}

/** 各得分来源的看重程度，区分不同类型的电脑玩家。 */
export interface Weights {
  goal: number;
  milestone: number;
  event: number;
  /** 拿能力相对拿分的偏好。 */
  ability: number;
  plan?: MilestonePlan;
}
export const BALANCED: Weights = { goal: 1, milestone: 1, event: 1, ability: 1 };

export interface Context {
  view: PlayerView;
  weights: Weights;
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
  /** 没露面的牌里，庇护所占的比例。 */
  shieldShare?: number;
  /** 各位玩家眼前的总分，和谁领先于自己。 */
  totals?: number[];
  /** 某张牌对某位玩家的吸引力，键为“座位|牌”。 */
  appeals: Map<string, number>;
  /** 对手各属性的张数（自己的为 null）和生态栖息加成。 */
  rivals: ({ counts: number[]; plus: number } | null)[];
  /** 移栽会改变对手的张数，因而改变事件比较；按改变后的最大值缓存。 */
  variants: Map<string, Context>;
  /** 多抽一张牌值多少，按抽之前的手牌数缓存。 */
  drawGains: Map<number, number>;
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

export function makeContext(view: PlayerView, weights: Weights = BALANCED): Context {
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
    view, weights, events,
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
    appeals: new Map(),
    rivals: players.map((p, i) => (i === me ? null : { counts: counts(view, p.planted), plus: activePerk(rs, p, 'event_count')?.plus ?? 0 })),
    variants: new Map(),
    drawGains: new Map(),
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
  v += t.types[types] ??= ctx.weights.event * eventValue(ctx, (e, now) => (e.type === 'most_attribute_types' ? chanceMost(ctx, types, plus, ctx.rivalTypes, now) : 0));
  return v;
}

function attributeValue(ctx: Context, park: string, i: number, n: number, plus: number, forMe: boolean): number {
  const attribute = ATTRIBUTES[i]!;
  const w = forMe ? ctx.weights : BALANCED;
  let v = ctx.view.ruleset.parks[park]!.goals.includes(attribute) ? w.goal * goalValue(ctx, n) : 0;
  v += w.milestone * milestoneValue(ctx, park, attribute, n, forMe);
  if (!forMe) return v;
  return v + w.event * eventValue(ctx, (e, now) =>
    (e.type === 'most' && e.attribute === attribute ? chanceMost(ctx, n, plus, ctx.rivalMax[i]!, now) : 0));
}

function myPlus(ctx: Context, habitat: number): number {
  const { ruleset: rs, players, me } = ctx.view;
  const rule = rs.abilities.milestones.habitat;
  return rule.type === 'event_count' && players[me]!.milestones.habitat === 'ability' && habitat >= rs.config.milestone_ability_threshold
    && (rule.uses === 0 || (players[me]!.perkUses.habitat ?? 0) < rule.uses) ? rule.plus : 0;
}

/** 暴风雨里少付一份代价，大约省下多少。 */
const STORM_SAVING = 0.75;

/** 里程碑阶段拿到某项能力的价值。长期部分来自模拟（tuning.json），本轮事件按眼前局面算。 */
export function abilityValue(ctx: Context, a: Attribute, waited = 0): number {
  const { view } = ctx;
  if (view.ruleset.abilities.milestones[a].type === 'none') return 0;
  const rule = view.ruleset.abilities.milestones[a];
  const t = tuning[a];
  const rounds = ctx.turnsAfter - waited;
  if (rounds < 0) return 0;
  let later = Math.max(0, t[Math.min(rounds, t.length - 1)]! - t[0]!);
  const used = view.players[view.me]!.perkUses[a] ?? 0;
  const limit = 'uses' in rule ? rule.uses : rule.type === 'trades' ? rule.maxPoints : 0;
  if (limit > 0) later *= Math.max(0, 1 - used / limit);
  if (rule.type === 'shelter' && rule.stormDiscount > 0) {
    // 估值按“还不知道有没有暴风雨”测得；已经过去或已经知道时，按实际的可能修正
    const p = ctx.events.reduce((v, e) => v + (!e.now && e.effect.type === 'storm' ? e.p : 0), 0);
    later = Math.max(0, later + (p - ctx.turnsAfter / Object.keys(view.ruleset.events).length) * STORM_SAVING * rule.stormDiscount);
  }
  const now = ctx.events.find((e) => e.now)?.effect;
  if (waited > 0 || !now || !ctx.canClaimNow) return later + t[0]!;
  later += rule.finalPoints ?? 0; // 已含在 t[0] 里
  if (a === 'habitat' && (limit === 0 || used < limit) && (now.type === 'most' || now.type === 'most_attribute_types')) {
    const c = counts(view, view.players[view.me]!.planted);
    const [actual, rival] = now.type === 'most' ? [c[INDEX[now.attribute]]!, ctx.rivalMax[INDEX[now.attribute]]!] : [c.filter((x) => x > 0).length, ctx.rivalTypes];
    return later + (now.points + ctx.bonus) * (chanceMost(ctx, actual, 1, rival, true) - chanceMost(ctx, actual, 0, rival, true));
  }
  if (rule.type === 'shelter' && now.type === 'storm') return later + STORM_SAVING * rule.stormDiscount;
  return later;
}

/** 下一轮再占某属性里程碑的期望价值：名额可能被抢，也可能凑够拿分。 */
export function waitValue(ctx: Context, a: Attribute, n: number, crowd: number): number {
  const { config: c, cards } = ctx.view.ruleset;
  if (ctx.turnsAfter < 1) return 0;
  const { round } = ctx.view;
  const { plan } = ctx.weights;
  const ability = planAllows(plan, round + 1, c.rounds, 'ability') ? abilityValue(ctx, a, 1) : 0;
  const points = planAllows(plan, c.rounds, c.rounds, 'points') && pointsAllowed(ctx.view.ruleset, ctx.view.players[ctx.view.me]!.park, a) ? c.milestone_points : 0;
  const held = ctx.view.hand.some((x) => cards[x]!.attributes.includes(a));
  // 还差几个才能拿分：差得越多，越难等到
  const missing = c.milestone_points_threshold - n;
  const reach = missing < 1 ? 1 : (held ? 0.75 : 0.35) * 0.4 ** (missing - 1);
  const value = reach * Math.max(points, ability) + (1 - reach) * ability;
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
  const allowed = pointsAllowed(rs, park, a);
  if (!forMe) return near * (allowed && n >= c.milestone_points_threshold ? c.milestone_points / 2 : 0.6);
  const claim = ctx.canClaimNow && n >= need
    ? ctx.slotNow[INDEX[a]]! * Math.max(
      planAllows(ctx.weights.plan, ctx.view.round, c.rounds, 'ability') ? abilityValue(ctx, a) : 0,
      allowed && n >= c.milestone_points_threshold && planAllows(ctx.weights.plan, ctx.view.round, c.rounds, 'points') ? c.milestone_points : 0) : 0;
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

/** 本轮要是暴风雨，付最便宜的代价大约损失多少。 */
function stormCost(ctx: Context, handCount: number): number {
  const now = ctx.events.find((e) => e.now)?.effect;
  if (now?.type !== 'storm') return 0;
  const { ruleset: rs, players, me } = ctx.view;
  const mine = players[me]!;
  if (!mine.abilityUsed && rs.abilities.parks[mine.park]?.type === 'block') return 0.1 * ctx.turnsAfter;
  const card = ctx.turnsAfter > 0 ? 0.7 : 0.5;
  let best = Infinity;
  const costs = stormCosts(rs, mine, now.costs);
  for (let k = 0; k <= Math.min(costs, handCount); k++) {
    if (k < costs && !now.options.includes('lose_1_point') && k < handCount) continue;
    best = Math.min(best, k * card + (now.options.includes('lose_1_point') ? costs - k : 0));
  }
  return best;
}

/**
 * 某位对手能挡下移栽的概率。只用公开信息：还没露面的牌里庇护占多少、对方有几张手牌；
 * 庇护常被留在手里，所以比例略微调高。Parco delle Cave 没用过的专属技能是公开的。
 */
export function blockChance(ctx: Context, player: number): number {
  const { view } = ctx;
  const { ruleset: rs } = view;
  const o = view.players[player]!;
  const { protezione } = rs.abilities.skills;
  let hidden = 0;
  if (protezione.enabled) {
    if (ctx.shieldShare === undefined) {
      const seen = new Set([...view.hand, ...view.nursery, ...view.discard, ...view.players.flatMap((p) => p.planted)]);
      const unseen = Object.keys(rs.cards).filter((c) => !seen.has(c));
      ctx.shieldShare = unseen.length ? unseen.filter((c) => rs.cards[c]!.skill === 'protezione').length / unseen.length : 0;
    }
    hidden = 1 - (1 - Math.min(1, 1.3 * ctx.shieldShare)) ** o.handCount;
  }
  const park = !o.abilityUsed && rs.abilities.parks[o.park]?.type === 'block' ? 0.7 : 0;
  return 1 - (1 - hidden) * (1 - park);
}

/**
 * 短程推演：接下来两轮各种一张，按先后试遍手牌的组合，取最好的计划；其余手牌只算少量备用价值。
 * 以后抽到的牌也能种，所以手牌的好处要打折。
 */
function planAhead(ctx: Context, planted: readonly CardId[], hand: readonly CardId[]): number {
  if (hand.length === 0) return 0;
  const base = plantedValue(ctx, ctx.view.players[ctx.view.me]!.park, planted);
  const first = valuesAdding(ctx, planted, hand).map((v) => v - base);
  const spare = first.toSorted((a, b) => b - a).slice(2).reduce((v, g, i) => v + (i === 0 ? 0.12 : i === 1 ? 0.06 : 0) * g, 0);
  if (hand.length === 1 || ctx.turnsAfter < 2) return PLAN[0] * Math.max(...first) + (hand.length > 1 ? PLAN[2] * first.toSorted((a, b) => b - a)[1]! : 0) + spare;
  let best = -Infinity;
  hand.forEach((card, i) => {
    const rest = hand.toSpliced(i, 1);
    const then = Math.max(...valuesAdding(ctx, [...planted, card], rest)) - base - first[i]!;
    best = Math.max(best, PLAN[0] * first[i]! + PLAN[1] * then);
  });
  return best + spare;
}
/** 下一轮、再下一轮那张牌的权重；只剩一轮时第二张的权重。由同桌对打选出。 */
const PLAN = [0.5, 0.3, 0.2] as const;

/** 手牌的价值：终局计分＋以后种下的潜力＋庇护的防御作用。 */
function handValue(ctx: Context, planted: readonly CardId[], hand: readonly CardId[]): number {
  const { view, turnsAfter } = ctx;
  const { abilities, cards } = view.ruleset;
  const per = view.ruleset.config.hand_cards_per_point;
  const shield = abilities.skills.protezione.enabled && hand.some((c) => cards[c]!.skill === 'protezione');
  // 以后每轮抽一张、种一张，手牌数大致不变
  let v = per ? (turnsAfter === 0 ? Math.floor(hand.length / per) : hand.length / per) : 0;
  if (turnsAfter > 0) {
    v += planAhead(ctx, planted, hand);
  }
  if (shield) v += 0.15;
  if (view.phase !== 'event' && view.next !== 'round') v -= stormCost(ctx, hand.length);
  return v;
}

export function positionValue(ctx: Context, planted: readonly CardId[], hand: readonly CardId[]): number {
  return plantedValue(ctx, ctx.view.players[ctx.view.me]!.park, planted) + handValue(ctx, planted, hand);
}

/** 每种植物各一张，代表未知的牌。 */
export function samples(view: PlayerView): CardId[] {
  return Object.keys(view.ruleset.plants).map((id) => `${id}#1`);
}

/** 多抽一张牌平均值多少。 */
export function drawGain(ctx: Context, planted: readonly CardId[], hand: readonly CardId[]): number {
  let v = ctx.drawGains.get(hand.length);
  if (v === undefined) {
    const all = samples(ctx.view);
    v = all.reduce((sum, c) => sum + handValue(ctx, planted, [...hand, c]), 0) / all.length - handValue(ctx, planted, hand);
    ctx.drawGains.set(hand.length, v);
  }
  return v;
}

/** 移栽后的事件形势：对手 target 失去 lose、得到 get。返回用于估自己的局面，和对手在本轮事件上的损失。 */
export function afterTransplant(ctx: Context, target: number, lose: CardId, get: CardId): { ctx: Context; harm: number } {
  const attrs = attrsOf(ctx.view);
  const mine = ctx.view.players[ctx.view.me]!;
  const rival = ctx.rivals[target]!;
  const c = rival.counts.slice();
  for (const i of attrs.get(lose)!) c[i]!--;
  for (const i of attrs.get(get)!) c[i]!++;
  const types = (x: readonly number[]): number => x.filter((n) => n > 0).length;
  const plus = c[INDEX.habitat]! >= ctx.view.ruleset.config.milestone_ability_threshold ? rival.plus : 0; // 减到门槛以下，能力暂停
  const up = (n: number, p: number): number => (n > 0 ? n + p : 0);
  const others = ctx.rivals.map((r, i) => (i === target ? { counts: c, plus } : r)).filter((r) => r !== null);
  const rivalMax = c.map((_, i) => Math.max(...others.map((r) => up(r.counts[i]!, r.plus))));
  const rivalTypes = Math.max(...others.map((r) => up(types(r.counts), r.plus)));
  const key = `${rivalMax.join()}|${rivalTypes}`;
  let next = ctx.variants.get(key);
  if (!next) ctx.variants.set(key, (next = { ...ctx, rivalMax, rivalTypes, tables: new Map() }));
  // 对手原本能在本轮事件得分，移栽后得不到
  let harm = 0;
  const now = ctx.events.find((e) => e.now)?.effect;
  if (now?.type === 'most' || now?.type === 'most_attribute_types') {
    const measure = (x: readonly number[]): number => (now.type === 'most' ? x[INDEX[now.attribute]]! : types(x));
    const own = counts(ctx.view, mine.planted);
    const before = Math.max(measure(own), ...ctx.rivals.filter((r) => r !== null).map((r) => up(measure(r.counts), r.plus)));
    for (const i of attrs.get(get)!) own[i]!--;
    for (const i of attrs.get(lose)!) own[i]!++;
    const after = Math.max(measure(own), now.type === 'most' ? rivalMax[INDEX[now.attribute]]! : rivalTypes);
    const wins = (x: number, top: number): number => (x > 0 && x >= top ? 1 : 0);
    harm = now.points * (wins(up(measure(rival.counts), rival.plus), before) - wins(up(measure(c), plus), after));
  }
  return { ctx: next, harm };
}
