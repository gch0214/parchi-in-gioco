import {
  activePerk, countAttribute, nextFloat, nextInt, qualified, scoreOf, slotsLeft, type Action, type Attribute, type CardId, type PlayerId, type PlayerView, type RngHolder, type SkillId,
} from '../engine/index.ts';
import { abilityValue, blockChance, makeContext, plantedValue, positionValue, valuesAdding, waitValue, type Context, type Weights } from './evaluate.ts';

/**
 * full（均衡型，即“普通”）：综合所有得分来源、剩余轮数和手牌价值，始终选自己认为最好的。
 * easy（“轻松”）：同上，偶尔选次优的牌。
 * 以下只用于模拟对照。goal（目标型）：优先公园目标。develop（发展型）：优先占里程碑、拿能力。
 * greedy：只种植、换苗圃和占里程碑。random（随机型）：随机选合法动作。
 */
export type Style = 'random' | 'greedy' | 'goal' | 'develop' | 'easy' | 'full';

const WEIGHTS: Partial<Record<Style, Weights>> = {
  goal: { goal: 2, milestone: 0.2, event: 0.2, ability: 1 },
  develop: { goal: 0.2, milestone: 2, event: 0.2, ability: 3 },
};

type Of<T extends Action['type']> = Extract<Action, { type: T }>;

const EASY_SLIP = 0.35;
const SLIPS = new Set<Action['type']>(['open', 'place', 'skill', 'plant', 'exchange', 'discard', 'milestone']);

/** 从合法动作中选一个。只读取 view，因此无法偷看隐藏信息。 */
export function chooseAction(view: PlayerView, legal: readonly Action[], style: Style, rng: RngHolder): Action {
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
  const ctx = makeContext(view, WEIGHTS[style]);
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
      const gain = finish(ctx, planted, [...without(hand, a.give), p.give], slots) - now;
      // 对喊价者越有用，越可能被选中
      const chosen = Math.min(1, Math.max(0.2, 0.4 + 0.3 * swing(ctx, p.from, p.give, a.give)));
      return now + (gain - favour(ctx, p.from, swing(ctx, p.from, p.give, a.give)) + unlockBonus(ctx)) * chosen;
    }
    case 'call_choose': {
      const p = view.pending;
      const now = finish(ctx, planted, hand, slots);
      const offer = p?.type === 'call_choice' ? p.answers.find((o) => o.player === a.player) : undefined;
      if (!offer || p?.type !== 'call_choice') return now;
      return finish(ctx, planted, [...without(hand, p.give), offer.give], slots) - 0.02 - favour(ctx, offer.player, swing(ctx, offer.player, offer.give, p.give)) + unlockBonus(ctx);
    }
    case 'skip_ability':
      return finish(ctx, planted, hand, slots);
    case 'exchange':
      return finish(ctx, planted, [...without(hand, ...a.give), ...a.take], slots) - 0.02;

    // ----- 扣牌阶段 -----
    case 'place': {
      const rest = without(hand, a.card);
      if (a.use === 'plant') return finish(ctx, [...planted, a.card], rest, slots - 1);
      // 亮牌后局面会变，竖放要比横放有把握才划算
      return plannedSkill(ctx, a.card, planted, rest) - 0.15;
    }
    case 'ready':
      return positionValue(ctx, planted, hand);

    // ----- 技能与里程碑 -----
    case 'skill':
      return skillValue(ctx, a, planted, hand);
    case 'skip_skill':
      return positionValue(ctx, planted, hand);
    case 'plant':
      return positionValue(ctx, [...planted, a.card], without(hand, a.card));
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
        ? positionValue(ctx, planted, [...without(hand, a.card), ...(p.type === 'trapianto' && view.ruleset.abilities.skills.protezione.gainCard ? [p.card] : [])]) + skillBonus(ctx, planted)
        : positionValue(ctx, planted, hand) - reserve;
    }
    case 'discard':
      return finish(ctx, planted, without(hand, ...a.cards), slots);
    case 'storm_pay': {
      const e = view.ruleset.events[view.currentEvent]!.effect;
      const costs = e.type === 'storm' ? e.costs - a.discard.length : 0;
      return positionValue(ctx, planted, without(hand, ...a.discard)) - Math.min(costs, me.eventPoints);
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

/** 先锋能力：发动技能后多抽的牌值多少。 */
function skillBonus(ctx: Context, planted: readonly CardId[]): number {
  const { ruleset: rs, players, me } = ctx.view;
  const perk = activePerk(rs, { planted, milestones: players[me]!.milestones }, 'draw_after_skill');
  return perk ? perk.cards * (0.5 + (ctx.turnsAfter > 0 ? 0.2 : 0)) : 0;
}

/** 结算一次技能后的估值；hand 不含发动用的那张。 */
function skillValue(ctx: Context, a: Of<'skill'>, planted: readonly CardId[], hand: readonly CardId[]): number {
  const { view } = ctx;
  switch (a.skill) {
    case 'propagazione':
    case 'rigenerazione': {
      const after = [...planted, a.take];
      return positionValue(ctx, after, hand) + skillBonus(ctx, after);
    }
    case 'scambio':
      return finish(ctx, planted, [...without(hand, ...a.give), ...a.take], 1) + skillBonus(ctx, planted);
    case 'trapianto': {
      const other = view.players[a.target]!;
      const mine = positionValue(ctx, [...without(planted, a.own), a.theirs], hand);
      const harm = plantedValue(ctx, other.park, other.planted, false)
        - plantedValue(ctx, other.park, [...without(other.planted, a.theirs), a.own], false);
      // 被庇护挡下时，对方还会得到这张移栽牌
      const blocked = blockChance(ctx, a.target);
      const gift = view.ruleset.abilities.skills.protezione.gainCard ? 0.6 / (view.players.length - 1) : 0;
      return (1 - blocked) * (mine + harm / (view.players.length - 1)) + blocked * (positionValue(ctx, planted, hand) - gift) + skillBonus(ctx, planted);
    }
  }
}

/** 扣牌时预估：按眼前能选的最好目标算。 */
function plannedSkill(ctx: Context, card: CardId, planted: readonly CardId[], hand: readonly CardId[]): number {
  const { view } = ctx;
  const { ruleset: rs } = view;
  const skill: SkillId = rs.cards[card]!.skill;
  const targets = ((): Of<'skill'>[] => {
    switch (skill) {
      case 'propagazione': return view.nursery.map((take) => ({ type: 'skill', skill, take }));
      case 'rigenerazione': return view.discard.map((take) => ({ type: 'skill', skill, take }));
      case 'trapianto':
        return view.players.flatMap((o, target) => (target === view.me || activePerk(rs, o, 'shelter') ? []
          : view.players[view.me]!.planted.flatMap((own) => o.planted.map((theirs) => ({ type: 'skill' as const, skill, own, target, theirs })))));
      case 'scambio': {
        if (hand.length === 0) return [];
        const out: Of<'skill'>[] = [{ type: 'skill', skill, give: [], take: [] }];
        // 只看换一张的情形：换两张的机会更多，但亮牌前苗圃也会变
        for (const g of hand) for (const t of view.nursery) out.push({ type: 'skill', skill, give: [g], take: [t] });
        return out;
      }
      case 'protezione': return [];
    }
  })();
  return Math.max(positionValue(ctx, planted, hand), ...targets.map((t) => skillValue(ctx, t, planted, hand)));
}

/** 假设用完剩余的种植次数（每次种最好的一张），再估值。 */
function finish(ctx: Context, planted: readonly CardId[], hand: readonly CardId[], slots: number): number {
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
  return positionValue(ctx, p, h);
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

/** 每种植物各一张，代表未知的牌。 */
function samples(view: PlayerView): CardId[] {
  return Object.values(view.ruleset.plants).map((p) => `${p.id}#1`);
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
    gains = new Map(samples(view).map((c) => [c, Math.max(0, finish(ctx, planted, [...rest, c], slots) - now + unlockBonus(ctx))]));
    ctx.callGains.set(give, gains);
  }
  const all = [...gains];
  const wanted = all.filter(([c]) => rs.cards[c]!.attributes.includes(want)).map(([, g]) => g).sort((x, y) => y - x);
  const share = wanted.length / all.length;
  const limit = (i: PlayerId): number => activePerk(rs, players[i]!, 'trades')?.trades ?? rs.config.trades_per_round;
  // 每位对手拿得出这种牌、又想要 give 的概率
  const answer = players.map((p, i) => (i === me || p.trades >= limit(i) ? 0
    : (1 - (1 - share) ** p.handCount) * Math.min(1, Math.max(0, appeal(ctx, i, give) - 0.8) / 2)));
  const cost = players.reduce((v, _, i) => v + answer[i]! * favour(ctx, i, appeal(ctx, i, give) - 1), 0);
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
