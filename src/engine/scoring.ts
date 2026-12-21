import type { Attribute, CardId, GameState, ParkId, PlayerId, Ruleset } from './types.ts';

/** 计分只需要公开信息（手牌张数也是公开的）。 */
export interface Scorable {
  park: ParkId;
  planted: readonly CardId[];
  eventPoints: number;
  milestonePoints: number;
}

export interface Score {
  planted: number;
  goals: { attribute: Attribute; count: number; points: number }[];
  milestones: number;
  events: number;
  hand: number;
  total: number;
}

export function countAttribute(rs: Ruleset, planted: readonly CardId[], attribute: Attribute): number {
  let n = 0;
  for (const c of planted) if (rs.cards[c]!.attributes.includes(attribute)) n++;
  return n;
}

export function countAttributeTypes(rs: Ruleset, planted: readonly CardId[]): number {
  return new Set(planted.flatMap((c) => rs.cards[c]!.attributes)).size;
}

export function countSpecies(rs: Ruleset, planted: readonly CardId[]): number {
  return new Set(planted.map((c) => rs.cards[c]!.id)).size;
}

/** 各档目标分，按数量从高到低。电脑玩家查得很多，按配置缓存。 */
const TIERS = new WeakMap<object, [number, number][]>();

/** 取达到的最高一档。 */
export function goalPoints(rs: Ruleset, count: number): number {
  const table = rs.config.goal_points;
  let tiers = TIERS.get(table);
  if (!tiers) TIERS.set(table, (tiers = Object.entries(table).map(([k, v]): [number, number] => [Number(k), v]).sort((a, b) => b[0] - a[0])));
  for (const [need, points] of tiers) if (count >= need) return points;
  return 0;
}

export function scoreOf(rs: Ruleset, p: Scorable, handCount: number): Score {
  const { points_per_plant: per, hand_cards_per_point: cards } = rs.config;
  const planted = p.planted.length * per;
  const goals = rs.parks[p.park]!.goals.map((attribute) => {
    const count = countAttribute(rs, p.planted, attribute);
    return { attribute, count, points: goalPoints(rs, count) };
  });
  const hand = cards > 0 ? Math.floor(handCount / cards) : 0;
  const total = planted + goals.reduce((a, g) => a + g.points, 0) + p.milestonePoints + p.eventPoints + hand;
  return { planted, goals, milestones: p.milestonePoints, events: p.eventPoints, hand, total };
}

/** 达到最高一档目标所需的数量。 */
export function goalTop(rs: Ruleset): number {
  return Math.max(...Object.keys(rs.config.goal_points).map(Number));
}

export interface GameResult {
  scores: Score[];
  /** 多于一人即共享胜利。 */
  winners: PlayerId[];
}

/** 按当前局面计分；终局时即为最终结果。平分先比植物种类，再平则共享胜利。 */
export function gameResult(state: GameState): GameResult {
  const rs = state.ruleset;
  const scores = state.players.map((p) => scoreOf(rs, p, p.hand.length));
  const top = Math.max(...scores.map((s) => s.total));
  const tied = scores.flatMap((s, i) => (s.total === top ? [i] : []));
  const species = tied.map((i) => countSpecies(rs, state.players[i]!.planted));
  const most = Math.max(...species);
  return { scores, winners: tied.filter((_, k) => species[k] === most) };
}
