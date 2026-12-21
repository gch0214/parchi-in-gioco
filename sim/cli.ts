import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { createRuleset, type RulesetOverrides, type SkillId, type Version } from '../src/engine/index.ts';
import type { Style } from '../src/ai/index.ts';
import { baselineOverrides, mergeReports, simulate, type SimReport } from './simulate.ts';

interface Job { version: Version; overrides: RulesetOverrides; players: number; games: number; seed: string; style: Style }

const HELP = `用法：npm run sim -- [选项]
  --version v0.1|v0.2   规则版本（默认 v0.2）
  --players 4           人数，可写多个，如 3,4,5,6（默认 4）
  --games 2000          每个人数的局数
  --seed 1              种子
  --style full|greedy   电脑玩家：完整，或只交换和种植（默认 full）
  --baseline            第10节参考表的简化规则（同时使用 greedy）
  --override '<JSON>'   临时改规则，如 '{"rules":{"scoring":{"handCardsPerPoint":3}}}'
  --json                输出原始统计
  --workers N           并行数（默认为 CPU 数）`;

if (isMainThread) await main();
else {
  const j = workerData as Job;
  parentPort!.postMessage(simulate({ ...j, ruleset: createRuleset(j.version, j.overrides) }));
}

async function main(): Promise<void> {
  const { values: v } = parseArgs({
    options: {
      version: { type: 'string', default: 'v0.2' }, players: { type: 'string', default: '4' },
      games: { type: 'string', default: '2000' }, seed: { type: 'string', default: '1' },
      style: { type: 'string', default: 'full' }, override: { type: 'string', default: '{}' },
      workers: { type: 'string', default: String(availableParallelism()) },
      baseline: { type: 'boolean', default: false }, json: { type: 'boolean', default: false }, help: { type: 'boolean', default: false },
    },
  });
  if (v.help) return console.log(HELP);
  const version = v.version as Version;
  const games = Number(v.games);
  const workers = Number(v.workers);
  const counts = v.players.split(',').map(Number);
  if (!(games >= 1) || !(workers >= 1) || !['full', 'greedy'].includes(v.style)) throw new Error(`参数有误\n${HELP}`);
  const overrides = v.baseline ? baselineOverrides(version) : (JSON.parse(v.override) as RulesetOverrides);
  createRuleset(version, overrides); // 先校验
  const style = v.baseline ? 'greedy' : (v.style as Style);

  const all: Record<string, SimReport> = {};
  for (const players of counts) {
    // 固定分片数，使结果只取决于种子和局数，与并行数无关
    const shards = Math.min(16, games);
    const jobs = Array.from({ length: shards }, (_, i): Job => ({
      version, overrides, players, style, seed: `${v.seed}:${i}`,
      games: Math.floor(games / shards) + (i < games % shards ? 1 : 0),
    }));
    const report = mergeReports(await runAll(jobs, workers));
    if (v.json) all[players] = report;
    else print(report, `${version}  ${players}人  ${games}局  种子${v.seed}  ${v.baseline ? '简化规则' : style}`);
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
  const pct = (x: number): string => `${(100 * x).toFixed(1)}%`;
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
  const names: Record<SkillId, string> = { protezione: '庇护', propagazione: '育苗', trapianto: '移栽', rigenerazione: '再生', scambio: '资源调配' };
  const seats = r.games * r.players;
  console.log(`\n- 共享胜利：${pct(r.shared / r.games)}`);
  console.log(`- 每局技能次数：${(Object.keys(names) as SkillId[]).map((k) => `${names[k]} ${(r.skills[k] / r.games).toFixed(2)}`).join('，')}`);
  console.log(`- 每局抵消：移栽 ${(r.blocked.trapianto / r.games).toFixed(2)}，事件 ${(r.blocked.event / r.games).toFixed(2)}`);
  console.log(`- 每局交易：提议 ${(r.tradesProposed / r.games).toFixed(1)}，成交 ${(r.tradesDone / r.games).toFixed(1)}`);
  console.log(`- 首轮座次胜率：${r.seatWins.map((w) => pct(w / r.games)).join(' / ')}`);
  console.log(`- 人均种植 ${(r.planted / seats).toFixed(1)} 张，剩余手牌 ${(r.hand / seats).toFixed(1)} 张`);
}
