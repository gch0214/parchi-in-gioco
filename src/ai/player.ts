import { activePerk, nextFloat, nextInt, type Action, type CardId, type PlayerView, type RngHolder } from '../engine/index.ts';
import { abilityValue, makeContext, plantedValue, positionValue, type Context } from './evaluate.ts';

/** greedy：只做苗圃交换和种植。full：还会主动交易、发动植物技能和专属技能。 */
export type Style = 'greedy' | 'full';

/** 从合法动作中选一个。只读取 view，因此无法偷看隐藏信息。 */
export function chooseAction(view: PlayerView, legal: readonly Action[], style: Style, rng: RngHolder): Action {
  const options = style === 'full' ? legal : legal.filter((a) => a.type !== 'trade_propose' && a.type !== 'skill' && a.type !== 'ability');
  if (options.length === 1) return options[0]!;
  const ctx = makeContext(view);
  const first = options[0]!;
  if (first.type === 'milestone') {
    // 按估值差的大小随机取舍：差距越大越确定，差距小时两种都会出现
    const gap = abilityValue(ctx, first.attribute) - view.ruleset.config.milestone_points;
    const choice = nextFloat(rng) < 1 / (1 + Math.exp(-gap / 0.8)) ? 'ability' : 'points';
    return options.find((a) => a.type === 'milestone' && a.attribute === first.attribute && a.choice === choice)!;
  }
  let best: Action[] = [];
  let top = -Infinity;
  for (const a of options) {
    const v = actionValue(ctx, a, style);
    if (v > top + 1e-9) {
      top = v;
      best = [a];
    } else if (v > top - 1e-9) best.push(a);
  }
  return best[nextInt(rng, best.length)]!;
}

const without = (zone: readonly CardId[], ...cards: CardId[]): CardId[] => zone.filter((c) => !cards.includes(c));

function actionValue(ctx: Context, a: Action, style: Style): number {
  const { view } = ctx;
  const me = view.players[view.me]!;
  const { hand } = view;
  const planted = me.planted;
  const slots = view.turn ? Number(view.turn.actionLeft) + view.turn.extraPlants : 0;
  const extra = view.turn?.extraPlants ?? 0;
  /** 专属技能整局一次，越早用越要有足够收益。 */
  const reserve = 0.2 * ctx.turnsAfter;

  switch (a.type) {
    case 'open':
      return positionValue(ctx, [...planted, ...a.cards], without(hand, ...a.cards));
    case 'trade_pass':
      return positionValue(ctx, planted, hand);
    case 'trade_propose':
      return proposalValue(ctx, a.to, a.give);
    case 'trade_answer': {
      const p = view.pending;
      if (a.give === null || p?.type !== 'trade_answer') return positionValue(ctx, planted, hand);
      if (style === 'greedy') return -Infinity;
      // 自己获益为主，兼顾对方会不会同意
      const gain = positionValue(ctx, planted, [...without(hand, a.give), p.give]);
      const theirs = appeal(ctx, p.from, a.give) - appeal(ctx, p.from, p.give);
      return gain - 0.1 + Math.min(0, theirs) * 0.3;
    }
    case 'trade_confirm': {
      const p = view.pending;
      if (!a.accept || p?.type !== 'trade_confirm') return positionValue(ctx, planted, hand);
      return positionValue(ctx, planted, [...without(hand, p.give), p.get]) - 0.02;
    }
    case 'exchange':
      return finish(ctx, planted, [...without(hand, ...a.give), ...a.take], slots) - 0.02;
    case 'plant':
      return finish(ctx, [...planted, a.card], without(hand, a.card), view.pending ? extra : slots - 1);
    case 'skill': {
      const rest = without(hand, a.card);
      const bonus = skillBonus(ctx, planted);
      switch (a.skill) {
        case 'propagazione':
        case 'rigenerazione':
          return finish(ctx, [...planted, a.take], rest, extra) + skillBonus(ctx, [...planted, a.take]);
        case 'scambio':
          return finish(ctx, planted, [...without(rest, ...a.give), ...a.take], extra + 1) + bonus;
        case 'trapianto': {
          const other = view.players[a.target]!;
          const mine = finish(ctx, [...without(planted, a.own), a.theirs], rest, extra);
          const harm = plantedValue(ctx, other.park, other.planted, false)
            - plantedValue(ctx, other.park, [...without(other.planted, a.theirs), a.own], false);
          const blocked = finish(ctx, planted, rest, extra);
          return 0.8 * (mine + harm / (view.players.length - 1)) + 0.2 * blocked + bonus;
        }
      }
      break;
    }
    case 'ability':
      switch (a.ability) {
        case 'take_from_nursery':
        case 'take_from_discard':
          return finish(ctx, planted, [...hand, a.take], slots) - reserve;
        case 'exchange':
          return finish(ctx, planted, [...without(hand, ...a.give), ...a.take], slots) - reserve;
        case 'extra_plant':
          return finish(ctx, planted, hand, slots + 1) - reserve;
        case 'order_events':
          return finish(ctx, planted, hand, slots) + 0.1; // 没有代价，早用信息更多
      }
      break;
    case 'order_events':
      return a.order.reduce((v, id, i) => v + eventLead(ctx, id) * (a.order.length - i), 0);
    case 'end_turn':
      return positionValue(ctx, planted, hand);
    case 'respond': {
      const p = view.pending!;
      if (a.with === 'pass') {
        if (p.type === 'trapianto') return positionValue(ctx, [...without(planted, p.theirs), p.own], hand);
        return positionValue(ctx, planted, hand);
      }
      return a.with === 'protezione'
        ? positionValue(ctx, planted, without(hand, a.card)) + skillBonus(ctx, planted)
        : positionValue(ctx, planted, hand) - reserve;
    }
    case 'discard':
      return positionValue(ctx, planted, without(hand, ...a.cards));
    case 'lose_planted':
      return positionValue(ctx, without(planted, ...a.cards), hand);
    case 'event_bonus':
      return a.use ? 1 : 0; // 每次事件得分相同，等待没有好处
  }
  throw new Error('未处理的动作');
}

/** 先锋能力：发动技能后多抽的牌值多少。 */
function skillBonus(ctx: Context, planted: readonly CardId[]): number {
  const { ruleset: rs, players, me } = ctx.view;
  const perk = activePerk(rs, { planted, milestones: players[me]!.milestones }, 'draw_after_skill');
  return perk ? perk.cards * (0.5 + (ctx.turnsAfter > 0 ? 0.2 : 0)) : 0;
}

/** 假设用完剩余的种植次数（每次种最好的一张），再估值。 */
function finish(ctx: Context, planted: readonly CardId[], hand: readonly CardId[], slots: number): number {
  const park = ctx.view.players[ctx.view.me]!.park;
  let p = planted;
  let h = hand;
  for (let i = 0; i < slots && h.length > 0; i++) {
    let best = h[0]!;
    let top = -Infinity;
    for (const c of h) {
      const v = plantedValue(ctx, park, [...p, c]);
      if (v > top + 1e-9) [top, best] = [v, c];
    }
    p = [...p, best];
    h = without(h, best);
  }
  return positionValue(ctx, p, h);
}

/** 从公开信息看，某张牌对某位玩家的吸引力。 */
function appeal(ctx: Context, player: number, card: CardId): number {
  const o = ctx.view.players[player]!;
  return plantedValue(ctx, o.park, [...o.planted, card], false) - plantedValue(ctx, o.park, o.planted, false);
}

function proposalValue(ctx: Context, to: number, give: CardId): number {
  const { view } = ctx;
  const me = view.players[view.me]!;
  const now = positionValue(ctx, me.planted, view.hand);
  let mean = ctx.tradeMeans.get(give);
  if (mean === undefined) {
    // 对方回换的牌未知，按植物的平均价值估计
    const plants = Object.values(view.ruleset.plants);
    const rest = without(view.hand, give);
    mean = plants.reduce((v, p) => v + positionValue(ctx, me.planted, [...rest, `${p.id}#1`]), 0) / plants.length;
    ctx.tradeMeans.set(give, mean);
  }
  const ability = view.ruleset.abilities.parks[me.park];
  const unlocks = ability?.type === 'take_from_nursery' && ability.requiresTrade && !me.abilityUsed ? 0.6 : 0;
  // 对方越想要这张牌越可能成交；成交前自己还要确认；减去的常数用来避免无意义的频繁提议
  return now + (mean - now - 0.1 + unlocks) * Math.min(1, appeal(ctx, to, give) / 2);
}

/** 若此事件现在结算，自己领先多少。 */
function eventLead(ctx: Context, id: string): number {
  const e = ctx.view.ruleset.events[id]!.effect;
  const me = ctx.view.players[ctx.view.me]!;
  const only: Context = { ...ctx, bonus: 0, events: [{ effect: e, p: 1, now: false }], tables: new Map() };
  const none: Context = { ...only, events: [], tables: new Map() };
  return plantedValue(only, me.park, me.planted) - plantedValue(none, me.park, me.planted);
}
