import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { ATTRIBUTES, createRuleset, type RulesetOverrides, type SkillId } from '../src/engine/index.ts';
import type { Style } from '../src/ai/index.ts';
import { baselineOverrides, mergeReports, simulate, type ChoiceStats, type SimOptions, type SimReport } from './simulate.ts';

type Job = Omit<SimOptions, 'ruleset'> & { overrides: RulesetOverrides };

const HELP = `用法：npm run sim -- [选项]
  --players 4              人数，可写多个，如 3,4,5,6（默认 4）
  --games 2000             每个人数的局数
  --seed 1                 种子
  --set milestone_points=3 临时改 config.json 中的一项，可重复
  --override '<JSON>'      临时改其他数值，可含 config、abilities、eventEffects；也可写 @文件名
  --style full|greedy      电脑玩家：完整，或只交换和种植（默认 full）
  --random-milestones      里程碑随机选择，用来测量拿分与拿能力的真实差别
  --baseline               第11节参考表的简化规则（同时使用 greedy）
  --json                   输出原始统计
  --workers N              并行数（默认为 CPU 数）`;

if (isMainThread) await main();
else {
  const j = workerData as Job;
  parentPort!.postMessage(simulate({ ...j, ruleset: createRuleset(j.overrides) }));
}

async function main(): Promise<void> {
  const { values: v } = parseArgs({
    options: {
      players: { type: 'string', default: '4' }, games: { type: 'string', default: '2000' }, seed: { type: 'string', default: '1' },
      style: { type: 'string', default: 'full' }, override: { type: 'string', default: '{}' }, set: { type: 'string', multiple: true, default: [] },
      workers: { type: 'string', default: String(availableParallelism()) }, 'random-milestones': { type: 'boolean', default: false },
      baseline: { type: 'boolean', default: false }, json: { type: 'boolean', default: false }, help: { type: 'boolean', default: false },
    },
  });
  if (v.help) return console.log(HELP);
  const games = Number(v.games);
  const workers = Number(v.workers);
  if (!(games >= 1) || !(workers >= 1) || !['full', 'greedy'].includes(v.style)) throw new Error(`参数有误\n${HELP}`);
  const overrides: RulesetOverrides = v.baseline ? baselineOverrides(createRuleset())
    : JSON.parse(v.override.startsWith('@') ? readFileSync(v.override.slice(1), 'utf8') : v.override);
  for (const pair of v.set) {
    const [key = '', value = ''] = pair.split(/=(.*)/s);
    overrides.config = { ...overrides.config, [key]: JSON.parse(value) };
  }
  createRuleset(overrides); // 先校验
  const style = v.baseline ? 'greedy' : (v.style as Style);

  const all: Record<string, SimReport> = {};
  for (const players of v.players.split(',').map(Number)) {
    // 固定分片数，使结果只取决于种子和局数，与并行数无关
    const shards = Math.min(16, games);
    const jobs = Array.from({ length: shards }, (_, i): Job => ({
      overrides, players, style, seed: `${v.seed}:${i}`, randomMilestones: v['random-milestones'],
      games: Math.floor(games / shards) + (i < games % shards ? 1 : 0),
    }));
    const report = mergeReports(await runAll(jobs, workers));
    if (v.json) all[players] = report;
    else print(report, `${players}人  ${games}局  种子${v.seed}  ${v.baseline ? '简化规则' : style}${v['random-milestones'] ? '  里程碑随机' : ''}`);
  }
  if (v.json) console.log(JSON.stringify(all));
}

async function runAll(jobs: Job[], workers: number): Promise<SimReport[]> {
  const out: SimReport[] = [];
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < jobs.length) {
      const i = next++;
      out[i] = await new Promise<SimReport>((ok, fail) => {
        new Worker(new URL(import.meta.url), { workerData: jobs[i] }).once('message', ok).once('error', fail);
      });
    }
  };
  await Promise.all(Array.from({ length: workers }, lane));
  return out;
}

function print(r: SimReport, title: string): void {
  const pct = (x: number): string => (Number.isFinite(x) ? `${(100 * x).toFixed(1)}%` : '—');
  const rs = createRuleset();
  const fair = 1 / r.players;
  console.log(`\n### ${title}\n`);
  console.log('| 公园 | 胜率 | 相对平均 | 平均分 | 目标达成 | 目标满分 | 专属技能使用 |\n|---|---|---|---|---|---|---|');
  for (const [id, p] of Object.entries(r.parks)) {
    const win = p.wins / p.games;
    const ratio = win / fair;
    const flag = ratio < 0.8 ? ' ↓' : ratio > 1.2 ? ' ↑' : '';
    console.log(`| ${rs.parks[id]!.name} | ${pct(win)} | ${ratio.toFixed(2)}${flag} | ${(p.score / p.games).toFixed(1)} | ${pct(p.goalsAny / p.games / 2)} | ${pct(p.goalsMax / p.games / 2)} | ${pct(p.abilityUsed / p.games)} |`);
  }

  const sum = (xs: ChoiceStats[]): ChoiceStats => xs.reduce((a, b) => ({ n: a.n + b.n, wins: a.wins + b.wins, score: a.score + b.score }), { n: 0, wins: 0, score: 0 });
  const seats = r.games * r.players;
  if (ATTRIBUTES.some((a) => sum([...r.milestones[a].points, ...r.milestones[a].ability]).n > 0)) {
    console.log('\n| 能力 | 人均触发 | 选能力 | 选能力后胜率 | 选拿分后胜率 | 每局发挥作用 |\n|---|---|---|---|---|---|');
    for (const a of ATTRIBUTES) {
      const [p, q] = [sum(r.milestones[a].points), sum(r.milestones[a].ability)];
      console.log(`| ${rs.abilities.milestones[a].zh} | ${((p.n + q.n) / seats).toFixed(2)} | ${pct(q.n / (p.n + q.n))} | ${pct(q.wins / q.n)} | ${pct(p.wins / p.n)} | ${(r.perks[a] / r.games).toFixed(2)} |`);
    }
    const rounds = r.milestones.bosco.points.map((_, i) => i).slice(1);
    console.log(`\n| 轮次 | ${rounds.join(' | ')} |\n|---|${rounds.map(() => '---|').join('')}`);
    const at = (i: number, c: 'points' | 'ability'): number => ATTRIBUTES.reduce((n, a) => n + r.milestones[a][c][i]!.n, 0);
    console.log(`| 选能力的比例 | ${rounds.map((i) => pct(at(i, 'ability') / (at(i, 'ability') + at(i, 'points')))).join(' | ')} |`);
    console.log(`| 人均触发次数 | ${rounds.map((i) => ((at(i, 'ability') + at(i, 'points')) / seats).toFixed(2)).join(' | ')} |`);
  }

  const names: Record<SkillId, string> = { protezione: '庇护', propagazione: '育苗', trapianto: '移栽', rigenerazione: '再生', scambio: '资源调配' };
  console.log(`\n- 共享胜利：${pct(r.shared / r.games)}`);
  console.log(`- 每局技能次数：${(Object.keys(names) as SkillId[]).map((k) => `${names[k]} ${(r.skills[k] / r.games).toFixed(2)}`).join('，')}`);
  console.log(`- 每局抵消：移栽 ${(r.blocked.trapianto / r.games).toFixed(2)}，事件 ${(r.blocked.event / r.games).toFixed(2)}`);
  console.log(`- 每局交易：提议 ${(r.tradesProposed / r.games).toFixed(1)}，成交 ${(r.tradesDone / r.games).toFixed(1)}`);
  console.log(`- 首轮座次胜率：${r.seatWins.map((w) => pct(w / r.games)).join(' / ')}`);
  console.log(`- 人均种植 ${(r.planted / seats).toFixed(1)} 张，剩余手牌 ${(r.hand / seats).toFixed(1)} 张`);
}
