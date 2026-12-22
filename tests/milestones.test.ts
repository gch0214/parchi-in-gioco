import { expect, test } from 'vitest';
import { createRuleset, legalActions, milestoneStatus, slotsLeft, waitingFor, type Attribute, type GameState, type MilestoneChoice } from '../src/engine/index.ts';
import { advance, kinds, play, resolve, reveal, setup, type Setup, type Step } from './helpers.ts';

const base = ['cave', 'sempione', 'portello'];
const four = [...base, 'stella'];
const status = (s: GameState, p: number, a: Attribute) => milestoneStatus(s.ruleset, s.players[p]!, a);
const claim = (p: number, attribute: Attribute, choice: MilestoneChoice): Step => [p, { type: 'milestone', attribute, choice }];
const pass = (p: number): Step => [p, { type: 'milestone_pass' }];
const stage = (o: Setup) => reveal(setup(o), {});

test('拿能力至少3个，拿分至少4个；始终可以不占；每轮最多一个', () => {
  const s = stage({ parks: base, planted: [['farnia', 'olmo', 'carpino', 'frassino', 'robinia'], ['cedro'], []] }).state;
  expect([s.phase, waitingFor(s)]).toEqual(['milestone', [0]]);
  expect(legalActions(s, 0)).toEqual([
    { type: 'milestone', attribute: 'bosco', choice: 'ability' }, { type: 'milestone', attribute: 'bosco', choice: 'points' },
    { type: 'milestone', attribute: 'habitat', choice: 'ability' }, { type: 'milestone_pass' }]);
  const one = play(s, claim(0, 'bosco', 'points')).state;
  expect(one.players[0]!.milestonePoints).toBe(2);
  expect([one.pending, one.next]).toEqual([null, 'event']);
  expect(play(s, pass(0)).state.players[0]!.milestones).toEqual({}); // 放弃不保留名额
  const two = stage({ ruleset: createRuleset({ config: { milestones_per_round: 2 } }), parks: base, planted: [['farnia', 'olmo', 'robinia', 'acero'], [], []] }).state;
  expect(kinds(play(two, claim(0, 'bosco', 'ability')).state)).toEqual(['milestone_ability', 'milestone_pass']);
});

test('同一属性不能占领两次', () => {
  const s = stage({ parks: four, planted: [['farnia', 'olmo', 'frassino', 'robinia'], [], [], []], milestones: [{ bosco: 'ability' }] }).state;
  expect(legalActions(s, 0)).toEqual([{ type: 'milestone', attribute: 'habitat', choice: 'ability' }, { type: 'milestone_pass' }]);
});

test('按座位顺序占领，最后一个名额归先选的玩家；名额用完后其他人不能再占', () => {
  const planted = [['farnia', 'pino_nero', 'acero'], ['carpino', 'acero', 'frassino'], ['farnia', 'pino_nero', 'acero'], []];
  const s3 = stage({ parks: base, start: 1, planted: planted.slice(0, 3) });
  expect(waitingFor(s3.state)).toEqual([1]);
  const got = play(s3.state, claim(1, 'bosco', 'ability'));
  expect(slotsLeft(got.state.ruleset, got.state.players, 'bosco')).toBe(0);
  expect(got.state.next).toBe('event'); // 2号、0号都只有森林够格，直接跳过
  expect(got.events.filter((e) => e.type === 'milestone_missed').map((e) => e.type === 'milestone_missed' && e.player)).toEqual([2, 0]);

  const s4 = stage({ parks: four, planted }).state; // 4人局有两个名额
  const end = play(s4, claim(0, 'bosco', 'ability'), claim(1, 'bosco', 'ability')).state;
  expect([slotsLeft(end.ruleset, end.players, 'bosco'), end.next]).toEqual([0, 'event']);
  expect(waitingFor(play(s4, claim(0, 'bosco', 'ability'), pass(1)).state)).toEqual([2]);
});

test('名额占用后不释放；分数永久保留；能力随数量暂停和恢复', () => {
  const s = setup({ parks: base, hands: [[], ['robinia']], planted: [['farnia', 'olmo', 'tiglio'], ['cedro'], []], milestones: [{ bosco: 'points', habitat: 'ability' }] });
  s.players[0]!.milestonePoints = 2;
  expect(status(s, 0, 'habitat')).toBe('active');
  const t = play(reveal(s, { 1: ['robinia#1:skill'] }).state,
    [1, { type: 'skill', skill: 'trapianto', own: 'cedro#1', target: 0, theirs: 'farnia#1' }], [0, { type: 'respond', with: 'pass' }]).state;
  expect([status(t, 0, 'habitat'), status(t, 0, 'bosco'), t.players[0]!.milestonePoints]).toEqual(['paused', 'points', 2]);
  expect(slotsLeft(t.ruleset, t.players, 'habitat')).toBe(0);
  const back = structuredClone(t);
  back.players[0]!.planted.push('robinia#2');
  expect(status(back, 0, 'habitat')).toBe('active');
});

test('移栽使人达标不打断结算，等到里程碑阶段再占', () => {
  const s = setup({ parks: base, hands: [['robinia']], planted: [['farnia'], ['cedro', 'olmo', 'acero'], []] });
  const end = play(reveal(s, { 0: ['robinia#1:skill'] }).state,
    [0, { type: 'skill', skill: 'trapianto', own: 'farnia#1', target: 1, theirs: 'cedro#1' }], [1, { type: 'respond', with: 'pass' }]).state;
  expect([end.phase, waitingFor(end), kinds(end, 1)]).toEqual(['milestone', [1], ['milestone_ability', 'milestone_pass']]);
});

test('里程碑可整体关闭；无人够格时直接结算事件', () => {
  const ruleset = createRuleset({ config: { milestone_enabled: false } });
  expect(stage({ ruleset, parks: base, planted: [['olmo', 'farnia', 'tiglio'], [], []] }).state.next).toBe('event');
  expect(stage({ parks: base, planted: [['olmo', 'farnia'], [], []] }).state.next).toBe('event');
});

// ---------- 六项能力 ----------

test('林下更新：所有人抽完牌后多抽一张，再弃一张，之后才交易', () => {
  const s = setup({ parks: base, hands: [['farnia'], ['tiglio'], []], planted: [[], ['acero', 'pino_nero', 'carpino'], []], milestones: [{}, { bosco: 'ability' }, {}] });
  s.next = 'round';
  const r = advance(s);
  expect(waitingFor(r.state)).toEqual([1]);
  expect(r.state.players.map((p) => p.hand.length)).toEqual([2, 3, 1]);
  expect(kinds(r.state, 1)).toEqual(['discard']);
  expect(r.events).toContainEqual({ type: 'perk', player: 1, attribute: 'bosco' });
  const end = play(r.state, [1, { type: 'discard', cards: ['tiglio#1'] }]).state;
  expect([end.players[1]!.hand.length, end.phase]).toEqual([2, 'trade']);
});

test('水系连通：苗圃交换最多两张，暂停时恢复为一张', () => {
  const o = { parks: base, hands: [['farnia', 'olmo', 'tiglio']], nursery: ['platano', 'cedro', 'acero'], milestones: [{ acqua: 'ability' as const }] };
  const sizes = (s: GameState) => Math.max(...legalActions(s, 0).flatMap((a) => (a.type === 'exchange' ? [a.give.length] : [])));
  expect(sizes(setup({ ...o, planted: [['salice', 'ontano', 'taxodio'], [], []] }))).toBe(2);
  expect(sizes(setup({ ...o, planted: [['salice', 'ontano'], [], []] }))).toBe(1);
});

test('浓荫庇护：生效时整座公园都不能被移栽，暂停时都可以；没有目标时移栽不能竖放', () => {
  const targets = (planted: string[]) => {
    const s = setup({ parks: base, hands: [['robinia']], planted: [['farnia'], planted, ['cedro']], milestones: [{}, { ombra: 'ability' }, {}] });
    return legalActions(reveal(s, { 0: ['robinia#1:skill'] }).state, 0).flatMap((a) => (a.type === 'skill' && a.skill === 'trapianto' ? [a.theirs] : []));
  };
  expect(targets(['acero', 'tiglio', 'ginkgo', 'olmo'])).toEqual(['cedro#1']);
  expect(targets(['acero', 'tiglio', 'olmo'])).toEqual(['acero#1', 'tiglio#1', 'olmo#1', 'cedro#1']);

  const o = { parks: base, hands: [['robinia']], phase: 'commit' as const, milestones: [{}, { ombra: 'ability' as const }, {}] };
  const uses = (planted: string[][]) => legalActions(setup({ ...o, planted }), 0).flatMap((a) => (a.type === 'place' ? [a.use] : []));
  expect(uses([['farnia'], ['acero', 'tiglio', 'ginkgo'], []])).toEqual(['plant']);
  expect(uses([[], ['acero'], ['cedro']])).toEqual(['plant']);
  expect(uses([['farnia'], ['acero', 'tiglio', 'ginkgo'], ['cedro']])).toEqual(['plant', 'skill']);
  // 扣下之后失去所有目标：弃掉，没有效果
  const lost = reveal(setup({ ...o, planted: [['farnia'], ['acero', 'tiglio', 'ginkgo'], []] }), { 0: ['robinia#1:skill'] });
  expect(lost.events).toContainEqual({ type: 'skill_failed', player: 0, skill: 'trapianto', card: 'robinia#1', reason: 'no_target' });
  expect(lost.state.discard).toEqual(['robinia#1']);
});

test('城市名片：每轮可成交两次，但只能喊价一次', () => {
  const s = setup({ parks: base, hands: [['farnia', 'olmo'], ['tiglio', 'cedro'], ['acero', 'salice']], planted: [['platano', 'betulla', 'ciliegio'], [], []], milestones: [{ ornamento: 'ability' }, {}, {}] });
  const one = play(s, [0, { type: 'call', give: 'farnia#1', want: 'ombra' }], [1, { type: 'call_answer', give: 'tiglio#1' }], [2, { type: 'call_answer', give: null }], [0, { type: 'call_choose', player: 1 }]).state;
  expect(kinds(one)).not.toContain('call');
  const r = play(one, [0, { type: 'trade_done' }], [1, { type: 'trade_done' }], [2, { type: 'call', give: 'acero#1', want: 'bosco' }], [0, { type: 'call_answer', give: 'olmo#1' }], [2, { type: 'call_choose', player: 0 }]);
  expect(r.events).toContainEqual({ type: 'perk', player: 0, attribute: 'ornamento' });
  expect(r.state.players[0]!.trades).toBe(2);
});

const pio = { pioniere: 'ability' as const };
const pioneers = { parks: ['sempione', 'portello', 'forlanini'], planted: [['betulla', 'ontano', 'ginkgo'], ['pioppo_bianco', 'pino_nero'], []], milestones: [pio, pio, {}] };
const drew = (r: { events: { type: string }[] }) => r.events.filter((e) => e.type === 'drew').length;

test('快速恢复：用完技能后，再种一棵和抽一张牌只能选一样', () => {
  const s = reveal(setup({ ...pioneers, hands: [['tiglio', 'olmo'], ['cedro']], nursery: ['acero'] }), { 0: ['tiglio#1:skill'] }).state;
  const mid = play(s, [0, { type: 'skill', skill: 'propagazione', take: 'acero#1' }]);
  expect([drew(mid), legalActions(mid.state, 0)]).toEqual([0, [{ type: 'plant', card: 'olmo#1' }, { type: 'skill_draw' }, { type: 'skip_plant' }]]);
  const plant = play(mid.state, [0, { type: 'plant', card: 'olmo#1' }]);
  expect([drew(plant), plant.state.players[0]!.hand.length, plant.state.players[0]!.planted.length, plant.state.phase]).toEqual([0, 0, 5, 'milestone']);
  const draw = play(mid.state, [0, { type: 'skill_draw' }]);
  expect([drew(draw), draw.state.players[0]!.hand.length, draw.state.players[0]!.planted.length, draw.state.phase]).toEqual([1, 2, 4, 'milestone']);
  expect(draw.events).toContainEqual({ type: 'perk', player: 0, attribute: 'pioniere' });
});

test('快速恢复：没有手牌也能抽；资源调配可改为抽牌；打出庇护不触发；主动放弃的不能抽', () => {
  const empty = play(reveal(setup({ ...pioneers, hands: [['tiglio']], nursery: ['acero'] }), { 0: ['tiglio#1:skill'] }).state, [0, { type: 'skill', skill: 'propagazione', take: 'acero#1' }]).state;
  expect(kinds(empty, 0)).toEqual(['skill_draw', 'skip_plant']);

  const swap = play(reveal(setup({ ...pioneers, hands: [['cedro', 'olmo']], nursery: ['acero'] }), { 0: ['cedro#1:skill'] }).state, [0, { type: 'skill', skill: 'scambio', give: [], take: [] }]).state;
  expect(kinds(swap, 0)).toEqual(['plant', 'skill_draw']);
  expect(play(swap, [0, { type: 'skill_draw' }]).state.players[0]!.hand).toHaveLength(2);

  const s = reveal(setup({ ...pioneers, hands: [['robinia'], ['platano']] }), { 0: ['robinia#1:skill'] }).state;
  const r = play(s, [0, { type: 'skill', skill: 'trapianto', own: 'betulla#1', target: 1, theirs: 'pino_nero#1' }], [1, { type: 'respond', with: 'protezione', card: 'platano#1' }]);
  expect([drew(r), r.events.some((e) => e.type === 'perk'), r.state.pending]).toEqual([1, false, { type: 'after_skill', player: 0, draw: 1 }]); // 抽的一张来自庇护，不是先锋能力；移栽者被抵消，仍可二选一
  expect(play(s, [0, { type: 'skip_skill' }]).state.phase).toBe('milestone');
});

test('生物走廊：占领当轮就生效；实际为0时不得分；不影响目标', () => {
  const now = stage({ parks: base, event: 'fashion_week', planted: [['ciliegio', 'farnia', 'olmo'], ['cedro'], []] }).state;
  const end = advance(play(now, claim(0, 'habitat', 'ability')).state).state;
  expect(end.players.map((p) => p.eventPoints)).toEqual([2, 0, 0]);

  const m = [{ habitat: 'ability' as const }, {}, {}];
  const pts = (planted: string[][], event: string) => resolve(setup({ parks: base, event, planted, milestones: m })).state.players.map((p) => p.eventPoints);
  expect(pts([['ciliegio', 'farnia', 'olmo'], ['cedro', 'platano'], []], 'fashion_week')).toEqual([2, 2, 0]);
  expect(pts([['farnia', 'olmo', 'tiglio'], ['cedro'], []], 'fashion_week')).toEqual([0, 2, 0]);
  expect(pts([['farnia', 'olmo', 'farnia'], ['cedro', 'ginkgo'], []], 'verso_il_parco')).toEqual([2, 2, 0]);
  expect(pts([['ciliegio', 'farnia'], ['cedro', 'platano'], []], 'fashion_week')).toEqual([0, 2, 0]); // 暂停
});
