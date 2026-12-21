import { expect, test } from 'vitest';
import { applyAction, currentActor, legalActions, newGame, redactEvent, viewFor } from '../src/engine/index.ts';
import { allCards, kinds, opened, play, settle, setup } from './helpers.ts';

test('准备：开局秘密选一张种下，同时亮出，之后才翻苗圃', () => {
  for (const n of [3, 4, 5, 6]) {
    let s = newGame({ playerCount: n, seed: n }).state;
    expect(new Set(s.players.map((p) => p.park)).size).toBe(n);
    expect(allCards(s)).toHaveLength(54);
    for (let i = 0; i < n; i++) {
      expect(currentActor(s)).toBe(i);
      expect(s.nursery).toEqual([]);
      expect(s.players.every((p) => p.hand.length === 3 && p.planted.length === 0)).toBe(true);
      if (i > 0) {
        const p = viewFor(s, i).pending;
        expect(p?.type === 'opening' && p.chosen.every((c) => c === null)).toBe(true);
      }
      s = applyAction(s, legalActions(s)[1]!).state;
    }
    expect(s.players.every((p) => p.planted.length === 1)).toBe(true);
    expect(s.nursery).toHaveLength(3);
    expect(s.eventDeck).toHaveLength(4);
    expect([s.round, allCards(s).length]).toEqual([1, 54]);
  }
  expect(() => newGame({ playerCount: 2, seed: 1 })).toThrow();
  expect(() => newGame({ playerCount: 7, seed: 1 })).toThrow();
});

test('苗圃交换每回合一次，且须在种植之前；非法动作被拒绝', () => {
  const s = setup({ hands: [['farnia', 'olmo', 'tiglio']], nursery: ['salice', 'cedro', 'acero'] });
  const { state } = play(s, { type: 'exchange', give: ['farnia#1'], take: ['salice#1'] });
  expect(state.nursery).toContain('farnia#1');
  expect(state.players[0]!.hand).toContain('salice#1');
  expect(kinds(state)).not.toContain('exchange');
  expect(() => applyAction(state, { type: 'end_turn' })).toThrow('非法动作');

  const planted = play(s, { type: 'ability', ability: 'extra_plant' }, { type: 'plant', card: 'farnia#1' }).state;
  expect(kinds(planted)).not.toContain('exchange');
});

test('市政施工只禁止苗圃交换，不影响植物技能和专属技能', () => {
  const s = setup({
    parks: ['forlanini', 'nord', 'stella'], event: 'lavori_pubblici',
    hands: [['farnia', 'ginkgo', 'olmo']], nursery: ['salice', 'cedro', 'acero'],
  });
  expect(kinds(s)).not.toContain('exchange');
  expect(kinds(s)).toEqual(expect.arrayContaining(['propagazione', 'scambio', 'ability']));
});

test('城市造林日：可多种一张，也可种一张再发动技能，但不能发动两次技能', () => {
  const s = setup({
    parks: ['cave', 'nord', 'stella'], event: 'forestazione',
    hands: [['farnia', 'tiglio', 'olmo', 'carpino']], nursery: ['salice', 'cedro', 'acero'],
  });
  const one = play(s, { type: 'plant', card: 'olmo#1' }).state;
  expect(kinds(one)).toEqual(expect.arrayContaining(['plant', 'propagazione', 'end_turn']));
  const two = settle(play(one, { type: 'plant', card: 'tiglio#1' }).state);
  expect(two.players[0]!.planted).toHaveLength(2);
  expect(currentActor(two)).toBe(1);
  const skillFirst = play(s, { type: 'skill', skill: 'propagazione', card: 'farnia#1', take: 'salice#1' }).state;
  expect(kinds(skillFirst).sort()).toEqual(['end_turn', 'plant']);
});

test('育苗：取苗圃牌种下，立即补牌，技能牌进弃牌堆', () => {
  const s = setup({ parks: ['cave', 'nord', 'stella'], hands: [['farnia']], nursery: ['salice', 'cedro', 'acero'], deckTop: ['ontano'] });
  const { state } = play(s, { type: 'skill', skill: 'propagazione', card: 'farnia#1', take: 'salice#1' });
  expect(state.players[0]!.planted).toEqual(['salice#1']);
  expect(state.discard).toEqual(['farnia#1']);
  expect(state.nursery).toEqual(['cedro#1', 'acero#1', 'ontano#1']);
});

test('再生：从弃牌堆种下，不能选刚弃掉的这张', () => {
  const s = setup({ parks: ['cave', 'nord', 'stella'], hands: [['ontano']], discard: ['farnia'] });
  const opts = legalActions(s).filter((a) => a.type === 'skill');
  expect(opts).toEqual([{ type: 'skill', skill: 'rigenerazione', card: 'ontano#1', take: 'farnia#1' }]);
  const { state } = play(s, opts[0]!);
  expect(state.players[0]!.planted).toEqual(['farnia#1']);
  expect(state.discard).toEqual(['ontano#1']);
  expect(kinds(setup({ parks: ['cave', 'nord', 'stella'], hands: [['ontano']] }))).toEqual(['plant']);
});

test('资源调配：最多换两张，然后必须种一张', () => {
  const s = setup({ parks: ['cave', 'nord', 'stella'], hands: [['ginkgo', 'farnia', 'olmo', 'tiglio']], nursery: ['salice', 'cedro', 'acero'] });
  const sizes = legalActions(s).flatMap((a) => (a.type === 'skill' && a.skill === 'scambio' ? [a.give.length] : []));
  expect(Math.max(...sizes)).toBe(2);
  const mid = play(s, { type: 'skill', skill: 'scambio', card: 'ginkgo#1', give: ['farnia#1', 'olmo#1'], take: ['salice#1', 'cedro#1'] }).state;
  expect(mid.nursery.toSorted()).toEqual(['acero#1', 'farnia#1', 'olmo#1']);
  expect(kinds(mid)).toEqual(['plant']);
  const end = play(mid, { type: 'plant', card: 'salice#1' }).state;
  expect(end.players[0]!.planted).toEqual(['salice#1']);
  expect(end.players[0]!.hand).toHaveLength(2);
  expect(currentActor(end)).toBe(1);
});

test('移栽：互换；一方没有植物时不能发动', () => {
  const s = setup({ parks: ['cave', 'nord', 'stella'], hands: [['robinia']], planted: [['farnia'], ['olmo'], []] });
  const opts = legalActions(s).filter((a) => a.type === 'skill');
  expect(opts).toHaveLength(1);
  const ask = play(s, opts[0]!).state;
  expect(currentActor(ask)).toBe(1);
  expect(kinds(ask)).toEqual(['respond_pass']); // 没有庇护也照样询问
  const done = play(ask, { type: 'respond', with: 'pass' }).state;
  expect(done.players[0]!.planted).toEqual(['olmo#1']);
  expect(done.players[1]!.planted).toEqual(['farnia#1']);
  expect(kinds(setup({ parks: ['cave', 'nord', 'stella'], hands: [['robinia']], planted: [[], ['olmo'], []] }))).toEqual(['plant']);
});

test('庇护在他人回合抵消移栽，两张牌都进弃牌堆', () => {
  const s = setup({ parks: ['sempione', 'nord', 'stella'], hands: [['robinia'], ['platano']], planted: [['farnia'], ['olmo'], []] });
  const { state, events } = play(s,
    { type: 'skill', skill: 'trapianto', card: 'robinia#1', own: 'farnia#1', target: 1, theirs: 'olmo#1' },
    { type: 'respond', with: 'protezione', card: 'platano#1' });
  expect(state.players.map((p) => p.planted)).toEqual([['farnia#1'], ['olmo#1'], []]);
  expect(state.discard).toEqual(['robinia#1', 'platano#1']);
  expect(events.map((e) => e.type)).toContain('blocked');
});

test('庇护不能在自己回合主动发动', () => {
  expect(kinds(setup({ parks: ['cave', 'nord', 'stella'], hands: [['platano', 'olmo']] }))).toEqual(['plant']);
});

test('牌堆用尽时重洗；两堆皆空时跳过抽牌和补牌', () => {
  const s = setup({ parks: ['cave', 'sempione', 'stella'], hands: [['olmo']], nursery: ['salice', 'cedro', 'acero'], discard: ['farnia', 'tiglio', 'carpino'], emptyDeck: true });
  const r = play(s, { type: 'plant', card: 'olmo#1' });
  expect(r.events.map((e) => e.type)).toContain('deck_reshuffled');
  expect(r.state.discard).toEqual([]);
  expect(r.state.deck).toHaveLength(2);
  expect(r.state.players[1]!.hand).toHaveLength(1);

  const empty = setup({ parks: ['cave', 'sempione', 'stella'], hands: [['olmo'], [], ['acero']], nursery: ['salice'], emptyDeck: true });
  const e = play(empty, { type: 'plant', card: 'olmo#1' }).state;
  expect(e.players[1]!.hand).toEqual([]); // 没抽到牌
  const took = play(e, { type: 'ability', ability: 'take_from_nursery', take: 'salice#1' }).state;
  expect(took.nursery).toEqual([]); // 无牌可补
  expect(kinds(took)).toEqual(['plant']);
});

test('交易：三步同意，每人每轮一次，失败不算完成', () => {
  let s = opened({ playerCount: 3, seed: 5 });
  const a = currentActor(s)!;
  const b = (a + 1) % 3;
  const give = s.players[a]!.hand[0]!;
  const get = s.players[b]!.hand[0]!;
  s = play(s, { type: 'trade_propose', to: b, give }).state;
  expect(currentActor(s)).toBe(b);
  const other = (a + 2) % 3;
  expect(viewFor(s, other).pending).toEqual({ type: 'trade_hidden', from: a, to: b });

  const failed = play(s, { type: 'trade_answer', give: null }).state;
  expect(failed.players.map((p) => p.trades)).toEqual([0, 0, 0]);
  expect(currentActor(failed)).toBe(b);
  const refused = play(s, { type: 'trade_answer', give: get }, { type: 'trade_confirm', accept: false }).state;
  expect(refused.players[a]!.hand).toContain(give);

  const done = play(s, { type: 'trade_answer', give: get }, { type: 'trade_confirm', accept: true }).state;
  expect(done.players[a]!.hand).toContain(get);
  expect(done.players[b]!.hand).toContain(give);
  // 只剩一人未交易，无人可换，直接进入行动阶段
  expect(done.phase).toBe('turn');
  expect(currentActor(done)).toBe(a);
});

test('玩家视角不含隐藏信息', () => {
  const s = opened({ playerCount: 4, seed: 9 });
  const { ruleset: _, ...view } = viewFor(s, 0);
  const text = JSON.stringify(view);
  for (const c of [...s.deck, ...s.players.slice(1).flatMap((p) => p.hand)]) expect(text).not.toContain(`"${c}"`);
  for (const e of s.eventDeck) expect(text).not.toContain(e);
  expect(redactEvent({ type: 'drew', player: 1, card: 'olmo#1', visibleTo: [1] }, 0)).toEqual({ type: 'drew', player: 1 });
});
