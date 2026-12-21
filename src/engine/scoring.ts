import type { Attribute, CardId, GameState, ParkId, PlayerId, Ruleset } from './types.ts';

/** 计分只需要公开信息（手牌张数也是公开的）。 */
export interface Scorable {
  park: ParkId;
  planted: readonly CardId[];
  eventPoints: number;
}

export interface Score {
  planted: number;
  goals: { attribute: Attribute; count: number; points: number }[];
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

export function goalPoints(rs: Ruleset, count: number): number {
  let best: { min: number; points: number } | null = null;
  for (const t of rs.rules.scoring.goalTiers) if (count >= t.min && (!best || t.min > best.min)) best = t;
  return best?.points ?? 0;
}

export function scoreOf(rs: Ruleset, p: Scorable, handCount: number): Score {
  const s = rs.rules.scoring;
  const planted = p.planted.length * s.perPlanted;
  const goals = rs.parks[p.park]!.goals.map((attribute) => {
    const count = countAttribute(rs, p.planted, attribute);
    return { attribute, count, points: goalPoints(rs, count) };
  });
  const hand = s.handCardsPerPoint ? Math.floor(handCount / s.handCardsPerPoint) : 0;
  const total = planted + goals.reduce((a, g) => a + g.points, 0) + p.eventPoints + hand;
  return { planted, goals, events: p.eventPoints, hand, total };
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
