import { expect, test } from 'vitest';
import { ATTRIBUTES, createRuleset, legalActions, nextInt, sameAction, seedToState, viewFor, type Action, type GameState } from '../src/engine/index.ts';
import { rulebook } from '../src/ui/rulebook.ts';
import { complete, pickable, toggle, tokensOf, type Selection } from '../src/ui/select.ts';
import { ME, Session, type GameSetup } from '../src/ui/session.ts';
import { askMore, goalsDone, hints, morePlants, plantPreview } from '../src/ui/hints.ts';
import { groupOf, logSheet, stormSheet } from '../src/ui/sheets.ts';
import { tipText, eventTodo } from '../src/ui/text.ts';
import { states } from '../src/ui/render.ts';
import { BUILD, CURRENT, VERSIONS, versionList } from '../src/ui/versions.ts';
import { play, resolve, reveal, setup } from './helpers.ts';

const base: GameSetup = { playerCount: 4, seed: 'x', park: 'cave', style: 'full' };

function finish(s: Session, choose: (legal: Action[], i: number) => Action, stop = Infinity): void {
  for (let i = 0; i < stop && !s.over; i++) {
    if (i > 5000) throw new Error('对局没有结束');
    if (s.step() !== 'idle') continue;
    s.apply(choose(s.legal, i));
  }
}

test('逐张点选可以到达每一个合法动作，且不会选出别的动作', () => {
  const o = { parks: ['forlanini', 'nord', 'stella'], planted: [['salice', 'ontano', 'cedro'], ['tiglio'], ['acero']], nursery: ['salice', 'carpino', 'betulla'], milestones: [{ acqua: 'ability' as const }], discard: ['platano'] };
  const trade = setup({ ...o, hands: [['ginkgo', 'cedro', 'robinia'], ['farnia'], ['olmo']] });
  const skills = ['ginkgo', 'robinia', 'ontano', 'carpino'].map((id) => reveal(setup({ ...o, hands: [[id, 'cedro', 'farnia']], nursery: ['salice', 'olmo', 'betulla'] }), { 0: [`${id}#1:skill`] }).state);
  const groups = (s: GameState): Action[][] => {
    const by = new Map<string, Action[]>();
    for (const a of legalActions(s, 0)) if (tokensOf(a).length) by.set(a.type, [...(by.get(a.type) ?? []), a]);
    return [...by.values()];
  };
  let checked = 0;
  const offered = play(trade, [0, { type: 'call', give: 'ginkgo#1', want: 'bosco' }], [1, { type: 'call_answer', give: 'farnia#1' }], [2, { type: 'call_answer', give: 'olmo#1' }]).state;
  for (const s of [trade, offered, ...skills.map((x) => (x.pending?.type === 'skill' ? x : trade))]) for (const options of groups(s)) for (const a of options) {
    let sel: Selection = { options, picks: [] };
    for (const t of tokensOf(a)) {
      expect(pickable(sel).has(t)).toBe(true);
      sel = toggle(sel, t, (x) => groupOf(viewFor(s, 0), x));
    }
    expect(sameAction(complete(sel)!, a), JSON.stringify([a, sel.picks])).toBe(true);
    checked++;
  }
  expect(checked).toBeGreaterThan(60);
});

test('改选同组的牌会替换，而不是选不中', () => {
  const s = setup({ parks: ['cave', 'nord', 'stella'], hands: [['ginkgo', 'cedro']], nursery: ['salice', 'carpino', 'betulla'] });
  const options = legalActions(s, 0).filter((a) => a.type === 'exchange');
  const g = (x: string) => groupOf(viewFor(s, 0), x);
  let sel: Selection = { options, picks: [] };
  for (const t of ['ginkgo#1', 'cedro#1', 'salice#1', 'betulla#1']) sel = toggle(sel, t, g);
  expect(complete(sel)).toEqual({ type: 'exchange', give: ['cedro#1'], take: ['betulla#1'] });
});

test('读档后局面和电脑走法与原局一致；所选公园归真人', () => {
  const nth = (legal: Action[], i: number) => legal[(i * 5) % legal.length]!;
  const a = new Session(base);
  expect(a.view.players[ME]!.park).toBe('cave');
  finish(a, nth, 60);
  const saved = JSON.parse(JSON.stringify(a.saved));
  const b = new Session(saved.setup, saved.log);
  expect(b.view).toEqual(a.view);
  const last = (legal: Action[]) => legal.at(-1)!;
  finish(a, last);
  finish(b, last);
  expect(b.log).toEqual(a.log);
});

test('轮到真人时电脑都等着；每轮每人至多喊价一次', () => {
  for (let seed = 0; seed < 12; seed++) {
    const s = new Session({ ...base, playerCount: 6, seed: `t${seed}` });
    const calls = new Set<string>();
    finish(s, (legal) => {
      const v = s.view;
      if (v.phase === 'trade') expect(v.waiting).toEqual([ME]);
      return legal.find((a) => a.type === 'call_answer' && a.give === null) ?? legal.find((a) => a.type === 'trade_done' || a.type === 'ready') ?? legal[0]!;
    });
    let ends = 0;
    for (const e of s.log) {
      if (e.action.type === 'trade_done') ends++;
      if (e.action.type !== 'call') continue;
      const key = `${Math.floor(ends / 6)}:${e.player}`;
      expect(calls.has(key)).toBe(false);
      calls.add(key);
    }
    expect(calls.size).toBeGreaterThan(0);
  }
});

test('播报不泄露他人的牌，也没有漏写的内容', () => {
  for (const seed of ['a', 'b', 'c', 'd']) {
    const s = new Session({ ...base, playerCount: 6, seed });
    const rng = { rng: seedToState(seed) };
    finish(s, (legal) => legal[nextInt(rng, legal.length)]!);
    expect(s.result!.winners.length).toBeGreaterThan(0);
    const texts = s.messages.map((m) => m.text);
    expect(texts.filter((m) => /undefined|null|\[object/.test(m))).toEqual([]);
    for (const m of texts.filter((x) => x.includes('成交：') && !x.includes('你'))) expect(m).toMatch(/换一张没有公开的牌$/);
    for (const m of texts.filter((x) => x.includes('抽到') && !x.includes('没有抽到'))) expect(m).toMatch(/^你/);
    for (const m of texts.filter((x) => x.includes('扣下一张'))) expect(m).toMatch(/(横放扣下一张，准备种植|竖放扣下一张，准备用技能)$/);
  }
}, 30_000);

test('本局记录写明自己的公园和种子，终局后附得分', () => {
  const s = new Session({ ...base, seed: 'a<b', park: 'boscoincitta' });
  const text = () => logSheet(s.view, s.messages, s.result, s.setup.seed).body;
  expect(text()).toContain('你是 Boscoincittà</b>（社区造林），目标：森林、先锋');
  expect(text()).toContain('种子 a&#60;b');
  expect(text()).not.toContain('最终得分');
  finish(s, (legal) => legal.at(-1)!);
  expect(text()).toContain('最终得分');
});

test('规则书写全了所有卡牌、技能和能力，且数值随配置变化', () => {
  const rs = createRuleset();
  const html = rulebook(rs);
  for (const x of [...Object.values(rs.plants), ...Object.values(rs.events)]) expect(html).toContain(x.zh);
  for (const p of Object.values(rs.parks)) for (const t of [p.name, p.ability, p.when]) expect(html).toContain(t);
  for (const m of Object.values(rs.abilities.milestones)) expect(html).toContain(m.zh);
  expect(html).toContain('刺槐5张；');
  for (const t of ['该属性至少3个', '该属性至少4个', '2个得1分，3个及以上得3分', '只付1份代价', '<b>14</b>']) expect(html).toContain(t);
  expect(html).not.toMatch(/undefined|NaN|\[object|电脑|网页/);
  expect(rulebook(createRuleset({ config: { milestone_points: 7 } }))).toContain('立即得7分');
});

test('得分提示：最多三条，只说眼前的事实；种植预览写出目标变化', () => {
  const s = setup({
    parks: ['nord', 'sempione', 'stella', 'cave'], event: 'ondata_di_calore', hands: [['olmo'], ['farnia'], [], []],
    planted: [['farnia', 'frassino', 'taxodio', 'salice'], ['platano', 'cedro'], [], []], milestones: [{ bosco: 'points' }, { acqua: 'points' }, {}, {}],
  });
  const v = viewFor(s, 0);
  expect(hints(v)).toEqual(['本轮比遮荫：你有0个，对手中最多的是2个', '森林再加1个，目标分从1分升到3分', '水岸已够拿里程碑能力，再加1个可拿2分，还剩1个名额']);
  expect(plantPreview(v, 'olmo#1')).toBe('植物＋1分，森林2→3（目标＋2分），栖息2→3（目标＋2分）');
  // 对手的手牌怎么变，提示都一样
  const t = structuredClone(s);
  t.players[1]!.hand = [t.deck.pop()!];
  expect(hints(viewFor(t, 0))).toEqual(hints(v));
  expect(goalsDone(v)).toBe(false);
  const full = setup({ parks: ['nord', 'sempione', 'stella'], planted: [['farnia', 'farnia', 'olmo', 'olmo'], [], []] });
  expect(goalsDone(viewFor(full, 0))).toBe(true);
});

test('名额已满：不再提示争取，面板标出“满”', () => {
  const s = setup({ parks: ['nord', 'sempione', 'stella'], planted: [['salice', 'taxodio'], ['ontano', 'pioppo_bianco', 'salice'], []], milestones: [{}, {}, {}] });
  expect(hints(viewFor(s, 0)).join()).toContain('水岸再加1个可拿里程碑能力');
  expect(states(viewFor(s, 0), 0, true)).not.toContain('名额已满');
  s.players[1]!.milestones = { acqua: 'points' };
  expect(hints(viewFor(s, 0)).join()).not.toContain('水岸');
  expect(states(viewFor(s, 0), 0, true)).toContain('名额已满');
});

test('版本清单：首条是当前版本，每版都写了更新内容', () => {
  expect(CURRENT).toBe(VERSIONS[0]);
  for (const v of VERSIONS) expect(v.rules.length + v.app.length, v.id).toBeGreaterThan(0);
  const html = versionList();
  for (const t of [...VERSIONS.map((v) => v.id), BUILD]) expect(html).toContain(t);
});

test('城市造林日：只扣一张就确认时要问；没有更多手牌时不问；平时不问', () => {
  const after = (event: string, hand: string[], n: number) => {
    let s = setup({ parks: ['nord', 'sempione', 'stella'], event, phase: 'commit', hands: [hand, ['cedro'], ['ginkgo']] });
    for (const c of hand.slice(0, n)) s = play(s, [0, { type: 'place', card: `${c}#1`, use: 'plant' }]).state;
    return viewFor(s, 0);
  };
  const v = after('forestazione', ['olmo', 'tiglio', 'acero'], 1);
  expect([askMore(v), morePlants(v)]).toEqual([true, 1]);
  expect(askMore(after('forestazione', ['olmo', 'tiglio', 'acero'], 2))).toBe(false);
  expect(askMore(after('forestazione', ['olmo'], 1))).toBe(false);
  expect(askMore(after('topi', ['olmo', 'tiglio'], 1))).toBe(false);
});

test('每种事件都写了这轮要做什么', () => {
  for (const e of Object.values(createRuleset().events)) expect(eventTodo(e.effect)).toMatch(/^[^{]{8,}。$/);
});

test('暴风雨弹层列出付法和付完后的手牌、积分；每个图标都有一句话说明', () => {
  const s = resolve(setup({ parks: ['cave', 'nord', 'stella'], event: 'temporale', hands: [['olmo', 'farnia', 'cedro'], [], []] })).state;
  s.players[0]!.eventPoints = 1;
  const html = stormSheet(viewFor(s, 0), [2, 1, 0], { label: '', act: 'do|9' }).body;
  for (const t of ['弃2张手牌', '手牌 3→1张　事件积分 1→1分', '弃1张手牌，扣1分', '手牌 3→2张　事件积分 1→0分', '扣2分', '手牌 3→3张　事件积分 1→-1分', '用专属技能免除全部代价']) expect(html).toContain(t);
  // 浓荫庇护生效：只付1份
  const t = resolve(setup({ parks: ['cave', 'nord', 'stella'], event: 'temporale', hands: [['olmo'], [], []], planted: [['acero', 'tiglio', 'ginkgo'], [], []], milestones: [{ ombra: 'ability' }] })).state;
  const less = stormSheet(viewFor(t, 0), [1, 0], null).body;
  for (const x of ['要付1份代价', '弃1张手牌</b>', '扣1分</b>']) expect(less).toContain(x);
  const rs = createRuleset();
  expect(tipText(rs, 'attr', 'pioniere')).toBe('先锋能力“快速恢复”：用完技能后，可以不再种树，改为抽1张牌');
  for (const a of ATTRIBUTES) expect(tipText(rs, 'attr', a)).not.toMatch(/undefined|\{/);
});
