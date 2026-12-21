import {
  applyAction, ATTRIBUTES, gameResult, legalActions, newGame, nextFloat, nextInt, seedToState, shuffled, SYSTEM, viewFor, waitingFor,
  type Attribute, type GameEvent, type GameState, type MilestoneChoice, type ParkId, type Ruleset, type RulesetOverrides, type SkillId,
} from '../src/engine/index.ts';
import { chooseAction, takeTurns, type Style } from '../src/ai/index.ts';

export interface SimOptions {
  ruleset: Ruleset;
  players: number;
  games: number;
  seed: string;
  style: Style;
  /**
   * 测量能力的价值：里程碑阶段随机占一个并拿能力，其中一半的能力不起作用、也不给分。
   * 两组占名额的情况相同，得分之差就是能力本身的价值。
   */
  measureAbilities?: boolean;
  /** 让这座公园每局都在场，座位轮换（用于专属技能的开关对比）。 */
  park?: ParkId;
}

export interface ChoiceStats { n: number; wins: number; score: number }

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
  calls: number;
  tradesDone: number;
  /** 够格却因名额用完而始终没占到（每人每种属性至多计一次）。 */
  missed: number;
  blocked: { trapianto: number; event: number };
  planted: number;
  hand: number;
  /** 属性 → 选择 → 各轮（下标为轮次）。measureAbilities 时，points 一栏是不起作用的对照组。 */
  milestones: Record<Attribute, Record<MilestoneChoice, ChoiceStats[]>>;
  perks: Record<Attribute, number>;
}

/** 第11节参考表所用的简化规则：没有里程碑、开局种植、技能、交易和手牌计分，暴风雨弃1张。 */
export function baselineOverrides(rs: Ruleset): RulesetOverrides {
  return {
    config: { milestone_enabled: false, starting_planted: 0, trades_per_round: 0, hand_cards_per_point: 0 },
    abilities: {
      skills: Object.fromEntries(Object.keys(rs.abilities.skills).map((k) => [k, { enabled: false }])),
      parks: Object.fromEntries(Object.keys(rs.parks).map((k) => [k, null])),
    },
    eventEffects: { temporale: { type: 'storm', discard: 1, or_lose_planted: 99 } },
  };
}

export function playGame(o: Omit<SimOptions, 'games'>, onEvents?: (e: GameEvent[]) => void, parks?: ParkId[]): GameState {
  let s = newGame({ playerCount: o.players, seed: o.seed, ruleset: o.ruleset, ...(parks && { parks }) }).state;
  const rng = { rng: seedToState(`ai:${o.seed}`) };
  for (let step = 0; ; step++) {
    const waiting = waitingFor(s);
    if (waiting.length === 0) return s;
    const actor = takeTurns(waiting, step);
    const legal = legalActions(s, actor);
    const measured = o.measureAbilities ? legal.filter((a) => a.type === 'milestone' && a.choice === 'ability') : [];
    if (measured.length > 0) {
      const a = measured[nextInt(rng, measured.length)]!;
      const r = applyAction(s, actor, a);
      s = r.state;
      const dud = nextFloat(rng) < 0.5;
      if (dud && a.type === 'milestone') s.players[actor]!.milestones[a.attribute] = 'points'; // 只占名额，不加分
      onEvents?.(r.events.map((e) => (e.type === 'milestone' && dud ? { ...e, choice: 'points' } : e)));
      continue;
    }
    const r = applyAction(s, actor, actor === SYSTEM ? { type: 'advance' } : chooseAction(viewFor(s, actor), legal, o.style, rng));
    s = r.state;
    onEvents?.(r.events);
  }
}

/** 指定公园坐在 seat，其余随机。 */
function seatPark(rs: Ruleset, park: ParkId, seat: number, players: number, seed: string): ParkId[] {
  const rest = shuffled({ rng: seedToState(`parks:${seed}`) }, Object.keys(rs.parks).filter((p) => p !== park)).slice(0, players - 1);
  return rest.toSpliced(seat, 0, park);
}

function byAttribute<T>(f: () => T): Record<Attribute, T> {
  return Object.fromEntries(ATTRIBUTES.map((a) => [a, f()])) as Record<Attribute, T>;
}

export function simulate(o: SimOptions): SimReport {
  const rounds = (): ChoiceStats[] => Array.from({ length: o.ruleset.config.rounds + 1 }, () => ({ n: 0, wins: 0, score: 0 }));
  const r: SimReport = {
    games: o.games, players: o.players, shared: 0, seatWins: Array(o.players).fill(0),
    parks: Object.fromEntries(Object.keys(o.ruleset.parks).map((p) => [p, { games: 0, wins: 0, score: 0, goalsAny: 0, goalsMax: 0, abilityUsed: 0 }])),
    skills: { protezione: 0, propagazione: 0, trapianto: 0, rigenerazione: 0, scambio: 0 },
    calls: 0, tradesDone: 0, missed: 0, blocked: { trapianto: 0, event: 0 }, planted: 0, hand: 0,
    milestones: byAttribute(() => ({ points: rounds(), ability: rounds() })),
    perks: byAttribute(() => 0),
  };
  const maxGoal = Math.max(...Object.values(o.ruleset.config.goal_points));
  for (let g = 0; g < o.games; g++) {
    let round = 0;
    const picked: { player: number; stats: ChoiceStats }[] = [];
    const missed = new Map<string, { player: number; attribute: Attribute }>();
    const seed = `${o.seed}:${g}`;
    const s = playGame({ ...o, seed }, (events) => {
      for (const e of events) {
        if (e.type === 'skill_used') r.skills[e.skill]++;
        else if (e.type === 'event_revealed') round = e.round;
        else if (e.type === 'milestone') picked.push({ player: e.player, stats: r.milestones[e.attribute][e.choice][round]! });
        else if (e.type === 'milestone_missed') missed.set(`${e.player}:${e.attribute}`, e);
        else if (e.type === 'perk') r.perks[e.attribute]++;
        else if (e.type === 'called') r.calls++;
        else if (e.type === 'trade_done') r.tradesDone++;
        else if (e.type === 'blocked') r.blocked[e.what]++;
      }
    }, o.park ? seatPark(o.ruleset, o.park, g % o.players, o.players, seed) : undefined);
    for (const m of missed.values()) if (!s.players[m.player]!.milestones[m.attribute]) r.missed++;
    const { scores, winners } = gameResult(s);
    if (winners.length > 1) r.shared++;
    for (const { player, stats } of picked) {
      stats.n++;
      stats.score += scores[player]!.total;
      if (winners.includes(player)) stats.wins += 1 / winners.length;
    }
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
