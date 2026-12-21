import { expect, test } from 'vitest';
import { createRuleset, legalActions, nextInt, sameAction, seedToState, viewFor, type Action, type GameState } from '../src/engine/index.ts';
import { rulebook } from '../src/ui/rulebook.ts';
import { complete, pickable, toggle, tokensOf, type Selection } from '../src/ui/select.ts';
import { ME, Session, type GameSetup } from '../src/ui/session.ts';
import { groupOf } from '../src/ui/sheets.ts';
import { play, reveal, setup } from './helpers.ts';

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

test('规则书写全了所有卡牌、技能和能力，且数值随配置变化', () => {
  const rs = createRuleset();
  const html = rulebook(rs);
  for (const x of [...Object.values(rs.plants), ...Object.values(rs.events)]) expect(html).toContain(x.zh);
  for (const p of Object.values(rs.parks)) for (const t of [p.name, p.ability, p.when]) expect(html).toContain(t);
  for (const m of Object.values(rs.abilities.milestones)) expect(html).toContain(m.zh);
  expect(html).not.toMatch(/undefined|NaN|\[object|电脑|网页/);
  expect(rulebook(createRuleset({ config: { milestone_points: 7 } }))).toContain('立即得7分');
});
