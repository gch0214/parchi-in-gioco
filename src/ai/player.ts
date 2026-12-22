import {
  activePerk, countAttribute, nextFloat, nextInt, qualified, scoreOf, slotsLeft, type Action, type Attribute, type CardId, type PlayerId, type PlayerView, type RngHolder, type SkillId,
} from '../engine/index.ts';
import { combinations, stormCosts } from '../engine/legal.ts';
import { BALANCED, abilityValue, afterTransplant, blockChance, drawGain, makeContext, plantedValue, positionValue, samples, valuesAdding, waitValue, type Context, type MilestonePlan, type Weights } from './evaluate.ts';

/**
 * full（均衡型，即“普通”）：综合所有得分来源、剩余轮数和手牌价值，始终选自己认为最好的。
 * easy（“轻松”）：同上，偶尔选次优的牌。
 * 以下只用于模拟对照。goal（目标型）：优先公园目标。develop（发展型）：优先占里程碑、拿能力。
 * event（事件型）：优先争事件积分。
 * greedy：只种植、换苗圃和占里程碑。random（随机型）：随机选合法动作。
 */
export type Style = 'random' | 'greedy' | 'goal' | 'develop' | 'event' | 'easy' | 'full';

const WEIGHTS: Partial<Record<Style, Weights>> = {
  goal: { goal: 2, milestone: 0.2, event: 0.2, ability: 1 },
  event: { goal: 0.2, milestone: 0.2, event: 2, ability: 1 },
  develop: { goal: 0.2, milestone: 2, event: 0.2, ability: 3 },
};

type Of<T extends Action['type']> = Extract<Action, { type: T }>;

const EASY_SLIP = 0.35;
const SLIPS = new Set<Action['type']>(['open', 'place', 'skill', 'plant', 'exchange', 'discard', 'milestone']);

/** 从合法动作中选一个。只读取 view，因此无法偷看隐藏信息。 */
export function chooseAction(view: PlayerView, legal: readonly Action[], style: Style, rng: RngHolder, plan?: MilestonePlan): Action {
  if (style === 'random') {
    // 先抽动作类型再抽动作，避免组合数多的动作淹没其他动作
    const can = legal.filter((a) => a.type !== 'unplace' && a.type !== 'unready');
    const types = [...new Set(can.map((a) => a.type))];
    const type = types[nextInt(rng, types.length)];
    const same = can.filter((a) => a.type === type);
    return same[nextInt(rng, same.length)]!;
  }
  const options = legal.filter((a) => {
    switch (a.type) {
      case 'unplace': case 'unready': return false;
      case 'call': case 'skill': case 'ability': return style !== 'greedy';
      case 'place': return style !== 'greedy' || a.use === 'plant';
      default: return true;
    }
  });
  if (options.length === 1) return options[0]!;
  const ctx = makeContext(view, plan ? { ...(WEIGHTS[style] ?? BALANCED), plan } : WEIGHTS[style]);
  const ranked = options.map((action) => ({ action, value: actionValue(ctx, action, style) }));
  const top = Math.max(...ranked.map((x) => x.value));
  let best = ranked.filter((x) => x.value > top - 1e-9);
  if (style === 'easy' && SLIPS.has(best[0]!.action.type) && nextFloat(rng) < EASY_SLIP) {
    const rest = ranked.filter((x) => x.value <= top - 1e-9 && SLIPS.has(x.action.type) && x.value > -Infinity);
    const second = Math.max(...rest.map((x) => x.value));
    if (rest.length > 0) best = rest.filter((x) => x.value > second - 1e-9);
  }
  return best[nextInt(rng, best.length)]!.action;
}

/** 每张只移除一次：估值时会混入代表未知牌的样本，可能与手牌重名。 */
function without(zone: readonly CardId[], ...cards: CardId[]): CardId[] {
  const out = zone.slice();
  for (const c of cards) {
    const i = out.indexOf(c);
    if (i >= 0) out.splice(i, 1);
  }
  return out;
}

function actionValue(ctx: Context, a: Action, style: Style): number {
  const { view, slots } = ctx;
  const me = view.players[view.me]!;
  const { hand } = view;
  // 自己已横放扣下的牌一定会种下
  const planted = view.phase === 'commit' ? [...me.planted, ...me.placed.flatMap((p) => (p.use === 'plant' ? [p.card!] : []))] : me.planted;
  /** 专属技能整局一次，越早用越要有足够收益。 */
  const reserve = 0.1 * ctx.turnsAfter;

  switch (a.type) {
    case 'open':
      return positionValue(ctx, [...planted, ...a.cards], without(hand, ...a.cards));

    // ----- 交易阶段 -----
    case 'trade_done':
      return finish(ctx, planted, hand, slots);
    case 'call':
      return callValue(ctx, a.give, a.want);
    case 'call_answer': {
      const p = view.pending;
      const now = finish(ctx, planted, hand, slots);
      if (a.give === null || p?.type !== 'call') return now;
      if (style === 'greedy') return -Infinity;
      const gain = finish(ctx, planted, [...without(hand, a.give), p.give], slots) - now + dealPoints(ctx, view.me);
      // 对喊价者越有用，越可能被选中
      const chosen = Math.min(1, Math.max(0.2, 0.4 + 0.3 * swing(ctx, p.from, p.give, a.give)));
      return now + (gain - favour(ctx, p.from, swing(ctx, p.from, p.give, a.give) + dealPoints(ctx, p.from)) + unlockBonus(ctx)) * chosen;
    }
    case 'call_choose': {
      const p = view.pending;
      const now = finish(ctx, planted, hand, slots);
      const offer = p?.type === 'call_choice' ? p.answers.find((o) => o.player === a.player) : undefined;
      if (!offer || p?.type !== 'call_choice') return now;
      return finish(ctx, planted, [...without(hand, p.give), offer.give], slots) - 0.02 + dealPoints(ctx, view.me) - favour(ctx, offer.player, swing(ctx, offer.player, offer.give, p.give) + dealPoints(ctx, offer.player)) + unlockBonus(ctx);
    }
    case 'skip_ability':
      return finish(ctx, planted, hand, slots);
    case 'exchange':
      return finish(ctx, planted, [...without(hand, ...a.give), ...a.take], slots) - 0.02;

    // ----- 扣牌阶段 -----
    case 'place': {
      const rest = without(hand, a.card);
      if (a.use === 'plant') {
        const now = finish(ctx, [...planted, a.card], rest, slots - 1);
        // 水岸能力：种下后还可以换成苗圃里的一张
        const swap = activePerk(view.ruleset, { planted: [...planted, a.card], milestones: me.milestones }, 'swap_planted');
        return swap ? Math.max(now, ...view.nursery.map((t) => finish(ctx, [...planted, t], rest, slots - 1) - 0.02)) : now;
      }
      // 亮牌后局面会变，竖放要比横放有把握才划算
      return plannedSkill(ctx, a.card, planted, rest, slots - 1) - 0.15;
    }
    case 'ready':
      return positionValue(ctx, planted, hand);

    // ----- 技能与里程碑 -----
    case 'swap_planted':
      return a.swap ? positionValue(ctx, [...without(planted, a.swap.give), a.swap.take], hand) - 0.02 : positionValue(ctx, planted, hand);
    case 'skill':
      return skillValue(ctx, a, planted, hand);
    case 'skip_skill':
      return positionValue(ctx, planted, hand);
    case 'plant':
      return positionValue(ctx, [...planted, a.card], without(hand, a.card));
    case 'skip_plant':
      return positionValue(ctx, planted, hand);
    case 'skill_draw':
      return positionValue(ctx, planted, hand) + drawGain(ctx, planted, hand);
    case 'milestone': {
      const c = view.ruleset.config;
      const value = a.choice === 'points' ? c.milestone_points : ctx.weights.ability * abilityValue(ctx, a.attribute);
      if (style === 'develop') return value; // 能占就占
      return value - waitValue(ctx, a.attribute, countAttribute(view.ruleset, planted, a.attribute), unclaimed(ctx));
    }
    case 'milestone_pass':
      return 0;

    case 'ability':
      switch (a.ability) {
        case 'refresh_nursery':
          return refreshValue(ctx) - reserve;
        case 'swap_discard':
          return finish(ctx, planted, [...without(hand, a.give), a.take], slots) - reserve;
        case 'exchange':
          return finish(ctx, planted, [...without(hand, ...a.give), ...a.take], slots) - reserve;
        case 'draw_discard':
          return drawDiscardValue(ctx); // 只有成交后才能用，不必留
        case 'discard_extra_plant':
          return finish(ctx, planted, without(hand, ...a.cards), slots + 1) - reserve;
        case 'order_events':
          return finish(ctx, planted, hand, slots) + 0.1; // 没有代价，早用信息更多
      }
      break;
    case 'order_events':
      return a.order.reduce((v, id, i) => v + eventLead(ctx, id) * (a.order.length - i), 0);

    // ----- 响应与事件 -----
    case 'respond': {
      const p = view.pending!;
      if (a.with === 'pass') return positionValue(ctx, p.type === 'trapianto' ? [...without(planted, p.theirs), p.own] : planted, hand);
      return a.with === 'protezione'
        ? shielded(ctx, planted, without(hand, a.card), p.type === 'trapianto' ? p.card : null)
        : positionValue(ctx, planted, hand) - reserve;
    }
    case 'discard':
      return finish(ctx, planted, without(hand, ...a.cards), slots);
    case 'storm_pay': {
      const e = view.ruleset.events[view.currentEvent]!.effect;
      const costs = e.type === 'storm' ? stormCosts(view.ruleset, me, e.costs) - a.discard.length : 0;
      return positionValue(ctx, planted, without(hand, ...a.discard)) - costs;
    }
    case 'event_bonus':
      return a.use ? 1 : 0; // 每次事件得分相同，等待没有好处
  }
  throw new Error(`未处理的动作：${a.type}`);
}

/** 自己有几种属性够格、还没占且仍有名额。 */
function unclaimed(ctx: Context): number {
  const { ruleset: rs, players, me } = ctx.view;
  return new Set(qualified(rs, players[me]!).map((q) => q.attribute).filter((a) => slotsLeft(rs, players, a) > 0)).size;
}

/** 打出庇护之后：按规则得到对方的移栽牌，或抽牌。 */
function shielded(ctx: Context, planted: readonly CardId[], hand: readonly CardId[], card: CardId | null): number {
  const { gainCard, drawCards = 0 } = ctx.view.ruleset.abilities.skills.protezione;
  if (gainCard && card) return positionValue(ctx, planted, [...hand, card]);
  return positionValue(ctx, planted, hand) + (drawCards > 0 ? drawCards * drawGain(ctx, planted, hand) : 0);
}

/** 用完技能之后：不种、再种一张最好的手牌，或（先锋能力）抽一张牌，取最好的。少一张手牌的代价已含在手牌价值里。 */
function followUp(ctx: Context, planted: readonly CardId[], hand: readonly CardId[]): number {
  const stay = positionValue(ctx, planted, hand);
  const draw = skillDraws(ctx, planted) > 0 ? stay + drawGain(ctx, planted, hand) : stay;
  return hand.length > 0 ? Math.max(draw, finish(ctx, planted, hand, 1)) : draw;
}

function skillDraws(ctx: Context, planted: readonly CardId[]): number {
  const { ruleset: rs, players, me } = ctx.view;
  const { milestones, perkUses } = players[me]!;
  return activePerk(rs, { planted, milestones, perkUses }, 'draw_after_skill')?.cards ?? 0;
}

/** 结算一次技能后的估值，含之后可再种的一棵；hand 不含发动用的那张。 */
function skillValue(ctx: Context, a: Of<'skill'>, planted: readonly CardId[], hand: readonly CardId[]): number {
  const { view } = ctx;
  switch (a.skill) {
    case 'propagazione':
    case 'rigenerazione':
      return followUp(ctx, [...planted, a.take], hand);
    case 'scambio': {
      const h = [...without(hand, ...a.give), ...a.take];
      const plant = finish(ctx, planted, h, 1);
      return skillDraws(ctx, planted) > 0 ? Math.max(plant, positionValue(ctx, planted, h) + drawGain(ctx, planted, h)) : plant;
    }
    case 'trapianto': {
      const other = view.players[a.target]!;
      const after = afterTransplant(ctx, a.target, a.theirs, a.own);
      const mine = followUp(after.ctx, [...without(planted, a.own), a.theirs], hand);
      const harm = after.harm + plantedValue(ctx, other.park, other.planted, false)
        - plantedValue(ctx, other.park, [...without(other.planted, a.theirs), a.own], false);
      const blocked = blockChance(ctx, a.target);
      return (1 - blocked) * (mine + harm / (view.players.length - 1)) + blocked * followUp(ctx, planted, hand);
    }
  }
}

/** 移栽的候选很多：先粗略排序，只细算最好的几个。 */
function shortlist(ctx: Context, planted: readonly CardId[]): Of<'skill'>[] {
  const { view } = ctx;
  const all = view.players.flatMap((o, target) => (target === view.me || activePerk(view.ruleset, o, 'shelter') ? []
    : view.players[view.me]!.planted.flatMap((own) => o.planted.map((theirs) => {
      const after = afterTransplant(ctx, target, theirs, own);
      const gain = plantedValue(after.ctx, view.players[view.me]!.park, [...without(planted, own), theirs])
        + (after.harm + plantedValue(ctx, o.park, o.planted, false) - plantedValue(ctx, o.park, [...without(o.planted, theirs), own], false)) / (view.players.length - 1);
      const base = plantedValue(ctx, view.players[view.me]!.park, planted);
      return { a: { type: 'skill' as const, skill: 'trapianto' as const, own, target, theirs }, v: (1 - blockChance(ctx, target)) * (gain - base) };
    }))));
  return all.sort((x, y) => y.v - x.v).slice(0, 4).map((x) => x.a);
}

/** 扣牌时预估：先种下同时横放的 others 张，再按眼前能选的最好目标发动技能。 */
function plannedSkill(ctx: Context, card: CardId, before: readonly CardId[], held: readonly CardId[], others: number): number {
  const { view } = ctx;
  const [planted, hand] = plantBest(ctx, before, held, others);
  const skill: SkillId = view.ruleset.cards[card]!.skill;
  const targets = ((): Of<'skill'>[] => {
    switch (skill) {
      case 'propagazione': return view.nursery.map((take) => ({ type: 'skill', skill, take }));
      case 'rigenerazione': return view.discard.map((take) => ({ type: 'skill', skill, take }));
      case 'trapianto': return shortlist(ctx, planted);
      case 'scambio': {
        if (hand.length === 0) return [];
        const out: Of<'skill'>[] = [{ type: 'skill', skill, give: [], take: [] }];
        const most = view.ruleset.abilities.skills.scambio.maxCards ?? 0;
        for (let k = 1; k <= most; k++) {
          const takes = combinations(view.nursery, k);
          for (const give of combinations(hand, k)) for (const take of takes) out.push({ type: 'skill', skill, give, take });
        }
        return out;
      }
      case 'protezione': return [];
    }
  })();
  return Math.max(positionValue(ctx, planted, hand), ...targets.map((t) => skillValue(ctx, t, planted, hand)));
}

/** 种下最好的 slots 张，返回种下后的公园和手牌。 */
function plantBest(ctx: Context, planted: readonly CardId[], hand: readonly CardId[], slots: number): [readonly CardId[], readonly CardId[]] {
  let p = planted;
  let h = hand;
  for (let i = 0; i < slots && h.length > 0; i++) {
    let best = h[0]!;
    let top = -Infinity;
    valuesAdding(ctx, p, h).forEach((v, k) => {
      if (v > top + 1e-9) [top, best] = [v, h[k]!];
    });
    p = [...p, best];
    h = without(h, best);
  }
  return [p, h];
}

/** 假设用完剩余的种植次数（每次种最好的一张），再估值。 */
function finish(ctx: Context, planted: readonly CardId[], hand: readonly CardId[], slots: number): number {
  return positionValue(ctx, ...plantBest(ctx, planted, hand, slots));
}

/** 从公开信息看，某张牌对某位玩家的吸引力。 */
function appeal(ctx: Context, player: number, card: CardId): number {
  const key = `${player}|${card}`;
  let v = ctx.appeals.get(key);
  if (v === undefined) {
    const o = ctx.view.players[player]!;
    v = plantedValue(ctx, o.park, [...o.planted, card], false) - plantedValue(ctx, o.park, o.planted, false);
    ctx.appeals.set(key, v);
  }
  return v;
}

/** 观赏能力：这位玩家本轮第一次成交能得几分。 */
function dealPoints(ctx: Context, player: PlayerId): number {
  const p = ctx.view.players[player]!;
  const perk = p.trades > 0 ? null : activePerk(ctx.view.ruleset, p, 'trades');
  return perk && (perk.maxPoints === 0 || (p.perkUses[perk.attribute] ?? 0) < perk.maxPoints) ? perk.points : 0;
}

function unlockBonus(ctx: Context): number {
  const { ruleset: rs, players, me } = ctx.view;
  const p = players[me]!;
  return rs.abilities.parks[p.park]?.type === 'draw_discard' && !p.abilityUsed ? 0.4 : 0;
}

/** 从公开信息看，对方交出 lose、得到 get 之后好了多少。 */
function swing(ctx: Context, player: PlayerId, lose: CardId, get: CardId): number {
  return appeal(ctx, player, get) - appeal(ctx, player, lose);
}

/** 成交让对方得利的代价。对方分数领先于自己时看得更重。 */
function favour(ctx: Context, player: PlayerId, gain: number): number {
  const { ruleset: rs, players, me } = ctx.view;
  const totals = (ctx.totals ??= players.map((p) => scoreOf(rs, p, p.handCount).total));
  const leads = totals[player]! > totals[me]! && totals.every((x) => x <= totals[player]!);
  return Math.max(0, gain) * (leads ? 0.5 : 0.5 / (players.length - 1));
}

/** 喊价的期望：估计有几人会响应、最好的一张能有多大收益。 */
function callValue(ctx: Context, give: CardId, want: Attribute): number {
  const { view, slots } = ctx;
  const { ruleset: rs, players, me } = view;
  const planted = players[me]!.planted;
  const now = finish(ctx, planted, view.hand, slots);
  let gains = ctx.callGains.get(give);
  if (!gains) {
    const rest = without(view.hand, give);
    gains = new Map(samples(view).map((c) => [c, Math.max(0, finish(ctx, planted, [...rest, c], slots) - now + unlockBonus(ctx) + dealPoints(ctx, me))]));
    ctx.callGains.set(give, gains);
  }
  const all = [...gains];
  const wanted = all.filter(([c]) => rs.cards[c]!.attributes.includes(want)).map(([, g]) => g).sort((x, y) => y - x);
  const share = wanted.length / all.length;
  const limit = (i: PlayerId): number => activePerk(rs, players[i]!, 'trades')?.trades ?? rs.config.trades_per_round;
  // 每位对手拿得出这种牌、又想要 give 的概率
  const answer = players.map((p, i) => (i === me || p.trades >= limit(i) ? 0
    : (1 - (1 - share) ** p.handCount) * Math.min(1, Math.max(0, appeal(ctx, i, give) + dealPoints(ctx, i) - 0.8) / 2)));
  const cost = players.reduce((v, _, i) => v + answer[i]! * favour(ctx, i, appeal(ctx, i, give) + dealPoints(ctx, i) - 1), 0);
  let value = 0;
  let none = 1; // 没有人拿出前 k 好的牌
  wanted.forEach((g, k) => {
    const next = answer.reduce((v, q) => v * (1 - (q * (k + 1)) / wanted.length), 1);
    value += g * (none - next);
    none = next;
  });
  return now + value - cost;
}

/** Sempione：换一批苗圃之后，苗圃交换能有多大收益。 */
function refreshValue(ctx: Context): number {
  const { view, slots } = ctx;
  const me = view.players[view.me]!;
  const base = finish(ctx, me.planted, view.hand, slots);
  if (me.exchanged || view.ruleset.events[view.currentEvent]!.effect.block_nursery_trade) return base - 1;
  const best = (nursery: readonly CardId[]): number =>
    Math.max(base, ...view.hand.flatMap((g) => nursery.map((t) => finish(ctx, me.planted, [...without(view.hand, g), t], slots))));
  const all = samples(view);
  const k = view.nursery.length;
  const groups = Math.floor(all.length / Math.max(1, k));
  let sum = 0;
  for (let i = 0; i < groups; i++) sum += best(Array.from({ length: k }, (_, j) => all[i + j * groups]!));
  return base + sum / groups - best(view.nursery);
}

/** Boscoincittà：抽一张再弃一张的平均收益。 */
function drawDiscardValue(ctx: Context): number {
  const { view, slots } = ctx;
  const me = view.players[view.me]!;
  const all = samples(view);
  return all.reduce((v, c) => {
    const h = [...view.hand, c];
    return v + Math.max(...h.map((_, i) => finish(ctx, me.planted, h.toSpliced(i, 1), slots)));
  }, 0) / all.length;
}

/** 若此事件现在结算，自己领先多少。 */
function eventLead(ctx: Context, id: string): number {
  const e = ctx.view.ruleset.events[id]!.effect;
  const me = ctx.view.players[ctx.view.me]!;
  const only: Context = { ...ctx, bonus: 0, events: [{ effect: e, p: 1, now: false }], tables: new Map() };
  const none: Context = { ...only, events: [], tables: new Map() };
  return plantedValue(only, me.park, me.planted) - plantedValue(none, me.park, me.planted);
}
