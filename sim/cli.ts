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
  --style full|easy|greedy 电脑玩家：普通、轻松，或只交换和种植（默认 full）
  --ability-test           逐座公园对比开启和关闭专属技能的胜率
  --measure-abilities      测量六项能力各值多少分（改了规则后据此更新 src/ai/tuning.json）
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
      workers: { type: 'string', default: String(availableParallelism()) }, 'measure-abilities': { type: 'boolean', default: false }, 'ability-test': { type: 'boolean', default: false },
      baseline: { type: 'boolean', default: false }, json: { type: 'boolean', default: false }, help: { type: 'boolean', default: false },
    },
  });
  if (v.help) return console.log(HELP);
  const games = Number(v.games);
  const workers = Number(v.workers);
  if (!(games >= 1) || !(workers >= 1) || !['full', 'easy', 'greedy'].includes(v.style)) throw new Error(`参数有误\n${HELP}`);
  const overrides: RulesetOverrides = v.baseline ? baselineOverrides(createRuleset())
    : JSON.parse(v.override.startsWith('@') ? readFileSync(v.override.slice(1), 'utf8') : v.override);
  for (const pair of v.set) {
    const [key = '', value = ''] = pair.split(/=(.*)/s);
    overrides.config = { ...overrides.config, [key]: JSON.parse(value) };
  }
  createRuleset(overrides); // 先校验
  const style = v.baseline ? 'greedy' : (v.style as Style);

  const run = async (job: Omit<Job, 'games' | 'seed'>): Promise<SimReport> => {
    // 固定分片数，使结果只取决于种子和局数，与并行数无关
    const shards = Math.min(16, games);
    return mergeReports(await runAll(Array.from({ length: shards }, (_, i) => ({
      ...job, seed: `${v.seed}:${i}`, games: Math.floor(games / shards) + (i < games % shards ? 1 : 0),
    })), workers));
  };

  if (v['ability-test']) {
    console.log(`\n### 专属技能开关对比  每格${games}局  种子${v.seed}\n`);
    console.log('同一种子、同一座位各打一遍，只关掉这座公园的专属技能。提高超过5个百分点标为“偏强”。\n');
    console.log('| 公园 | 人数 | 关闭 | 开启 | 提高（百分点） |\n|---|---|---|---|---|');
    for (const park of Object.keys(createRuleset().parks)) for (const players of v.players.split(',').map(Number)) {
      const rate = async (o: RulesetOverrides): Promise<number> => {
        const k = (await run({ overrides: o, players, style, park })).parks[park]!;
        return (100 * k.wins) / k.games;
      };
      const off: RulesetOverrides = { ...overrides, abilities: { ...overrides.abilities, parks: { ...overrides.abilities?.parks, [park]: null as never } } };
      const [a, b] = [await rate(off), await rate(overrides)];
      console.log(`| ${createRuleset().parks[park]!.name} | ${players} | ${a.toFixed(1)}% | ${b.toFixed(1)}% | ${(b - a).toFixed(1)}${b - a > 5 ? ' **偏强**' : ''} |`);
    }
    return;
  }

  const all: Record<string, SimReport> = {};
  for (const players of v.players.split(',').map(Number)) {
    const report = await run({ overrides, players, style, measureAbilities: v['measure-abilities'] });
    if (v.json) all[players] = report;
    else if (v['measure-abilities']) printMeasure(report, players, games);
    else print(report, `${players}人  ${games}局  种子${v.seed}  ${v.baseline ? '简化规则' : style}`);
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

function printMeasure(r: SimReport, players: number, games: number): void {
  console.log(`\n### 能力值多少分  ${players}人  ${games}局\n\n括号内为标准误的估计。\n`);
  const rounds = r.milestones.bosco.points.map((_, i) => i).slice(1);
  console.log(`| 能力 | ${rounds.map((i) => `第${i}轮`).join(' | ')} |\n|---|${rounds.map(() => '---|').join('')}`);
  for (const a of ATTRIBUTES) {
    console.log(`| ${createRuleset().abilities.milestones[a].zh} | ${rounds.map((i) => {
      const [dud, real] = [r.milestones[a].points[i]!, r.milestones[a].ability[i]!];
      return `${(real.score / real.n - dud.score / dud.n).toFixed(2)} (${(4 * Math.sqrt(1 / dud.n + 1 / real.n)).toFixed(2)})`; // 单人得分的标准差约为4
    }).join(' | ')} |`);
  }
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
    console.log('\n| 里程碑 | 人均占领 | 其中拿能力 | 拿能力者胜率 | 拿分者胜率 | 能力每局发挥作用 |\n|---|---|---|---|---|---|');
    for (const a of ATTRIBUTES) {
      const [p, q] = [sum(r.milestones[a].points), sum(r.milestones[a].ability)];
      console.log(`| ${rs.abilities.milestones[a].zh} | ${((p.n + q.n) / seats).toFixed(2)} | ${pct(q.n / (p.n + q.n))} | ${pct(q.wins / q.n)} | ${pct(p.wins / p.n)} | ${(r.perks[a] / r.games).toFixed(2)} |`);
    }
    const rounds = r.milestones.bosco.points.map((_, i) => i).slice(1);
    console.log(`\n| 轮次 | ${rounds.join(' | ')} |\n|---|${rounds.map(() => '---|').join('')}`);
    const at = (i: number, c: 'points' | 'ability'): number => ATTRIBUTES.reduce((n, a) => n + r.milestones[a][c][i]!.n, 0);
    console.log(`| 其中拿能力 | ${rounds.map((i) => pct(at(i, 'ability') / (at(i, 'ability') + at(i, 'points')))).join(' | ')} |`);
    console.log(`| 人均占领 | ${rounds.map((i) => ((at(i, 'ability') + at(i, 'points')) / seats).toFixed(2)).join(' | ')} |`);
  }

  console.log('\n开局手牌随机，拿到者与同局平均之差就是这张牌的价值（±为标准误的估计）。打出率：扣牌时手里有它，当轮就扣下的比例。\n');
  console.log('| 植物 | 得分 | 胜率（百分点） | 0个目标属性 | 1个 | 2个 | 打出率 | 其中用作技能 |\n|---|---|---|---|---|---|---|---|');
  const signed = (x: number): string => (x > 0 ? '+' : '') + x.toFixed(2);
  for (const [id, k] of Object.entries(r.cards).sort(([, a], [, b]) => b.score / b.dealt - a.score / a.dealt)) {
    const used = k.planted + k.skill;
    console.log(`| ${rs.plants[id]!.zh} | ${signed(k.score / k.dealt)} ±${(4 / Math.sqrt(k.dealt)).toFixed(2)} | ${signed((100 * k.wins) / k.dealt)} | ${k.fit.map((f) => (f.dealt ? signed(f.score / f.dealt) : '—')).join(' | ')} | ${pct(used / k.held)} | ${pct(k.skill / used)} |`);
  }

  const names: Record<SkillId, string> = { protezione: '庇护', propagazione: '育苗', trapianto: '移栽', rigenerazione: '再生', scambio: '资源调配' };
  const claimed = ATTRIBUTES.reduce((n, a) => n + sum(r.milestones[a].points).n + sum(r.milestones[a].ability).n, 0);
  const points = ATTRIBUTES.reduce((n, a) => n + sum(r.milestones[a].points).n, 0);
  console.log(`\n- 里程碑：每人平均占领 ${(claimed / seats).toFixed(2)} 个，拿能力 ${pct(1 - points / claimed)}，拿分 ${pct(points / claimed)}；因名额用完而落空，每人 ${(r.missed / seats).toFixed(2)} 次`);
  console.log(`- 共享胜利：${pct(r.shared / r.games)}`);
  console.log(`- 每局技能次数：${(Object.keys(names) as SkillId[]).map((k) => `${names[k]} ${(r.skills[k] / r.games).toFixed(2)}`).join('，')}`);
  console.log(`- 每局抵消：移栽 ${(r.blocked.trapianto / r.games).toFixed(2)}，事件 ${(r.blocked.event / r.games).toFixed(2)}`);
  console.log(`- 每局交易：喊价 ${(r.calls / r.games).toFixed(1)}，成交 ${(r.tradesDone / r.games).toFixed(1)}`);
  const dry = r.noDraw.round.reduce((a, b) => a + b);
  const per = (n: number): string => (n / r.games).toFixed(2);
  console.log(`- 牌堆：每局重洗 ${per(r.reshuffled)} 次`);
  console.log(`- 每轮开始时抽不到牌：每局 ${per(dry)} 人次，${pct(r.noDraw.games / r.games)}的对局发生过抽不到牌；另有技能和能力的抽牌落空 ${per(r.noDraw.other)} 次`);
  if (dry > 0) console.log(`  - 按轮次：${r.noDraw.round.slice(1).map((n, i) => `第${i + 1}轮 ${per(n)}`).join('，')}\n  - 按本轮座次（从起始玩家起）：${r.noDraw.seat.map(per).join(' / ')}`);
  console.log(`- 首轮座次胜率：${r.seatWins.map((w) => pct(w / r.games)).join(' / ')}`);
  console.log(`- 人均种植 ${(r.planted / seats).toFixed(1)} 张，剩余手牌 ${(r.hand / seats).toFixed(1)} 张`);
}
