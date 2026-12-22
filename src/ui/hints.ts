// 得分提示：只陈述眼前的事实，不替玩家判断哪张最好。只读 PlayerView，即公开信息和自己的手牌。
import {
  activePerk, ATTRIBUTES, countAttribute, countAttributeTypes, goalPoints, goalTop, slotsLeft, type Attribute, type CardId, type PlayerView,
} from '../engine/index.ts';
import { ATTR, myEffect } from './text.ts';

const LIMIT = 3;

export function goalsDone(v: PlayerView): boolean {
  const me = v.players[v.me]!;
  return v.ruleset.parks[me.park]!.goals.every((a) => countAttribute(v.ruleset, me.planted, a) >= goalTop(v.ruleset));
}

/** 本轮还能再种几棵：看空位，也看手里还有几张牌。 */
export function morePlants(v: PlayerView): number {
  const me = v.players[v.me]!;
  if (v.phase !== 'commit' || me.ready) return 0;
  return Math.max(0, Math.min(1 + me.extraPlants - me.placed.length, v.hand.length));
}

/** 只扣一张就确认时，要不要先问一声。 */
export function askMore(v: PlayerView): boolean {
  const me = v.players[v.me]!;
  return me.extraPlants > 0 && me.placed.length > 0 && morePlants(v) > 0;
}

/** 按当前局面列出最多三条：先是本轮事件，再是最接近的目标和里程碑。 */
export function hints(v: PlayerView): string[] {
  if (v.phase === 'opening' || v.phase === 'over') return [];
  const goals = goalHints(v);
  const stones = milestoneHints(v);
  return [...eventHint(v), ...goals.slice(0, 1), ...stones.slice(0, 1), ...goals.slice(1), ...stones.slice(1)].slice(0, LIMIT);
}

function eventHint(v: PlayerView): string[] {
  const rs = v.ruleset;
  const e = myEffect(v);
  if (!e || v.next === 'round') return [];
  if (e.type === 'storm') return [`本轮有暴风雨：要付${e.costs}份代价，你有${v.hand.length}张手牌、${v.players[v.me]!.eventPoints}分事件积分`];
  if (e.type !== 'most' && e.type !== 'most_attribute_types') return [];
  const count = (i: number): number => {
    const { planted } = v.players[i]!;
    return e.type === 'most' ? countAttribute(rs, planted, e.attribute) : countAttributeTypes(rs, planted);
  };
  // 生物走廊：实际至少有1个才加
  const plus = (i: number): number => (count(i) > 0 ? activePerk(rs, v.players[i]!, 'event_count')?.plus ?? 0 : 0);
  const [what, unit] = e.type === 'most' ? [ATTR[e.attribute].zh, '个'] : ['属性种类', '种'];
  const mine = count(v.me) + plus(v.me);
  const others = v.players.map((_, i) => i).filter((i) => i !== v.me);
  const top = Math.max(...others.map((i) => count(i) + plus(i)));
  const boosted = plus(v.me) > 0 || others.some((i) => plus(i) > 0 && count(i) + plus(i) === top);
  return [`本轮比${what}：你有${mine}${unit}，对手中最多的是${top}${unit}${boosted ? '（含能力加成）' : ''}`];
}

function goalHints(v: PlayerView): string[] {
  const rs = v.ruleset;
  const me = v.players[v.me]!;
  return rs.parks[me.park]!.goals.flatMap((a) => {
    const n = countAttribute(rs, me.planted, a);
    const now = goalPoints(rs, n);
    for (let k = 1; n + k <= goalTop(rs); k++) {
      const then = goalPoints(rs, n + k);
      if (then > now) return [{ k, text: `${ATTR[a].zh}再加${k}个，目标分从${now}分升到${then}分` }];
    }
    return [];
  }).sort((x, y) => x.k - y.k).map((x) => x.text);
}

function milestoneHints(v: PlayerView): string[] {
  const rs = v.ruleset;
  const c = rs.config;
  const me = v.players[v.me]!;
  if (!c.milestone_enabled) return [];
  return ATTRIBUTES.flatMap((a) => {
    const left = slotsLeft(rs, v.players, a);
    if (me.milestones[a] || left < 1) return [];
    const n = countAttribute(rs, me.planted, a);
    const slots = `还剩${left}个名额`;
    if (n >= c.milestone_points_threshold) return [{ rank: 0, text: `${ATTR[a].zh}已够拿里程碑${c.milestone_points}分，${slots}` }];
    const more = `再加${c.milestone_points_threshold - n}个可拿${c.milestone_points}分`;
    if (n >= c.milestone_ability_threshold) return [{ rank: 1, text: `${ATTR[a].zh}已够拿里程碑能力，${more}，${slots}` }];
    if (n > 0 && n === c.milestone_ability_threshold - 1) return [{ rank: 2, text: `${ATTR[a].zh}再加1个可拿里程碑能力，${slots}` }];
    return [];
  }).sort((x, y) => x.rank - y.rank).map((x) => x.text);
}

/** 种下某张牌带来的变化，如“植物＋1分，观赏2→3（目标＋1分）”。 */
export function plantPreview(v: PlayerView, id: CardId): string {
  const rs = v.ruleset;
  const me = v.players[v.me]!;
  const { goals } = rs.parks[me.park]!;
  const part = (a: Attribute): string => {
    const n = countAttribute(rs, me.planted, a);
    const gain = goals.includes(a) ? goalPoints(rs, n + 1) - goalPoints(rs, n) : 0;
    return `${ATTR[a].zh}${n}→${n + 1}${gain > 0 ? `（目标＋${gain}分）` : ''}`;
  };
  return [`植物＋${rs.config.points_per_plant}分`, ...rs.cards[id]!.attributes.map(part)].join('，');
}
