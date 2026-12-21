import {
  applyAction, createRuleset, currentActor, gameResult, legalActions, newGame, seedToState, viewFor,
  type GameEvent, type Ruleset, type RulesetOverrides, type SkillId, type Version,
} from '../src/engine/index.ts';
import { chooseAction, type Style } from '../src/ai/index.ts';

export interface SimOptions {
  ruleset: Ruleset;
  players: number;
  games: number;
  seed: string;
  style: Style;
}

export interface ParkStats {
  games: number;
  /** 共享胜利按人数平分。 */
  wins: number;
  score: number;
  goalsAny: number;
  goalsMax: number;
  abilityUsed: number;
}

export interface SimReport {
  games: number;
  players: number;
  parks: Record<string, ParkStats>;
  shared: number;
  seatWins: number[];
  skills: Record<SkillId, number>;
  tradesProposed: number;
  tradesDone: number;
  blocked: { trapianto: number; event: number };
  planted: number;
  hand: number;
}

/** 第10节参考表所用的简化规则：没有技能、交易和手牌计分，暴风雨弃1张。 */
export function baselineOverrides(version: Version): RulesetOverrides {
  const rs = createRuleset(version);
  return {
    rules: {
      trade: { maxTradesPerRound: 0 },
      scoring: { handCardsPerPoint: null },
      skills: Object.fromEntries(Object.keys(rs.rules.skills).map((k) => [k, { enabled: false }])),
      abilities: Object.fromEntries(Object.keys(rs.parks).map((k) => [k, null])),
    },
    eventEffects: { temporale: { type: 'discard', cards: 1 } },
  };
}

export function playGame(o: Omit<SimOptions, 'games'>, onEvents?: (e: GameEvent[]) => void) {
  const start = newGame({ playerCount: o.players, seed: o.seed, ruleset: o.ruleset });
  let s = start.state;
  const rng = { rng: seedToState(`ai:${o.seed}`) };
  for (let actor = currentActor(s); actor !== null; actor = currentActor(s)) {
    const r = applyAction(s, chooseAction(viewFor(s, actor), legalActions(s), o.style, rng));
    s = r.state;
    onEvents?.(r.events);
  }
  return s;
}

export function simulate(o: SimOptions): SimReport {
  const r: SimReport = {
    games: o.games, players: o.players, shared: 0, seatWins: Array(o.players).fill(0),
    parks: Object.fromEntries(Object.keys(o.ruleset.parks).map((p) => [p, { games: 0, wins: 0, score: 0, goalsAny: 0, goalsMax: 0, abilityUsed: 0 }])),
    skills: { protezione: 0, propagazione: 0, trapianto: 0, rigenerazione: 0, scambio: 0 },
    tradesProposed: 0, tradesDone: 0, blocked: { trapianto: 0, event: 0 }, planted: 0, hand: 0,
  };
  const maxGoal = Math.max(...o.ruleset.rules.scoring.goalTiers.map((t) => t.points));
  for (let g = 0; g < o.games; g++) {
    const s = playGame({ ...o, seed: `${o.seed}:${g}` }, (events) => {
      for (const e of events) {
        if (e.type === 'skill_used') r.skills[e.skill]++;
        else if (e.type === 'trade_proposed') r.tradesProposed++;
        else if (e.type === 'trade_done') r.tradesDone++;
        else if (e.type === 'blocked') r.blocked[e.what]++;
      }
    });
    const { scores, winners } = gameResult(s);
    if (winners.length > 1) r.shared++;
    // 五轮后起始玩家已移动 rounds 位，还原首轮座次
    const n = o.players;
    const first = (((s.startPlayer - s.round) % n) + n) % n;
    s.players.forEach((p, i) => {
      const k = r.parks[p.park]!;
      const win = winners.includes(i) ? 1 / winners.length : 0;
      k.games++;
      k.wins += win;
      k.score += scores[i]!.total;
      for (const goal of scores[i]!.goals) {
        if (goal.points > 0) k.goalsAny++;
        if (goal.points === maxGoal) k.goalsMax++;
      }
      if (p.abilityUsed) k.abilityUsed++;
      r.seatWins[(i - first + n) % n]! += win;
      r.planted += p.planted.length;
      r.hand += p.hand.length;
    });
  }
  return r;
}

/** 合并并行分片的结果：所有数字相加（人数除外）。 */
export function mergeReports(parts: SimReport[]): SimReport {
  const add = (a: unknown, b: unknown): unknown => {
    if (typeof a === 'number') return a + (b as number);
    if (Array.isArray(a)) return a.map((x, i) => add(x, (b as unknown[])[i]));
    return Object.fromEntries(Object.entries(a as object).map(([k, v]) => [k, add(v, (b as Record<string, unknown>)[k])]));
  };
  const out = parts.reduce((a, b) => add(a, b) as SimReport);
  return { ...out, players: parts[0]!.players };
}
