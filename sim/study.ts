// 平衡性测试的逐项统计（docs/spec-v0.5.md 第三部分）。只观察对局，不影响走法。
import {
  ATTRIBUTES, countAttribute, gameResult, goalTop, legalActions, scoreOf, type Action, type Attribute, type GameEvent, type GameState, type SkillId,
} from '../src/engine/index.ts';
import { playGame, seatPark, type SimOptions } from './simulate.ts';

export const SKILL_IDS: SkillId[] = ['protezione', 'propagazione', 'trapianto', 'rigenerazione', 'scambio'];
export interface StudyOptions extends Omit<SimOptions, 'measureAbilities'> { /** 记下每局各座位的胜负和用过的技能、能力，供开关对比。 */ outcomes?: boolean }

interface Rate { n: number; wins: number }
const rate = (): Rate => ({ n: 0, wins: 0 });
const table = <T>(keys: readonly string[], f: () => T): Record<string, T> => Object.fromEntries(keys.map((k) => [k, f()]));

export function study(o: StudyOptions) {
  const { ruleset: rs } = o;
  const R = rs.config.rounds;
  const parks = Object.keys(rs.parks);
  const events = Object.keys(rs.events);
  const perRound = <T>(f: () => T): T[] => Array.from({ length: R + 1 }, f);
  const r = {
    games: 0, shared: 0, gap: 0, seatWins: Array<number>(o.players).fill(0), styleWins: table([...new Set(o.styles ?? [o.style])], rate),
    parks: table(parks, () => ({ n: 0, wins: 0, score: 0, abilityUsed: 0 })),
    score: { total: 0, planted: 0, goals: 0, milestones: 0, events: 0, hand: 0 },
    noDraw: { games: 0, round: perRound(() => 0), other: 0 },
    /** 各轮结束时两项目标都满的玩家数。 */
    goalsFull: perRound(() => 0),
    /** 第3轮结束时的领先者；并列时按人数平分。 */
    lead3: { wins: 0, sole: rate() },
    /** 各植物的去向，按张次计。 */
    plants: table(Object.keys(rs.plants), () => ({ planted: 0, skill: 0, discarded: 0, left: 0 })),
    skills: table(SKILL_IDS, () => ({ used: 0, failed: 0, users: rate() })),
    trapianto: { declared: 0, byProtezione: 0, byCave: 0 },
    shield: { played: 0, planted: 0, left: 0 },
    /** offered：至少有一次可以拿这项能力的玩家数；asked/chose：每次表态。 */
    milestones: table(ATTRIBUTES, () => ({ ability: perRound(rate), points: perRound(rate), offered: 0, asked: 0, chose: 0 })),
    events: table(events, () => ({ games: 0, parks: table(parks, rate) })),
    /** 暴风雨的付法：按轮次，弃0/1/2张和免除；再按付之前的手牌数、积分数（2即2以上）。 */
    storm: { round: perRound(() => [0, 0, 0, 0]), lost: perRound(() => 0), by: Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => [0, 0, 0, 0])) },
    calls: perRound(() => 0), deals: perRound(() => 0),
    /** 每局每座位：胜场份额×60，和用过的技能（低5位）、能力（之后6位）。 */
    log: { win: [] as number[], used: [] as number[] },
  };
  type Milestone = Extract<Action, { type: 'milestone' }>;
  for (let g = 0; g < o.games; g++) {
    const seed = `${o.seed}:${g}`;
    const n = o.players;
    let prev: GameState | null = null;
    let round = 0;
    let dry = false;
    const used = Array.from({ length: n }, () => 0);
    const offered = Array.from({ length: n }, () => new Set<Attribute>());
    const claims: { player: number; stat: Rate }[] = [];
    let leaders: number[] = [];
    const endOfRound = (s: GameState, k: number): void => {
      s.players.forEach((p) => {
        if (rs.parks[p.park]!.goals.every((a) => countAttribute(rs, p.planted, a) >= goalTop(rs))) r.goalsFull[k]!++;
      });
      if (k !== 3) return;
      const totals = s.players.map((p) => scoreOf(rs, p, p.hand.length).total);
      leaders = totals.flatMap((t, i) => (t === Math.max(...totals) ? [i] : []));
    };
    const plant = (c: string): (typeof r.plants)[string] => r.plants[rs.cards[c]!.id]!;
    const watch = (es: GameEvent[], s: GameState): void => {
      const dealing = es.some((e) => e.type === 'event_revealed');
      // 里程碑：谁此刻可以拿哪项能力
      const m = es.find((e) => e.type === 'milestone' || e.type === 'milestone_passed');
      if (m && prev && (m.type === 'milestone' || m.type === 'milestone_passed')) {
        for (const a of legalActions(prev, m.player).filter((x): x is Milestone => x.type === 'milestone' && x.choice === 'ability')) {
          offered[m.player]!.add(a.attribute);
          r.milestones[a.attribute]!.asked++;
          if (m.type === 'milestone' && m.attribute === a.attribute && m.choice === 'ability') r.milestones[a.attribute]!.chose++;
        }
      }
      for (const e of es) switch (e.type) {
        case 'event_revealed':
          if (e.round > 1 && prev) endOfRound(prev, e.round - 1);
          round = e.round;
          break;
        case 'draw_failed': dry = true; if (dealing) r.noDraw.round[round]!++; else r.noDraw.other++; break;
        case 'called': r.calls[round]!++; break;
        case 'trade_done': r.deals[round]!++; break;
        case 'opened': for (const c of e.cards) plant(c).planted++; break;
        case 'planted': plant(e.card).planted++; if (rs.cards[e.card]!.skill === 'protezione') r.shield.planted++; break;
        case 'skill_used': {
          plant(e.card).skill++;
          r.skills[e.skill]!.used++;
          used[e.player]! |= 1 << SKILL_IDS.indexOf(e.skill);
          if (e.skill === 'protezione') r.shield.played++;
          break;
        }
        case 'skill_failed': plant(e.card).discarded++; r.skills[e.skill]!.failed++; break;
        case 'discarded': for (const c of e.cards) plant(c).discarded++; break;
        case 'trapianto_declared': r.trapianto.declared++; break;
        case 'blocked':
          if (e.what === 'trapianto') r.trapianto[e.by === 'protezione' ? 'byProtezione' : 'byCave']++;
          else r.storm.round[round]![3]!++;
          break;
        case 'milestone': {
          claims.push({ player: e.player, stat: r.milestones[e.attribute]![e.choice][round]! });
          if (e.choice === 'ability') used[e.player]! |= 1 << (5 + ATTRIBUTES.indexOf(e.attribute));
          break;
        }
        case 'storm_paid': {
          for (const c of e.cards) plant(c).discarded++;
          const k = e.cards.length;
          r.storm.round[round]![k]!++;
          r.storm.lost[round]! += e.lost;
          const before = s.players[e.player]!;
          const cap = (x: number): number => Math.min(2, x);
          r.storm.by[cap(before.hand.length + k)]![cap(before.eventPoints + e.lost)]![k]!++;
          break;
        }
      }
      prev = s;
    };
    const s = playGame({ ...o, seed }, watch, o.park ? seatPark(rs, o.park, g % n, n, seed) : undefined);
    endOfRound(s, R);
    const { scores, winners } = gameResult(s);
    const share = s.players.map((_, i) => (winners.includes(i) ? 1 / winners.length : 0));
    r.games++;
    if (dry) r.noDraw.games++;
    if (winners.length > 1) r.shared++;
    const sorted = scores.map((x) => x.total).sort((a, b) => b - a);
    r.gap += sorted[0]! - sorted[1]!;
    for (const i of leaders) r.lead3.wins += share[i]! / leaders.length;
    if (leaders.length === 1) { r.lead3.sole.n++; r.lead3.sole.wins += share[leaders[0]!]!; }
    const add = (x: Rate, w: number): void => { x.n++; x.wins += w; };
    for (const { player, stat } of claims) add(stat, share[player]!);
    const first = (((s.startPlayer - s.round) % n) + n) % n;
    s.players.forEach((p, i) => {
      const x = scores[i]!;
      const w = share[i]!;
      const k = r.parks[p.park]!;
      add(k, w);
      k.score += x.total;
      if (p.abilityUsed) k.abilityUsed++;
      add(r.styleWins[o.styles?.[i] ?? o.style]!, w);
      r.seatWins[(i - first + n) % n]! += w;
      r.score.total += x.total; r.score.planted += x.planted; r.score.milestones += x.milestones; r.score.events += x.events; r.score.hand += x.hand;
      r.score.goals += x.goals.reduce((a, b) => a + b.points, 0);
      for (const c of p.hand) { plant(c).left++; if (rs.cards[c]!.skill === 'protezione') r.shield.left++; }
      SKILL_IDS.forEach((id, b) => { if (used[i]! & (1 << b)) add(r.skills[id]!.users, w); });
      for (const a of offered[i]!) r.milestones[a]!.offered++;
      for (const e of s.pastEvents) add(r.events[e]!.parks[p.park]!, w);
      if (o.outcomes) { r.log.win.push(Math.round(w * 60)); r.log.used.push(used[i]!); }
    });
    for (const e of s.pastEvents) r.events[e]!.games++;
  }
  return r;
}
export type Study = ReturnType<typeof study>;

/** 合并并行分片：数字相加，log 按顺序相接。 */
export function mergeStudies(parts: Study[]): Study {
  const add = (a: unknown, b: unknown): unknown => {
    if (typeof a === 'number') return a + (b as number);
    if (Array.isArray(a)) return a.map((x, i) => add(x, (b as unknown[])[i]));
    return Object.fromEntries(Object.entries(a as object).map(([k, v]) => [k, add(v, (b as Record<string, unknown>)[k])]));
  };
  const bare = parts.map((p) => ({ ...p, log: { win: [], used: [] } }));
  const out = bare.reduce((a, b) => add(a, b) as typeof a) as Study;
  out.log = { win: parts.flatMap((p) => p.log.win), used: parts.flatMap((p) => p.log.used) };
  return out;
}
