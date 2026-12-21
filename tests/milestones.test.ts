import { expect, test } from 'vitest';
import { applyAction, createRuleset, currentActor, legalActions, milestoneStatus, type Action, type Attribute, type GameState } from '../src/engine/index.ts';
import { kinds, play, resolve, setup } from './helpers.ts';

const base = ['cave', 'sempione', 'portello'];
const status = (s: GameState, p: number, a: Attribute) => milestoneStatus(s.ruleset, s.players[p]!, a);
const trap = (own: string, target: number, theirs: string): Action => ({ type: 'skill', skill: 'trapianto', card: 'robinia#1', own, target, theirs });

test('一张植物同时触发两个里程碑：两次选择都出现，顺序自定', () => {
  const s = setup({ parks: base, hands: [['farnia']], planted: [['olmo'], [], []] });
  const ask = play(s, { type: 'plant', card: 'farnia#1' }).state;
  expect(currentActor(ask)).toBe(0);
  expect(legalActions(ask)).toHaveLength(4);
  const one = play(ask, { type: 'milestone', attribute: 'habitat', choice: 'ability' }).state;
  expect(one.players[0]!.milestonePoints).toBe(0);
  expect(legalActions(one)).toEqual([
    { type: 'milestone', attribute: 'bosco', choice: 'points' }, { type: 'milestone', attribute: 'bosco', choice: 'ability' }]);
  const two = play(one, { type: 'milestone', attribute: 'bosco', choice: 'points' }).state;
  expect(two.players[0]!.milestonePoints).toBe(2);
  expect(currentActor(two)).toBe(1);
});

test('每种属性只触发一次；分数永久保留；能力随数量暂停和恢复', () => {
  let s = setup({
    parks: base, hands: [['robinia', 'olmo']], planted: [['farnia', 'olmo'], ['cedro'], []],
    milestones: [{ bosco: 'points', habitat: 'ability' }, {}, {}],
  });
  s.players[0]!.milestonePoints = 2;
  expect(status(s, 0, 'habitat')).toBe('active');
  s = play(s, trap('farnia#1', 1, 'cedro#1'), { type: 'respond', with: 'pass' }).state;
  expect(s.milestones).toEqual([]);
  expect(status(s, 0, 'habitat')).toBe('paused');
  expect(status(s, 0, 'bosco')).toBe('points');
  expect(s.players[0]!.milestonePoints).toBe(2);
  // 恢复到2个：能力自动恢复，不再询问
  const t = structuredClone(s);
  Object.assign(t, { cursor: 0, turn: { exchangeOpen: false, actionLeft: true, extraPlants: 0, acted: false } });
  const back = play(t, { type: 'plant', card: 'olmo#1' }).state;
  expect(back.milestones).toEqual([]);
  expect(status(back, 0, 'habitat')).toBe('active');
});

test('移栽使对方达标：对方在他人回合选择；双方都达标时行动者先选', () => {
  const s = setup({ parks: base, hands: [['robinia']], planted: [['farnia'], ['cedro', 'olmo'], []] });
  const ask = play(s, trap('farnia#1', 1, 'cedro#1'), { type: 'respond', with: 'pass' }).state;
  expect(currentActor(ask)).toBe(1);
  expect(ask.cursor).toBe(0); // 仍是玩家0的回合
  expect(ask.milestones.map((m) => m.attribute).sort()).toEqual(['bosco', 'habitat']);

  const both = setup({ parks: base, hands: [['robinia']], planted: [['farnia', 'platano'], ['cedro', 'olmo'], []] });
  const q = play(both, trap('farnia#1', 1, 'cedro#1'), { type: 'respond', with: 'pass' }).state.milestones;
  expect(q.map((m) => m.player)).toEqual([0, 0, 1, 1]);
});

test('里程碑可整体关闭', () => {

  const rs = createRuleset({ config: { milestone_enabled: false } });
  const off = play(setup({ ruleset: rs, parks: base, hands: [['farnia']], planted: [['olmo'], [], []] }), { type: 'plant', card: 'farnia#1' }).state;
  expect(off.milestones).toEqual([]);
});

// ---------- 六项能力 ----------

test('林下更新：下次抽牌起多抽一张，再弃一张', () => {
  const s = setup({ parks: base, hands: [['farnia'], ['tiglio']], planted: [['olmo'], ['acero', 'pino_nero'], []], milestones: [{}, { bosco: 'ability' }, {}] });
  const r = play(s, { type: 'plant', card: 'farnia#1' }, { type: 'milestone', attribute: 'bosco', choice: 'ability' }, { type: 'milestone', attribute: 'habitat', choice: 'points' });
  expect(currentActor(r.state)).toBe(1);
  expect(r.state.players[1]!.hand).toHaveLength(3);
  expect(kinds(r.state)).toEqual(['discard']);
  expect(r.events).toContainEqual({ type: 'perk', player: 1, attribute: 'bosco' });
  const end = play(r.state, { type: 'discard', cards: ['tiglio#1'] }).state;
  expect(end.players[1]!.hand).toHaveLength(2);
  expect(kinds(end)).toContain('plant');
});

test('水系连通：苗圃交换最多两张，暂停时恢复为一张', () => {
  const o = { parks: base, hands: [['farnia', 'olmo', 'tiglio']], nursery: ['platano', 'cedro', 'acero'], milestones: [{ acqua: 'ability' as const }] };
  const sizes = (s: GameState) => Math.max(...legalActions(s).flatMap((a) => (a.type === 'exchange' ? [a.give.length] : [])));
  expect(sizes(setup({ ...o, planted: [['salice', 'ontano'], [], []] }))).toBe(2);
  expect(sizes(setup({ ...o, planted: [['salice'], [], []] }))).toBe(1);
});

test('浓荫庇护：不能被移栽，不受暴风雨影响', () => {
  const o = { parks: base, planted: [['farnia'], ['acero', 'tiglio'], ['cedro']], milestones: [{}, { ombra: 'ability' as const }, {}] };
  const targets = legalActions(setup({ ...o, hands: [['robinia']] })).flatMap((a) => (a.type === 'skill' && a.skill === 'trapianto' ? [a.target] : []));
  expect(targets).toEqual([2]);
  const storm = resolve(setup({ ...o, event: 'temporale' }));
  expect(storm.events).toContainEqual({ type: 'perk', player: 1, attribute: 'ombra' });
  expect(storm.state.pending).toEqual({ type: 'storm', queue: [0, 2] });
});

test('城市名片：自己每轮可交易两次，对方仍受自己的上限限制', () => {
  let s = setup({ parks: base, hands: [['farnia', 'olmo'], ['tiglio', 'cedro'], ['acero', 'salice']], planted: [['platano', 'betulla'], [], []], milestones: [{ ornamento: 'ability' }, {}, {}] });
  Object.assign(s, { phase: 'trade', turn: null });
  const trade = (to: number, give: string, get: string): Action[] => [{ type: 'trade_propose', to, give }, { type: 'trade_answer', give: get }, { type: 'trade_confirm', accept: true }];
  s = play(s, ...trade(1, 'farnia#1', 'tiglio#1')).state;
  expect(currentActor(s)).toBe(0);
  expect(new Set(legalActions(s).flatMap((a) => (a.type === 'trade_propose' ? [a.to] : [])))).toEqual(new Set([2]));
  const r = play(s, ...trade(2, 'olmo#1', 'acero#1'));
  expect(r.events).toContainEqual({ type: 'perk', player: 0, attribute: 'ornamento' });
  expect(r.state.phase).toBe('turn');
});

test('快速恢复：技能结算后抽牌，庇护和被抵消的技能同样有效', () => {
  const m = { pioniere: 'ability' as const };
  const s = setup({
    parks: ['sempione', 'portello', 'forlanini'], hands: [['robinia'], ['platano']],
    planted: [['betulla', 'ontano'], ['pioppo_bianco', 'pino_nero'], []], milestones: [m, m, {}],
  });
  const r = play(s, trap('betulla#1', 1, 'pino_nero#1'), { type: 'respond', with: 'protezione', card: 'platano#1' });
  expect(r.events.filter((e) => e.type === 'perk')).toEqual([{ type: 'perk', player: 1, attribute: 'pioniere' }, { type: 'perk', player: 0, attribute: 'pioniere' }]);
  expect(r.state.players[0]!.hand).toHaveLength(1);

  // 由这次技能激活的能力立即可用
  const now = setup({ parks: ['cave', 'portello', 'forlanini'], hands: [['farnia']], planted: [['betulla'], [], []], nursery: ['ontano', 'cedro', 'acero'] });
  const got = play(now, { type: 'skill', skill: 'propagazione', card: 'farnia#1', take: 'ontano#1' }, { type: 'milestone', attribute: 'pioniere', choice: 'ability' }).state;
  expect(got.players[0]!.hand).toHaveLength(1);
});

test('生物走廊：比较时加1；实际为0时不得分；不影响目标', () => {
  const m = [{ habitat: 'ability' as const }, {}, {}];
  const pts = (planted: string[][], event: string) => resolve(setup({ parks: base, event, planted, milestones: m })).state.players.map((p) => p.eventPoints);
  // 观赏：玩家0有1个（＋1），玩家1有2个 → 并列
  expect(pts([['ciliegio', 'farnia'], ['cedro', 'platano'], []], 'fashion_week')).toEqual([2, 2, 0]);
  expect(pts([['farnia', 'olmo'], ['cedro'], []], 'fashion_week')).toEqual([0, 2, 0]);
  // 种类：2＋1 对 3
  expect(pts([['farnia', 'olmo'], ['cedro', 'ginkgo'], []], 'verso_il_parco')).toEqual([2, 2, 0]);
  // 能力暂停时不加
  expect(pts([['ciliegio'], ['cedro', 'platano'], []], 'fashion_week')).toEqual([0, 2, 0]);
});

test('有里程碑待选时，不能做别的动作', () => {
  const s = play(setup({ parks: base, hands: [['farnia', 'cedro']], planted: [['olmo'], [], []] }), { type: 'plant', card: 'farnia#1' }).state;
  expect(() => applyAction(s, { type: 'end_turn' })).toThrow('非法动作');
});
