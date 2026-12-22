// 平衡性测试（docs/spec-v0.5.md 第三部分）。结果为 Markdown，粘进 docs/balance-log.md。
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import {
  applyAction, ATTRIBUTES, createRuleset, gameResult, legalActions, newGame, nextInt, seedToState, SYSTEM, viewFor, waitingFor,
  type Action, type GameState, type Ruleset, type RulesetOverrides, type SkillId,
} from '../src/engine/index.ts';
import type { Style } from '../src/ai/index.ts';
import { ATTR, eventText, skillText } from '../src/ui/text.ts';
import { setTuning, type MilestonePlan, type Tuning } from '../src/ai/evaluate.ts';
import { mergeReports, playGame, simulate, type SimReport } from './simulate.ts';
import { mergeStudies, SKILL_IDS, study, type Study, type StudyOptions } from './study.ts';

type Job = ({ kind: 'study' } & Omit<StudyOptions, 'ruleset'> & { overrides: RulesetOverrides; tuning?: Tuning })
  | { kind: 'measure'; players: number; games: number; seed: string; overrides: RulesetOverrides }
  | { kind: 'random'; players: number; games: number; seed: string };

const HELP = `用法：node sim/balance.ts <步骤> [选项]
  random    第一步：随机合法动作，检查报错和牌数守恒
  logs      第一步：输出 --games 局均衡型对局的完整日志（人数依次取 --players）
  styles    第二步：四种电脑玩家对比（4人局）
  overall   第三、四步：整体平衡与逐项统计
  abc       移栽 A、B、C 三版对比（docs/spec-v0.6.md）
  tune      里程碑四种规则下，各能力分别值多少分；用 --json 存成文件
  milestones 里程碑 M1–M4 对比，--tunings 给出上一步的文件，--only 如 M1,M3；--json 文件已有的部分直接沿用，可中断后续跑
  toggles   第四步：开关对比，同一种子每次只关一项
选项：--players 3,4,5,6  --games N  --seed 1  --workers N  --override '<JSON>'  --only 关键字（toggles 只跑部分项目）  --json 文件（另存原始统计）`;

/** 每一步都核对：每张牌各在一处、没有遗漏。 */
function assertCards(rs: Ruleset, s: GameState): void {
  const all = [...s.deck, ...s.discard, ...s.nursery, ...s.players.flatMap((p) => [...p.hand, ...p.planted, ...p.placed.map((x) => x.card)])];
  if (all.length !== Object.keys(rs.cards).length || new Set(all).size !== all.length) throw new Error(`牌数不守恒：${all.length}`);
}

function randomGames(players: number, games: number, seed: string): { games: number; steps: number } {
  const ruleset = createRuleset();
  let steps = 0;
  for (let g = 0; g < games; g++) {
    let s = newGame({ playerCount: players, seed: `${seed}:${g}`, ruleset }).state;
    const rng = { rng: seedToState(`random:${seed}:${g}`) };
    for (let i = 0; ; i++) {
      assertCards(ruleset, s);
      const waiting = waitingFor(s);
      if (waiting.length === 0) break;
      if (i > 5000) throw new Error('对局没有结束');
      const actor = waiting[nextInt(rng, waiting.length)]!;
      const legal: Action[] = actor === SYSTEM ? [{ type: 'advance' }] : legalActions(s, actor);
      if (legal.length === 0) throw new Error('被等待的玩家没有合法动作');
      const types = [...new Set(legal.map((a) => a.type))];
      const same = legal.filter((a) => a.type === types[nextInt(rng, types.length)]);
      const pool = same.length ? same : legal;
      s = applyAction(s, actor, pool[nextInt(rng, pool.length)]!).state;
      steps++;
    }
    if (s.round !== 6) throw new Error('轮数不对');
    gameResult(s);
  }
  return { games, steps };
}

async function runAll<T>(jobs: Job[], workers: number): Promise<T[]> {
  const out: T[] = [];
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < jobs.length) {
      const i = next++;
      out[i] = await new Promise<T>((ok, fail) => {
        new Worker(new URL(import.meta.url), { workerData: jobs[i] }).once('message', ok).once('error', fail);
      });
    }
  };
  await Promise.all(Array.from({ length: workers }, lane));
  return out;
}

async function main(): Promise<void> {
  const { values: v, positionals: [step = ''] } = parseArgs({
    allowPositionals: true,
    options: {
      players: { type: 'string', default: '3,4,5,6' }, games: { type: 'string', default: '1000' }, seed: { type: 'string', default: '1' }, workers: { type: 'string', default: String(availableParallelism()) },
      tunings: { type: 'string', default: '' }, override: { type: 'string', default: '{}' }, only: { type: 'string', default: '' }, json: { type: 'string', default: '' },
    },
  });
  const games = Number(v.games);
  const players = v.players.split(',').map(Number);
  const overrides = JSON.parse(v.override) as RulesetOverrides;
  const rs = createRuleset(overrides);
  const split = (job: Omit<Extract<Job, { kind: 'study' }>, 'kind' | 'games' | 'seed' | 'style'> & { style?: Style; half?: boolean }): Job[] => {
    const { half, ...rest } = job;
    const all = half ? Math.ceil(games / 2) : games;
    const shards = Math.min(16, all); // 固定分片数，结果与并行数无关
    return Array.from({ length: shards }, (_, i) => ({ kind: 'study', style: 'full', ...rest, seed: `${v.seed}:${i}`, games: Math.floor(all / shards) + (i < all % shards ? 1 : 0) }));
  };
  const run = async (job: Parameters<typeof split>[0]): Promise<Study> => mergeStudies(await runAll<Study>(split(job), Number(v.workers)));
  const raw: Record<string, unknown> = {};

  switch (step) {
    case 'random':
      for (const n of players) {
        const parts = await runAll<{ games: number; steps: number }>(Array.from({ length: 16 }, (_, i) => ({ kind: 'random', players: n, seed: `${v.seed}:${n}:${i}`, games: Math.floor(games / 16) + (i < games % 16 ? 1 : 0) })), Number(v.workers));
        console.log(`- ${n}人：${parts.reduce((a, p) => a + p.games, 0)}局，共${parts.reduce((a, p) => a + p.steps, 0)}步，无报错，每一步牌数都守恒`);
      }
      break;
    case 'logs':
      for (let i = 0; i < games; i++) console.log(gameLog(rs, players[i % players.length]!, `${v.seed}:log${i}`));
      break;
    case 'styles':
      await styles(run, raw, games, v.seed);
      break;
    case 'overall':
      for (const n of players) {
        const s = await run({ overrides, players: n });
        raw[n] = s;
        console.log(overall(rs, s, n, `${n}人局  ${games}局  种子${v.seed}`));
      }
      break;
    case 'abc':
      for (const n of players) await compare(rs, run, raw, n, games, v.seed);
      break;
    case 'tune':
      for (const m of picked(v.only)) raw[m] = await tune(m, players, games, v.seed, Number(v.workers));
      break;
    case 'milestones': {
      const tunings = v.tunings ? JSON.parse(readFileSync(v.tunings, 'utf8')) as Record<string, Tuning> : {};
      if (v.json && existsSync(v.json)) Object.assign(raw, JSON.parse(readFileSync(v.json, 'utf8')));
      for (const n of players) await milestones(rs, run, raw, n, picked(v.only), tunings, games, v.seed, v.json);
      break;
    }
    case 'toggles':
      for (const n of players) await toggles(rs, run, raw, n, overrides, v.only, games, v.seed);
      break;
    default: console.log(HELP);
  }
  if (v.json) writeFileSync(v.json, JSON.stringify(raw));
}

const pct = (x: number): string => (Number.isFinite(x) ? `${(100 * x).toFixed(1)}%` : '—');
const signed = (x: number): string => (Number.isFinite(x) ? `${x > 0 ? '+' : ''}${x.toFixed(1)}` : '—');
const row = (...xs: (string | number)[]): string => `| ${xs.join(' | ')} |`;
const head = (...xs: string[]): string => `${row(...xs)}\n|${xs.map(() => '---|').join('')}`;
const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
const SKILL: Record<SkillId, string> = { protezione: '庇护', propagazione: '育苗', trapianto: '移栽', rigenerazione: '再生', scambio: '资源调配' };

// ---------- 第二步 ----------

async function styles(run: (job: { overrides: RulesetOverrides; players: number; style?: Style; styles?: Style[] }) => Promise<Study>, raw: Record<string, unknown>, games: number, seed: string): Promise<void> {
  console.log(`### 电脑玩家对比  4人局  每组${games}局  种子${seed}\n\n理论平均胜率为25%。座位和公园都随机。\n`);
  console.log(head('对局', '均衡型胜率', '对手每人胜率'));
  const NAME: Partial<Record<Style, string>> = { full: '均衡', random: '随机', goal: '目标', develop: '发展' };
  for (const [a, b] of [['full', 'random'], ['full', 'goal'], ['full', 'develop'], ['goal', 'random'], ['develop', 'random']] as const) {
    const s = await run({ overrides: {}, players: 4, styles: [a, b, b, b] });
    raw[`${a}-${b}`] = s;
    const f = (x: Style): string => pct(s.styleWins[x]!.wins / s.styleWins[x]!.n);
    console.log(row(`1名${NAME[a]} 对 3名${NAME[b]}`, a === 'full' ? f(a) : `（${NAME[a]}）${f(a)}`, f(b)));
  }
  const mix = await run({ overrides: {}, players: 4, styles: ['full', 'goal', 'develop', 'random'] });
  raw['mix'] = mix;
  console.log(`\n四种同桌：${(['full', 'goal', 'develop', 'random'] as const).map((x) => `${NAME[x]} ${pct(mix.styleWins[x]!.wins / mix.styleWins[x]!.n)}`).join('，')}\n`);
  const full = await run({ overrides: {}, players: 4 });
  raw['full'] = full;
  const ways = full.storm.round.reduce((a, b) => a.map((x, i) => x + b[i]!));
  console.log(`全均衡型对局中各选项的使用次数（每局）：`);
  console.log(`- 植物技能：${SKILL_IDS.map((k) => `${SKILL[k]} ${(full.skills[k]!.used / games).toFixed(2)}`).join('，')}`);
  console.log(`- 拿能力：${ATTRIBUTES.map((a) => `${ATTR[a].zh} ${(sum(full.milestones[a]!.ability.map((x) => x.n)) / games).toFixed(2)}`).join('，')}；拿分 ${(sum(ATTRIBUTES.flatMap((a) => full.milestones[a]!.points.map((x) => x.n))) / games).toFixed(2)}`);
  console.log(`- 暴风雨付法（占比）：弃2张 ${pct(ways[2]! / sum(ways))}，弃1张并扣1分 ${pct(ways[1]! / sum(ways))}，扣2分 ${pct(ways[0]! / sum(ways))}，Cave 免除 ${pct(ways[3]! / sum(ways))}`);
}

// ---------- 第三、四步 ----------

function overall(rs: Ruleset, s: Study, n: number, title: string): string {
  const g = s.games;
  const seats = g * n;
  const out: string[] = [`### ${title}\n`];
  const mark = (x: number, lo: number, hi: number): string => (x < lo ? ' ↓' : x > hi ? ' ↑' : '');
  out.push(head('公园', '胜率', '相对平均', '平均分', '专属技能使用'));
  for (const [id, p] of Object.entries(s.parks)) { const x = (p.wins / p.n) * n; out.push(row(rs.parks[id]!.name, pct(p.wins / p.n), x.toFixed(2) + mark(x, 0.8, 1.2), (p.score / p.n).toFixed(2), pct(p.abilityUsed / p.n))); }
  out.push(`\n- 座位胜率（从首轮起始玩家起，相对平均）：${s.seatWins.map((w) => ((w / g) * n).toFixed(2) + mark((w / g) * n, 0.9, 1.1)).join(' / ')}`);
  out.push(`- 共享胜利：${pct(s.shared / g)}`);
  out.push(`- 有人抽不到牌的对局：${pct(s.noDraw.games / g)}（每轮开始的抽牌每局落空 ${(sum(s.noDraw.round) / g).toFixed(2)} 次，按轮次 ${s.noDraw.round.slice(1).map((x) => (x / g).toFixed(2)).join('/')}；技能和能力的抽牌落空 ${(s.noDraw.other / g).toFixed(2)} 次）`);
  out.push(`- 两项目标全满的玩家，各轮结束时：${s.goalsFull.slice(1).map((x, i) => `第${i + 1}轮 ${pct(x / seats)}`).join('，')}`);
  out.push(`- 第一名与第二名平均相差 ${(s.gap / g).toFixed(2)} 分`);
  out.push(`- 第3轮结束时的领先者最终获胜：${pct(s.lead3.wins / g)}（并列时平分）；单独领先时 ${pct(s.lead3.sole.wins / s.lead3.sole.n)}`);
  const c = s.score;
  out.push(`- 平均总分 ${(c.total / seats).toFixed(2)}：${([['植物', c.planted], ['目标', c.goals], ['里程碑', c.milestones], ['事件', c.events], ['手牌', c.hand]] as const).map(([k, x]) => `${k} ${(x / seats).toFixed(2)}（${pct(x / c.total)}）`).join('，')}\n`);

  out.push('**植物去向**（按张次）\n', head('植物', '种植', '用作技能', '弃掉', '留到终局'));
  for (const [id, p] of Object.entries(s.plants)) { const t = p.planted + p.skill + p.discarded + p.left; out.push(row(`${rs.plants[id]!.zh}（${SKILL[rs.plants[id]!.skill]}）`, pct(p.planted / t), pct(p.skill / t), pct(p.discarded / t), pct(p.left / t))); }

  out.push('\n**技能**\n', head('技能', '每局使用', '落空或放弃', '用过的玩家胜率', '相对平均'));
  for (const k of SKILL_IDS) { const x = s.skills[k]!; const w = x.users.wins / x.users.n; out.push(row(SKILL[k], (x.used / g).toFixed(2), (x.failed / g).toFixed(2), pct(w), (w * n).toFixed(2))); }
  const t = s.trapianto;
  out.push(`\n- 移栽每局发动 ${(t.declared / g).toFixed(2)} 次，被庇护抵消 ${pct(t.byProtezione / t.declared)}，被 Cave 抵消 ${pct(t.byCave / t.declared)}`);
  out.push(`- 庇护牌每局：打出 ${(s.shield.played / g).toFixed(2)}，种植 ${(s.shield.planted / g).toFixed(2)}，留到终局 ${(s.shield.left / g).toFixed(2)}\n`);

  const count = (a: string, k: 'ability' | 'points', i?: number): number => sum(s.milestones[a]![k].map((x, j) => (i === undefined || i === j ? x.n : 0)));
  const rounds = rs.config.rounds;
  const all = (k: 'ability' | 'points', i?: number): number => sum(ATTRIBUTES.map((a) => count(a, k, i)));
  out.push(`**里程碑**：每人平均占领 ${((all('ability') + all('points')) / seats).toFixed(2)} 个，其中拿能力 ${pct(all('ability') / (all('ability') + all('points')))}\n`);
  const idx = Array.from({ length: rounds }, (_, i) => i + 1);
  out.push(head('轮次', ...idx.map(String)), row('人均占领', ...idx.map((i) => ((all('ability', i) + all('points', i)) / seats).toFixed(2))), row('其中拿能力', ...idx.map((i) => pct(all('ability', i) / (all('ability', i) + all('points', i))))));
  out.push('\n' + head('能力', '可选时被选（按玩家）', '可选时被选（按每次表态）', '选后胜率', '相对平均', '拿分者胜率'));
  for (const a of ATTRIBUTES) {
    const m = s.milestones[a]!;
    const w = sum(m.ability.map((x) => x.wins)) / count(a, 'ability');
    const byPlayer = count(a, 'ability') / m.offered;
    out.push(row(`${ATTR[a].zh} ${rs.abilities.milestones[a].zh}`, pct(byPlayer) + (byPlayer > 0.6 ? ' **重点**' : ''), pct(m.chose / m.asked), pct(w), (w * n).toFixed(2), pct(sum(m.points.map((x) => x.wins)) / count(a, 'points'))));
  }

  out.push('\n**事件**：该事件出现的对局与不出现的对局相比，各公园胜率的变化（百分点）\n', head('事件', ...Object.keys(s.parks).map((p) => rs.parks[p]!.name.replace(/^(Parco delle |Parco |Giardini Indro |Monte )/, ''))));
  for (const [id, e] of Object.entries(s.events)) out.push(row(rs.events[id]!.zh, ...Object.keys(s.parks).map((p) => { const [x, y] = [e.parks[p]!, s.parks[p]!]; return signed(100 * (x.wins / x.n - (y.wins - x.wins) / (y.n - x.n))); })));

  out.push('\n**暴风雨付法**\n', head('轮次', '弃2张', '弃1张并扣1分', '扣2分', 'Cave 免除', '人均实际扣分'));
  idx.forEach((i) => { const w = s.storm.round[i]!; const k = sum(w); out.push(row(i, ...[2, 1, 0, 3].map((j) => pct(w[j]! / k)), (s.storm.lost[i]! / (k - w[3]!)).toFixed(2))); });
  out.push('\n' + head('付之前', '占比', '弃2张', '弃1张并扣1分', '扣2分'));
  const paid = sum(s.storm.by.flat(2));
  s.storm.by.forEach((line, h) => line.forEach((w, q) => { const k = sum(w); if (k) out.push(row(`手牌${h}${h === 2 ? '张以上' : '张'}，${q}分${q === 2 ? '以上' : ''}`, pct(k / paid), pct(w[2]! / k), pct(w[1]! / k), pct(w[0]! / k))); }));

  out.push('\n**交易**\n', head('轮次', ...idx.map(String), '合计'), row('每局喊价', ...idx.map((i) => (s.calls[i]! / g).toFixed(2)), (sum(s.calls) / g).toFixed(2)), row('成交率', ...idx.map((i) => pct(s.deals[i]! / s.calls[i]!)), pct(sum(s.deals) / sum(s.calls))), '');
  return out.join('\n');
}

// ---------- 移栽 A、B、C ----------

// C 为现行规则（设计者选定），A、B 是当时的对照
const old = { plantSkills: { acero: 'protezione' } } satisfies RulesetOverrides;
const VARIANTS: Record<string, RulesetOverrides> = { A: { ...old, abilities: { skills: { protezione: { gainCard: true, drawCards: 0 } } } }, B: old, C: {} };

async function compare(rs: Ruleset, run: (job: { overrides: RulesetOverrides; players: number }) => Promise<Study>, raw: Record<string, unknown>, n: number, games: number, seed: string): Promise<void> {
  const all: Study[] = [];
  for (const [k, overrides] of Object.entries(VARIANTS)) all.push((raw[`${n}:${k}`] = await run({ overrides, players: n })) as Study);
  const line = (name: string, f: (s: Study) => string): string => row(name, ...all.map(f));
  const table3 = (first: string): string => head(first, ...Object.keys(VARIANTS));
  const seats = games * n;
  const rate = (r: { n: number; wins: number }): string => `${pct(r.wins / r.n)}（${((r.wins / r.n) * n).toFixed(2)}）`;
  const idx = Array.from({ length: rs.config.rounds }, (_, i) => i + 1);
  const t = (s: Study): Study['trapianto'] => s.trapianto;
  const out = [`### 移栽 A、B、C  ${n}人局  每版${games}局  种子${seed}\n`, `括号内为相对平均胜率（${pct(1 / n)}）的倍数。\n`, table3('移栽'),
    line('每局发动', (s) => (t(s).declared / games).toFixed(2)),
    line('被抵消', (s) => pct((t(s).byProtezione + t(s).byCave) / t(s).declared)),
    line('　其中被庇护 / Cave', (s) => `${pct(t(s).byProtezione / t(s).declared)} / ${pct(t(s).byCave / t(s).declared)}`),
    line('使用者胜率', (s) => rate(t(s).users)), line('被移栽者胜率', (s) => rate(t(s).hit)), line('被瞄准者胜率（含抵消）', (s) => rate(t(s).targets)),
    line('庇护每局打出', (s) => (s.shield.played / games).toFixed(2)),
    '\n' + table3('公园（相对平均）'),
    ...Object.keys(rs.parks).map((p) => line(rs.parks[p]!.name, (s) => { const x = (s.parks[p]!.wins / s.parks[p]!.n) * n; return x.toFixed(2) + (x < 0.8 ? ' ↓' : x > 1.2 ? ' ↑' : ''); })),
    '\n' + table3('技能与手牌'),
    ...SKILL_IDS.filter((k) => k !== 'protezione').map((k) => line(`${SKILL[k]}：每人每局`, (s) => (s.skills[k]!.used / seats).toFixed(2))),
    line('四种合计：每人每局', (s) => (sum(SKILL_IDS.filter((k) => k !== 'protezione').map((k) => s.skills[k]!.used)) / seats).toFixed(2)),
    line('竖放占全部扣牌', (s) => pct(s.placed.skill / s.placed.all)),
    line('用完技能后又种一棵（无先锋）', (s) => pct(s.after.plain.plant / sum(Object.values(s.after.plain)))),
    line('先锋：再种 / 抽牌 / 都不要', (s) => (['plant', 'draw', 'skip'] as const).map((k) => pct(s.after.perk[k] / sum(Object.values(s.after.perk)))).join(' / ')),
    line('先锋能力：可选时被选', (s) => pct(sum(s.milestones.pioniere!.ability.map((x) => x.n)) / s.milestones.pioniere!.offered)),
    line('人均种植：无先锋能力', (s) => (s.grown.plain.trees / s.grown.plain.n).toFixed(2)),
    line('人均种植：有先锋能力', (s) => (s.grown.perk.trees / s.grown.perk.n).toFixed(2)),
    line('扣牌前平均手牌，第1–6轮', (s) => idx.map((i) => (s.hands[i]!.sum / s.hands[i]!.n).toFixed(1)).join(' / ')),
    line('只剩1张手牌，第1–6轮', (s) => idx.map((i) => (100 * s.hands[i]!.one / s.hands[i]!.n).toFixed(0)).join(' / ') + '%'),
    line('有人抽不到牌的对局', (s) => pct(s.noDraw.games / games)),
    line('拿能力占全部占领', (s) => { const c = (k: 'ability' | 'points'): number => sum(ATTRIBUTES.flatMap((a) => s.milestones[a]![k].map((x) => x.n))); return pct(c('ability') / (c('ability') + c('points'))); }),
    line('平均总分', (s) => (s.score.total / seats).toFixed(1)),
    '\n' + table3('喊价'),
    line('每局喊价', (s) => (sum(s.calls) / games).toFixed(2)), line('成交', (s) => pct(sum(s.deals) / sum(s.calls))),
    ...([['none', '没有人有这种属性'], ['capped', '有牌的人成交次数已满'], ['unwilling', '有人能换但不愿意'], ['rejected', '喊价者全部拒绝']] as const).map(([k, zh]) => line(zh, (s) => pct(s.failed[k] / sum(s.calls)))),
    '', ...all.flatMap((s, i) => [
      `**${Object.keys(VARIANTS)[i]} 版：城市造林日当轮种下的棵数**（占比，括号内为相对平均胜率）\n`, head('出现轮次', '0棵', '1棵', '2棵', '3棵及以上'),
      ...[...idx, 0].map((r) => { const f = r ? s.forest[r]! : s.forest.reduce((a, b) => a.map((x, j) => ({ n: x.n + b[j]!.n, wins: x.wins + b[j]!.wins }))); const k = sum(f.map((x) => x.n)); return row(r || '合计', ...f.map((x) => (x.n ? `${pct(x.n / k)}（${((x.wins / x.n) * n).toFixed(2)}）` : '—'))); }),
      `\n**${Object.keys(VARIANTS)[i]} 版：暴风雨付法**\n`, head('轮次', '弃2张', '弃1张并扣1分', '扣2分', 'Cave 免除'),
      ...idx.map((r) => { const w = s.storm.round[r]!; return row(r, ...[2, 1, 0, 3].map((j) => pct(w[j]! / sum(w)))); }), ''])];
  console.log(out.join('\n'));
}

// ---------- 里程碑 M1–M4 ----------

const M = (threshold: number, points: number): RulesetOverrides => ({ config: { milestone_points_threshold: threshold, milestone_points: points } });
/** 能力加强的备选改法，都以 M4 为底；X 为五项合在一起。 */
export function candidates(): Record<string, { zh: string; over: RulesetOverrides }> {
  type Rules = NonNullable<NonNullable<RulesetOverrides['abilities']>['milestones']>;
  const each: Record<string, [string, Rules]> = {
    W: ['水岸：种下的牌可与苗圃互换', { acqua: { type: 'swap_planted' } as never }],
    O: ['观赏：每轮首次成交得1分', { ornamento: { points: 1 } as never }],
    S: ['遮荫：暴风雨少付1份', { ombra: { stormDiscount: 1 } as never }],
    B: ['森林：多抽2张弃2张', { bosco: { cards: 2 } as never }],
    P: ['先锋：每局最多用2次', { pioniere: { uses: 2 } as never }],
  };
  const out: Record<string, { zh: string; over: RulesetOverrides }> = {
    N: { zh: '新方案', over: {
      config: { ...M(4, 2).config, goal_points: { 2: 1, 3: 3 }, milestone_points_own_goals: false },
      extraCopies: { ippocastano: 1, carpino: 1, robinia: 1, acero: 1, ontano: 1, ciliegio: 1 }, // 六种属性各加2
      abilities: { milestones: { habitat: { uses: 2 }, ornamento: { points: 1, maxPoints: 2 }, acqua: { finalPoints: 1 }, bosco: { last: true, finalPoints: 1 }, ombra: { stormDiscount: 1 } } as never },
    } },
  };
  // V6：自己目标的属性也能拿分，能力改为3个才能拿（少于3个暂停），其余同 N
  out.V6 = { zh: '3个拿能力，4个拿2分', over: { ...out.N!.over, config: { ...out.N!.over.config, milestone_points_own_goals: true, milestone_ability_threshold: 3 } } };
  for (const [k, [zh, milestones]] of [...Object.entries(each), ['X', ['推荐组合', Object.assign({}, ...Object.values(each).map((x) => x[1])) as Rules]] as [string, [string, Rules]]]) {
    out[k] = { zh, over: { ...M(4, 2), abilities: { milestones } } };
  }
  return out;
}
const MILESTONES: Record<string, { zh: string; over: RulesetOverrides }> = {
  M1: { zh: '3个拿3分', over: M(3, 3) }, M2: { zh: '3个拿2分', over: M(3, 2) }, M3: { zh: '4个拿3分', over: M(4, 3) }, M4: { zh: '4个拿2分', over: M(4, 2) },
  ...candidates(),
};
const picked = (only: string): string[] => Object.keys(MILESTONES).filter((m) => (only ? only.split(',').includes(m) : /^M\d$/.test(m)));

/** 随机让一半能力不起作用，比较得分，得到各能力值多少分；各人数合并，再按剩余轮数整理成不减的曲线。 */
async function tune(m: string, players: number[], games: number, seed: string, workers: number): Promise<Tuning> {
  const { over, zh } = MILESTONES[m]!;
  const diff = Object.fromEntries(ATTRIBUTES.map((a) => [a, [] as { v: number; w: number; left: number }[]]));
  for (const n of players) {
    const r = mergeReports(await runAll<SimReport>(Array.from({ length: 16 }, (_, i) => ({ kind: 'measure', players: n, overrides: over, seed: `${seed}:${i}`, games: Math.ceil(games / 16) })), workers));
    for (const a of ATTRIBUTES) r.milestones[a].ability.forEach((real, round) => {
      const dud = r.milestones[a].points[round]!;
      if (round && real.n > 1 && dud.n > 1) diff[a]!.push({ v: real.score / real.n - dud.score / dud.n, w: 1 / (1 / real.n + 1 / dud.n), left: r.milestones[a].ability.length - 1 - round });
    });
  }
  const out = Object.fromEntries(ATTRIBUTES.map((a) => {
    const rows = diff[a]!;
    const at = [0, 1, 2, 3, 4, 5].map((left) => { const xs = rows.filter((x) => x.left === left); const w = sum(xs.map((x) => x.w)); return { v: w ? sum(xs.map((x) => x.v * x.w)) / w : 0, w: w || 1e-6, k: 1 }; });
    if (a !== 'habitat') at[0] = { v: createRuleset(over).abilities.milestones[a].finalPoints ?? 0, w: 1e9, k: 1 }; // 除终局加分外，只有生物走廊在占领当轮就可能有用
    const pool: typeof at = [];
    for (const x of at) {
      pool.push({ ...x });
      while (pool.length > 1 && pool.at(-2)!.v > pool.at(-1)!.v) { const y = pool.pop()!; const z = pool.pop()!; pool.push({ v: (y.v * y.w + z.v * z.w) / (y.w + z.w), w: y.w + z.w, k: y.k + z.k }); }
    }
    return [a, pool.flatMap((x) => Array<number>(x.k).fill(Math.max(0, Math.round(20 * x.v) / 20)))];
  })) as Tuning;
  // 最后一轮才占领的很少，直接测的误差太大：按较长时段的每轮平均收益推算
  out.habitat[0] = Math.round(20 * sum([3, 4, 5].map((k) => out.habitat[k]! / (k + 1) / 3))) / 20;
  const shade = createRuleset(over).abilities.milestones.ombra;
  // 遮荫若能抵暴风雨，占领当轮也有用：碰上暴风雨的概率 × 少付一份省下的
  if (shade.type === 'shelter' && shade.stormDiscount > 0) out.ombra[0] = Math.round(20 * 0.75 * shade.stormDiscount / Object.keys(createRuleset().events).length) / 20;
  console.log(`\n${m}（${zh}）能力估值，按占领后剩余轮数\n\n${head('能力', '0', '1', '2', '3', '4', '5')}`);
  for (const a of ATTRIBUTES) console.log(row(`${ATTR[a].zh}`, ...out[a].map((x) => x.toFixed(2))));
  return out;
}

type MJob = { overrides: RulesetOverrides; players: number; tuning?: Tuning; plans?: MilestonePlan[]; outcomes?: boolean; half?: boolean };
async function milestones(rs: Ruleset, run: (job: MJob) => Promise<Study>, raw: Record<string, unknown>, n: number, ms: string[], tunings: Record<string, Tuning>, games: number, seed: string, file: string): Promise<void> {
  const PLANS: [MilestonePlan, MilestonePlan][] = [['mix', 'points'], ['ability', 'points'], ['ability', 'mix']];
  const PLAN = { free: '自己决定', ability: '只拿能力', points: '只拿分', mix: '前三轮能力、后三轮拿分' };
  type Result = { free: Study; duel: { share: number; gap: number }[]; perk: { users: number; win: number; score: number }[] };
  const all: Result[] = [];
  for (const m of ms) {
    const { over } = MILESTONES[m]!;
    const key = `${n}:${m}:${games}:${seed}`;
    const done = raw[key] as Result | undefined;
    if (done) { all.push(done); continue; }
    const job = { overrides: over, players: n, ...(tunings[m] && { tuning: tunings[m] }) };
    const free = await run({ ...job, outcomes: true });
    const duel = [];
    for (const [a, b] of PLANS) {
      // 双方各占一半座位，交错入座；同一批牌局换边再打一次
      const side = (x: MilestonePlan, y: MilestonePlan): MilestonePlan[] => Array.from({ length: n }, (_, i) => (i % 2 ? y : x));
      const [p, q] = [await run({ ...job, plans: side(a, b), half: true }), await run({ ...job, plans: side(b, a), half: true })];
      const t = (k: MilestonePlan): { n: number; wins: number; score: number } => { const [x, y] = [p.planWins[k]!, q.planWins[k]!]; return { n: x.n + y.n, wins: x.wins + y.wins, score: x.score + y.score }; };
      duel.push({ share: t(a).wins / (t(a).wins + t(b).wins), gap: t(a).score / t(a).n - t(b).score / t(b).n });
    }
    const perk = [];
    for (const [i, a] of ATTRIBUTES.entries()) {
      const s = await run({ ...job, outcomes: true, overrides: { ...over, abilities: { milestones: { ...over.abilities?.milestones, [a]: { type: 'none' } as never } } } });
      let [users, on, off, gain] = [0, 0, 0, 0];
      free.log.used.forEach((u, k) => { if (u & (1 << (5 + i))) { users++; on += free.log.win[k]! / 60; off += s.log.win[k]! / 60; gain += free.log.score[k]! - s.log.score[k]!; } });
      perk.push({ users, win: (100 * (on - off)) / users, score: gain / users });
    }
    all.push({ free, duel, perk });
    raw[key] = { free: { ...free, log: null }, duel, perk };
    if (file) writeFileSync(file, JSON.stringify(raw));
  }
  const seats = games * n;
  const idx = Array.from({ length: rs.config.rounds }, (_, i) => i + 1);
  const line = (name: string, f: (x: (typeof all)[number]) => string): string => row(name, ...all.map(f));
  const top = (x: string): string => head(x, ...ms.map((m) => `${m} ${MILESTONES[m]!.zh}`));
  const count = (s: Study, k: 'ability' | 'points', i?: number): number => sum(ATTRIBUTES.map((a) => sum(s.milestones[a]![k].map((x, j) => (i === undefined || i === j ? x.n : 0)))));
  const share = (s: Study, i?: number): number => count(s, 'ability', i) / (count(s, 'ability', i) + count(s, 'points', i));
  const mark = (x: number, lo: number, hi: number): string => (x < lo ? ' ↓' : x > hi ? ' ↑' : ' ✓');
  const total = 6 * (rs.config.milestone_slots[n] ?? 0);
  const out = [`### 里程碑 M1–M4  ${n}人局  每版${games}局  种子${seed}\n`, '✓ 达标，↑ 偏高，↓ 偏低。\n',
    top(`打法对战（双方各${n / 2}人，前者胜率；分差）`),
    ...PLANS.map(([a, b], i) => line(`${PLAN[a]} 对 ${PLAN[b]}`, (x) => `${pct(x.duel[i]!.share)}${i ? '' : mark(x.duel[i]!.share, 0.45, 0.6)}（${signed(x.duel[i]!.gap)}）`)),
    '\n' + top('电脑自己决定时'),
    line('拿能力占全部占领', (x) => pct(share(x.free)) + mark(share(x.free), 0.4, 0.6)),
    line('第3轮结束时剩余名额', (x) => { const y = x.free.slots[3]! / games / total; return pct(y) + (y >= 0.4 ? ' ✓' : ' ↓'); }),
    line('人均占领', (x) => ((count(x.free, 'ability') + count(x.free, 'points')) / seats).toFixed(2)),
    ...idx.map((i) => line(`第${i}轮：每局占领（其中能力）`, (x) => `${((count(x.free, 'ability', i) + count(x.free, 'points', i)) / games).toFixed(2)}（${pct(share(x.free, i))}）`)),
    '\n' + top('能力选择率（可选时被选，按玩家）'),
    ...ATTRIBUTES.map((a) => line(`${ATTR[a].zh} ${rs.abilities.milestones[a].zh}`, (x) => { const m = x.free.milestones[a]!; return pct(sum(m.ability.map((y) => y.n)) / m.offered); })),
    '\n' + top('有这项能力比没有时，选它的人胜率变化（百分点）/ 得分变化'),
    ...ATTRIBUTES.map((a, i) => line(`${ATTR[a].zh} ${rs.abilities.milestones[a].zh}`, (x) => { const k = x.perk[i]!; return k.users ? `${signed(k.win)} / ${k.score > 0 ? '+' : ''}${k.score.toFixed(2)}（${k.users}人次）` : '没人选'; })),
    '\n' + top('公园（相对平均）'),
    ...Object.keys(rs.parks).map((p) => line(rs.parks[p]!.name, (x) => { const y = (x.free.parks[p]!.wins / x.free.parks[p]!.n) * n; return y.toFixed(2) + mark(y, 0.8, 1.2).replace(' ✓', ''); })),
    line('平均总分', (x) => (x.free.score.total / seats).toFixed(1)), line('有人抽不到牌的对局', (x) => pct(x.free.noDraw.games / games)), ''];
  console.log(out.join('\n'));
}

// ---------- 开关对比 ----------

async function toggles(rs: Ruleset, run: (job: { overrides: RulesetOverrides; players: number; outcomes?: boolean }) => Promise<Study>, raw: Record<string, unknown>, n: number, base: RulesetOverrides, only: string, games: number, seed: string): Promise<void> {
  const off = (abilities: RulesetOverrides['abilities']): RulesetOverrides => ({ ...base, abilities: { ...base.abilities, ...abilities } });
  const flag = (x: number): string => signed(x) + (Math.abs(x) > 5 ? ' **重点**' : '');
  const se = (g: number): string => `±${(100 * Math.sqrt((2 * (1 / n) * (1 - 1 / n)) / g)).toFixed(1)}`;
  const keep = (name: string): boolean => !only || only.split(',').some((x) => name.includes(x));

  const items: { key: string; name: string; bit: number; park?: string; over: RulesetOverrides }[] = [
    ...SKILL_IDS.map((k, i) => ({ key: `skill:${k}`, name: skillText(rs, k).zh, bit: i, over: off({ skills: { [k]: { enabled: false } } }) })),
    ...ATTRIBUTES.map((a, i) => ({ key: `perk:${a}`, name: `${ATTR[a].zh} ${rs.abilities.milestones[a].zh}`, bit: 5 + i, over: off({ milestones: { [a]: { type: 'none' } as never } }) })),
    ...Object.keys(rs.parks).map((p) => ({ key: `park:${p}`, name: `${rs.parks[p]!.name} 的专属技能`, bit: -1, park: p, over: off({ parks: { [p]: null as never } }) })),
    { key: 'gain', name: '庇护后抽一张牌', bit: 0, over: off({ skills: { protezione: { drawCards: 0 } } }) },
  ].filter((x) => keep(x.key));
  if (!items.length) return;
  const on = await run({ overrides: base, players: n, outcomes: true });
  console.log(`\n### 开关对比：植物技能和能力  ${n}人局  每格${games}局  种子${seed}\n`);
  console.log(`“使用者”是开启时用过这项的座位（公园技能则是这座公园）；比较同一批座位在同一种子下开启和关闭时的胜率。公园一栏误差约${se((games * n) / 8)}个百分点。\n`);
  console.log(head('关掉的项目', '使用者占比', '使用者：关闭', '使用者：开启', '变化（百分点）', '胜率变化最大的公园', '共享胜利', '平均分', '移栽每局', '抽不到牌'));
  const facts = (s: Study): string[] => [pct(s.shared / s.games), (s.score.total / s.games / n).toFixed(2), (s.trapianto.declared / s.games).toFixed(2), pct(s.noDraw.games / s.games)];
  console.log(row('（全部开启）', '', '', '', '', '', ...facts(on)));
  for (const { key, name, bit, park, over } of items) {
    const s = await run({ overrides: over, players: n, outcomes: true });
    let [k, a, b] = [0, 0, 0];
    if (park) [k, a, b] = [on.parks[park]!.n, s.parks[park]!.wins, on.parks[park]!.wins];
    else on.log.used.forEach((u, i) => { if (u & (1 << bit)) { k++; a += s.log.win[i]! / 60; b += on.log.win[i]! / 60; } });
    const move = Object.keys(rs.parks).map((p) => ({ p, d: 100 * (on.parks[p]!.wins / on.parks[p]!.n - s.parks[p]!.wins / s.parks[p]!.n) })).sort((x, y) => Math.abs(y.d) - Math.abs(x.d))[0]!;
    raw[`${n}:${key}`] = { users: k, off: a / k, on: b / k, parks: Object.fromEntries(Object.entries(s.parks).map(([p, x]) => [p, x.wins / x.n])), trapianto: s.trapianto };
    console.log(row(name, pct(k / on.log.used.length), pct(a / k), pct(b / k), flag((100 * (b - a)) / k), `${rs.parks[move.p]!.name} ${flag(move.d)}`, ...facts(s)));
  }
}

// ---------- 完整日志 ----------

function gameLog(rs: Ruleset, n: number, seed: string): string {
  // 用每位玩家自己的视角补全私有信息，供人工核对
  const lines: string[] = [];
  const name = (s: GameState, i: number): string => rs.parks[s.players[i]!.park]!.name;
  const zh = (c: string): string => rs.cards[c]!.zh;
  let round = 0;
  const s = playGame({ ruleset: rs, players: n, style: 'full', seed }, (es, st) => {
    for (const e of es) {
      if (e.type === 'event_revealed') {
        round = e.round;
        lines.push(`\n**第${round}轮**（起始：${name(st, st.startPlayer)}）\n`);
      }
      const view = { ...viewFor(st, 0), me: -1 };
      const text = e.type === 'drew' ? `${name(st, e.player)}抽到${zh(e.card!)}` : eventText(view, e);
      const extra = e.type === 'trade_done' && e.get ? `；对方给出${zh(e.get)}` : '';
      if (text) lines.push(`- ${text}${extra}`);
      if (e.type === 'commit_started' || e.type === 'game_over') lines.push(...st.players.map((p, i) => `  - ${name(st, i)}　手牌：${p.hand.map(zh).join('、') || '无'}；公园：${p.planted.map(zh).join('、')}；事件积分${p.eventPoints}`));
    }
  }, undefined, (st) => lines.push(`## ${n}人局  种子 \`${seed}\`\n`, `开局手牌：\n`, ...st.players.map((p, i) => `- ${name(st, i)}（目标：${rs.parks[p.park]!.goals.map((a) => ATTR[a].zh).join('、')}）：${p.hand.map(zh).join('、')}`), ''));
  const { scores, winners } = gameResult(s);
  lines.push('\n**结算**\n', head('公园', '植物', '目标', '里程碑', '事件', '手牌', '总分'), ...s.players.map((_, i) => { const x = scores[i]!; return row(name(s, i) + (winners.includes(i) ? ' ★' : ''), x.planted, x.goals.map((y) => `${ATTR[y.attribute].zh}${y.count}个${y.points}分`).join('，'), x.milestones, x.events, x.hand, x.total); }), '');
  return lines.join('\n');
}

if (isMainThread) await main();
else {
  const j = workerData as Job;
  if (j.kind === 'study' && j.tuning) setTuning(j.tuning);
  parentPort!.postMessage(j.kind === 'measure' ? simulate({ ...j, style: 'full', measureAbilities: true, ruleset: createRuleset(j.overrides) }) : j.kind === 'random' ? randomGames(j.players, j.games, j.seed) : study({ ...j, ruleset: createRuleset(j.overrides) }));
}
