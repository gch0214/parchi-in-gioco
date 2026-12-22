import { expect, test } from 'vitest';
import { applyAction, createRuleset, legalActions, newGame, redactEvent, SYSTEM, viewFor, waitingFor, type Action, type Attribute } from '../src/engine/index.ts';
import { advance, allCards, kinds, opened, play, reveal, setup, type Setup, type Step } from './helpers.ts';

const three = ['cave', 'nord', 'stella'];
const nursery = ['salice', 'cedro', 'acero'];

test('准备：开局秘密选一张种下，同时亮出，之后才翻苗圃和抽牌；开局不占里程碑', () => {
  for (const n of [3, 4, 5, 6]) {
    let s = newGame({ playerCount: n, seed: n }).state;
    expect(new Set(s.players.map((p) => p.park)).size).toBe(n);
    expect(allCards(s)).toHaveLength(66);
    for (let i = 0; i < n; i++) {
      expect(waitingFor(s)).toEqual([i]);
      expect(s.nursery).toEqual([]);
      expect(viewFor(s, i).startPlayer).toBeNull();
      if (i > 0) {
        const p = viewFor(s, i).pending;
        expect(p?.type === 'opening' && p.chosen.every((c) => c === null)).toBe(true);
      }
      s = applyAction(s, i, legalActions(s, i)[1]!).state;
    }
    expect(s.players.every((p) => p.planted.length === 1 && p.hand.length === 3)).toBe(true); // 剩2张，全员各抽1张
    expect(s.nursery).toHaveLength(3);
    expect(s.eventDeck).toHaveLength(5);
    expect([s.round, s.phase, allCards(s).length]).toEqual([1, 'trade', 66]);
    expect(waitingFor(s)).toEqual([s.startPlayer]);
  }
  expect(() => newGame({ playerCount: 2, seed: 1 })).toThrow();
  expect(() => newGame({ playerCount: 7, seed: 1 })).toThrow();
});

test('固定牌序：发牌、苗圃、事件和起始玩家都按指定', () => {
  const deck = ['farnia#1', 'olmo#1', 'cedro#1', 'farnia#2', 'olmo#2', 'cedro#2'];
  const s = newGame({ playerCount: 3, seed: 1, stacked: { deck, events: ['siccita', 'topi'], startPlayer: 2 } }).state;
  expect(s.players.map((p) => p.hand.slice(0, 2))).toEqual([['farnia#1', 'farnia#2'], ['olmo#1', 'olmo#2'], ['cedro#1', 'cedro#2']]);
  expect(s.eventDeck.toReversed().slice(0, 2)).toEqual(['siccita', 'topi']);
  expect([s.startPlayer, allCards(s).length, s.eventDeck.length]).toEqual([2, 66, 6]);
  expect(() => newGame({ playerCount: 3, seed: 1, stacked: { deck: ['x'] } })).toThrow('固定牌序');
});

test('苗圃交换每轮一次；市政施工时禁止，但专属技能不受影响', () => {
  const o = { parks: ['forlanini', 'nord', 'stella'], hands: [['farnia', 'olmo', 'tiglio']], nursery };
  const { state } = play(setup(o), [0, { type: 'exchange', give: ['farnia#1'], take: ['salice#1'] }]);
  expect(state.nursery).toContain('farnia#1');
  expect(state.players[0]!.hand).toContain('salice#1');
  expect(legalActions(state, 0).some((a) => a.type === 'exchange')).toBe(false);
  expect(() => applyAction(state, 0, { type: 'exchange', give: ['olmo#1'], take: ['cedro#1'] })).toThrow('非法动作');

  const works = setup({ ...o, event: 'lavori_pubblici' });
  expect(legalActions(works, 0).some((a) => a.type === 'exchange')).toBe(false);
  expect(legalActions(works, 0).some((a) => a.type === 'ability' && a.ability === 'exchange')).toBe(true);
});

const call = (player: number, give: string, want: Attribute): Step => [player, { type: 'call', give, want }];
const answer = (player: number, give: string | null): Step => [player, { type: 'call_answer', give }];
const choose = (player: number, who: number | null): Step => [player, { type: 'call_choose', player: who }];
const done = (player: number): Step => [player, { type: 'trade_done' }];

test('喊价：公开换出的牌和想要的属性；只能用带该属性的牌响应；没有合适牌的也会被问到', () => {
  const s = setup({ parks: three, hands: [['farnia', 'olmo'], ['tiglio', 'cedro', 'acero'], ['salice']] });
  const asked = play(s, call(0, 'farnia#1', 'ornamento'));
  expect(asked.events).toEqual([{ type: 'called', player: 0, give: 'farnia#1', want: 'ornamento' }]);
  expect(waitingFor(asked.state)).toEqual([1]);
  expect(legalActions(asked.state, 1).map((a) => a.type === 'call_answer' && a.give)).toEqual([null, 'cedro#1']);
  const next = play(asked.state, answer(1, null)).state;
  expect(legalActions(next, 2).map((a) => a.type === 'call_answer' && a.give)).toEqual([null, 'salice#1']);
  const none = play(setup({ parks: three, hands: [['farnia'], ['olmo'], ['salice']] }), call(0, 'farnia#1', 'ornamento')).state;
  expect(legalActions(none, 1)).toEqual([{ type: 'call_answer', give: null }]);
});

test('响应只有喊价者看得到，而且要等所有人答完', () => {
  const s = setup({ parks: three, hands: [['farnia'], ['cedro'], ['salice']] });
  const one = play(s, call(0, 'farnia#1', 'ornamento'), answer(1, 'cedro#1')).state;
  expect(JSON.stringify([viewFor(one, 0).pending, viewFor(one, 2).pending])).not.toContain('cedro');
  expect(viewFor(one, 1).pending).toMatchObject({ answers: [{ player: 1, give: 'cedro#1' }] });
  const both = play(one, answer(2, 'salice#1')).state;
  expect(waitingFor(both)).toEqual([0]);
  expect(viewFor(both, 0).pending).toMatchObject({ type: 'call_choice', answers: [{ player: 1, give: 'cedro#1' }, { player: 2, give: 'salice#1' }] });
  expect(JSON.stringify(viewFor(both, 1).pending)).not.toContain('salice');
  expect(legalActions(both, 0)).toEqual([null, 1, 2].map((player) => ({ type: 'call_choose', player })));
});

test('成交后立即交换，未成交的牌收回；旁人只知道换出的牌', () => {
  const s = setup({ parks: three, hands: [['farnia'], ['cedro'], ['salice']] });
  const r = play(s, call(0, 'farnia#1', 'ornamento'), answer(1, 'cedro#1'), answer(2, 'salice#1'), choose(0, 2));
  expect(r.state.players.map((p) => p.hand)).toEqual([['salice#1'], ['cedro#1'], ['farnia#1']]);
  expect(r.state.players.map((p) => p.trades)).toEqual([1, 0, 1]);
  const deal = r.events.find((e) => e.type === 'trade_done')!;
  expect(redactEvent(deal, 1)).toEqual({ type: 'trade_done', player: 0, to: 2, give: 'farnia#1' });
  expect(redactEvent(deal, 2)).toMatchObject({ get: 'salice#1' });
  expect(kinds(r.state)).not.toContain('call');
});

test('没有成交的喊价不占成交次数，但不能重新喊价，仍可响应别人', () => {
  const s = setup({ parks: three, hands: [['farnia'], ['cedro'], ['salice']] });
  const refused = play(s, call(0, 'farnia#1', 'ornamento'), answer(1, 'cedro#1'), answer(2, null), choose(0, null));
  expect(refused.events.at(-1)).toEqual({ type: 'call_failed', player: 0 });
  // 无人响应时直接结束，不必再选
  const silent = play(s, call(0, 'farnia#1', 'ornamento'), answer(1, null), answer(2, null)).state;
  for (const t of [refused.state, silent]) {
    expect(t.players.map((p) => [p.trades, p.hand.length])).toEqual([[0, 1], [0, 1], [0, 1]]);
    expect(kinds(t)).toEqual(['trade_done']);
    const later = play(t, done(0), call(1, 'cedro#1', 'bosco'), answer(2, null), answer(0, 'farnia#1'), choose(1, 0)).state;
    expect(later.players[0]!.hand).toEqual(['cedro#1']);
  }
});

test('响应成交也计入上限：之后不能再喊价或响应', () => {
  const s = setup({ parks: three, hands: [['farnia', 'olmo'], ['cedro', 'tiglio'], ['salice', 'acero']] });
  const t = play(s, call(0, 'farnia#1', 'ornamento'), answer(1, 'cedro#1'), answer(2, null), choose(0, 1), done(0)).state;
  expect(waitingFor(t)).toEqual([1]);
  expect(kinds(t, 1)).not.toContain('call');
  const last = play(t, done(1)).state;
  expect(kinds(last, 2)).not.toContain('call'); // 其他人都已到上限
});

test('按座位轮流：只有轮到的人能喊价或换苗圃，换苗圃可在喊价前后；全部结束后扣牌', () => {
  const s = setup({ parks: three, start: 1, hands: [['farnia'], ['tiglio', 'olmo'], []], nursery });
  expect(waitingFor(s)).toEqual([1]);
  expect(legalActions(s, 0)).toEqual([]);
  expect(kinds(s, 1)).toEqual(expect.arrayContaining(['call', 'exchange', 'trade_done']));
  const called = play(s, call(1, 'tiglio#1', 'bosco'), answer(0, null)).state;
  expect(kinds(called, 1)).toContain('exchange');
  const after = play(called, [1, { type: 'exchange', give: ['olmo#1'], take: ['salice#1'] }], done(1)).state;
  expect(waitingFor(after)).toEqual([2]);
  const b = play(after, done(2), done(0)).state;
  expect(b.phase).toBe('commit');
  expect(waitingFor(b)).toEqual([1, 0]); // 没有手牌的玩家跳过
});

test('扣牌：方向公开、牌面保密；确认前后都可撤回，直到所有人确认', () => {
  const s = setup({ parks: three, phase: 'commit', hands: [['farnia', 'olmo'], ['tiglio', 'cedro'], ['acero']] });
  const placed = play(s, [0, { type: 'place', card: 'farnia#1', use: 'skill' }], [0, { type: 'ready' }]);
  const event = placed.events.find((e) => e.type === 'placed')!;
  expect(redactEvent(event, 1)).toEqual({ type: 'placed', player: 0, use: 'skill' });
  expect(viewFor(placed.state, 1).players[0]!.placed).toEqual([{ use: 'skill', card: null }]);
  expect(viewFor(placed.state, 0).players[0]!.placed).toEqual([{ use: 'skill', card: 'farnia#1' }]);
  expect(viewFor(placed.state, 1).players[0]!.handCount).toBe(1);
  expect(kinds(placed.state)).toEqual(['unready']);
  // 撤回后改主意
  let t = play(placed.state, [0, { type: 'unready' }], [0, { type: 'unplace', card: 'farnia#1' }], [0, { type: 'place', card: 'olmo#1', use: 'plant' }], [0, { type: 'ready' }]).state;
  expect(t.players[0]!.placed).toEqual([{ card: 'olmo#1', use: 'plant' }]);
  t = play(t, [1, { type: 'place', card: 'tiglio#1', use: 'plant' }], [1, { type: 'ready' }], [2, { type: 'place', card: 'acero#1', use: 'plant' }], [2, { type: 'ready' }]).state;
  expect(waitingFor(t)).toEqual([SYSTEM]);
  expect(legalActions(t, 0)).toEqual([]); // 所有人扣好后不能再改
  expect(viewFor(t, 0).players[1]!.placed[0]!.card).toBeNull();
  expect(advance(t).state.players.map((p) => p.planted)).toEqual([['olmo#1'], ['tiglio#1'], ['acero#1']]);
});

test('庇护不能竖放；只能扣一张；有手牌就必须扣', () => {
  const s = setup({ parks: three, phase: 'commit', hands: [['platano', 'farnia'], ['olmo'], []] });
  const uses = legalActions(s, 0).flatMap((a) => (a.type === 'place' ? [`${a.card}:${a.use}`] : []));
  expect(uses).toEqual(['platano#1:plant', 'farnia#1:plant', 'farnia#1:skill']);
  expect(kinds(s)).not.toContain('ready');
  expect(kinds(play(s, [0, { type: 'place', card: 'farnia#1', use: 'plant' }]).state)).toEqual(['unplace', 'ready']);
});

test('城市造林日：可多扣一张，多扣的须横放；至多一张竖放', () => {
  const s = setup({ parks: three, phase: 'commit', event: 'forestazione', hands: [['farnia', 'tiglio', 'carpino'], [], []] });
  const one = play(s, [0, { type: 'place', card: 'farnia#1', use: 'skill' }]).state;
  expect(kinds(one)).toEqual(['place_plant', 'unplace', 'ready']);
  const two = play(one, [0, { type: 'place', card: 'tiglio#1', use: 'plant' }]).state;
  expect(kinds(two)).toEqual(['unplace', 'ready']);
});

test('同时亮牌：种植先全部生效，再从起始玩家起按座位结算技能', () => {
  // 1号的移栽可以换走0号本轮刚种下的牌；起始玩家是2号，所以2号的技能最先
  const s = setup({ parks: ['cave', 'sempione', 'portello'], start: 2, hands: [['olmo'], ['robinia'], ['farnia']], planted: [[], ['cedro'], []], nursery });
  const r = reveal(s, { 0: ['olmo#1:plant'], 1: ['robinia#1:skill'], 2: ['farnia#1:skill'] });
  expect(waitingFor(r.state)).toEqual([2]);
  expect(r.state.players[0]!.planted).toEqual(['olmo#1']);
  const next = play(r.state, [2, { type: 'skill', skill: 'propagazione', take: 'salice#1' }]).state;
  expect(waitingFor(next)).toEqual([1]);
  expect(legalActions(next, 1)).toContainEqual({ type: 'skill', skill: 'trapianto', own: 'cedro#1', target: 0, theirs: 'olmo#1' });
});

test('育苗：取苗圃牌种下，立即补牌，技能牌进弃牌堆', () => {
  const s = setup({ parks: three, hands: [['farnia']], nursery, deckTop: ['ontano'] });
  const { state } = play(reveal(s, { 0: ['farnia#1:skill'] }).state, [0, { type: 'skill', skill: 'propagazione', take: 'salice#1' }]);
  expect(state.players[0]!.planted).toEqual(['salice#1']);
  expect(state.discard).toEqual(['farnia#1']);
  expect(state.nursery).toEqual(['cedro#1', 'acero#1', 'ontano#1']);
  expect(allCards(state)).toHaveLength(66);
});

test('再生：从弃牌堆种下，不能选自己这张；没有目标时作废弃掉', () => {
  const s = setup({ parks: three, hands: [['ontano']], discard: ['farnia'] });
  const ask = reveal(s, { 0: ['ontano#1:skill'] }).state;
  expect(legalActions(ask, 0)).toEqual([{ type: 'skill', skill: 'rigenerazione', take: 'farnia#1' }, { type: 'skip_skill' }]);
  const { state } = play(ask, [0, { type: 'skill', skill: 'rigenerazione', take: 'farnia#1' }]);
  expect(state.players[0]!.planted).toEqual(['farnia#1']);
  expect(state.discard).toEqual(['ontano#1']);

  const none = reveal(setup({ parks: three, hands: [['ontano']] }), { 0: ['ontano#1:skill'] });
  expect(none.events).toContainEqual({ type: 'skill_failed', player: 0, skill: 'rigenerazione', card: 'ontano#1', reason: 'no_target' });
  expect([none.state.discard, none.state.next]).toEqual([['ontano#1'], 'event']);
});

test('资源调配：最多换两张，然后必须种一张', () => {
  const s = setup({ parks: three, hands: [['ginkgo', 'farnia', 'olmo', 'tiglio']], nursery });
  const ask = reveal(s, { 0: ['ginkgo#1:skill'] }).state;
  const sizes = legalActions(ask, 0).flatMap((a) => (a.type === 'skill' && a.skill === 'scambio' ? [a.give.length] : []));
  expect([Math.min(...sizes), Math.max(...sizes)]).toEqual([0, 2]);
  const mid = play(ask, [0, { type: 'skill', skill: 'scambio', give: ['farnia#1', 'olmo#1'], take: ['salice#1', 'cedro#1'] }]).state;
  expect(mid.nursery.toSorted()).toEqual(['acero#1', 'farnia#1', 'olmo#1']);
  expect(kinds(mid)).toEqual(['plant']);
  const end = play(mid, [0, { type: 'plant', card: 'salice#1' }]).state;
  expect(end.players[0]!.planted).toEqual(['salice#1']);
  expect(end.players[0]!.hand).toHaveLength(2);
});

test('移栽：互换；没有庇护也照样询问；可被手里的庇护抵消，扣下的牌不能响应', () => {
  const s = setup({ parks: ['sempione', 'nord', 'stella'], hands: [['robinia'], ['platano', 'ippocastano']], planted: [['farnia'], ['olmo'], []], deckTop: ['ginkgo'] });
  const swap: Step = [0, { type: 'skill', skill: 'trapianto', own: 'farnia#1', target: 1, theirs: 'olmo#1' }];
  const ask = play(reveal(s, { 0: ['robinia#1:skill'], 1: ['platano#1:plant'] }).state, swap).state;
  expect(legalActions(ask, 1)).toEqual([{ type: 'respond', with: 'pass' }, { type: 'respond', with: 'protezione', card: 'ippocastano#1' }]);

  const done = play(ask, [1, { type: 'respond', with: 'pass' }]).state;
  expect([done.players[0]!.planted, done.players[1]!.planted]).toEqual([['olmo#1'], ['platano#1', 'farnia#1']]);
  const blocked = play(ask, [1, { type: 'respond', with: 'protezione', card: 'ippocastano#1' }]);
  expect(blocked.state.players[0]!.planted).toEqual(['farnia#1']);
  expect([blocked.state.discard, blocked.state.players[1]!.hand]).toEqual([['ippocastano#1', 'robinia#1'], ['ginkgo#1']]); // 移栽牌进弃牌堆，打出庇护者抽一张
  expect(allCards(blocked.state)).toHaveLength(66);
  expect(blocked.events.map((e) => e.type)).toContain('blocked');

  const bare = setup({ parks: ['sempione', 'nord', 'stella'], hands: [['robinia'], ['platano']], planted: [['farnia'], ['olmo'], []] });
  const only = play(reveal(bare, { 0: ['robinia#1:skill'], 1: ['platano#1:plant'] }).state, swap).state;
  expect(legalActions(only, 1)).toEqual([{ type: 'respond', with: 'pass' }]);
});

test('旧版庇护（获得对方的牌）：下一轮才能种下；不影响本轮占里程碑；Cave 抵消时不获得', () => {
  const ruleset = createRuleset({ abilities: { skills: { protezione: { gainCard: true, drawCards: 0 } } } });
  const o = { ruleset, parks: ['sempione', 'nord', 'cave'], planted: [['cedro'], ['olmo', 'farnia'], ['tiglio']], nursery };
  const s = setup({ ...o, hands: [['robinia'], ['platano', 'salice']] });
  const got = play(reveal(s, { 0: ['robinia#1:skill'], 1: ['salice#1:skill'] }).state,
    [0, { type: 'skill', skill: 'trapianto', own: 'cedro#1', target: 1, theirs: 'olmo#1' }], [1, { type: 'respond', with: 'protezione', card: 'platano#1' }]).state;
  expect(got.players[1]!.fresh).toEqual(['robinia#1']);
  // 手里只有刚得到的牌：资源调配必须先换到别的牌
  expect(legalActions(got, 1).every((a) => a.type !== 'skill' || (a.skill === 'scambio' && a.take.length === 1))).toBe(true);
  const both = setup({ ...o, hands: [['robinia'], ['platano', 'salice', 'acero']] });
  const mid = play(reveal(both, { 0: ['robinia#1:skill'], 1: ['salice#1:skill'] }).state,
    [0, { type: 'skill', skill: 'trapianto', own: 'cedro#1', target: 1, theirs: 'olmo#1' }], [1, { type: 'respond', with: 'protezione', card: 'platano#1' }],
    [1, { type: 'skill', skill: 'scambio', give: [], take: [] }]).state;
  expect(legalActions(mid, 1)).toEqual([{ type: 'plant', card: 'acero#1' }]);
  const later = play(mid, [1, { type: 'plant', card: 'acero#1' }]).state;
  expect(later.pending).toMatchObject({ type: 'milestone', queue: expect.arrayContaining([1]) });
  const next = advance(advance(play(later, ...[0, 1, 2].filter((i) => waitingFor(later).includes(i)).map((i): Step => [i, { type: 'milestone_pass' }])).state).state).state;
  expect(next.players.map((p) => p.fresh)).toEqual([[], [], []]);

  const cave = play(reveal(setup({ ...o, hands: [['robinia']] }), { 0: ['robinia#1:skill'] }).state,
    [0, { type: 'skill', skill: 'trapianto', own: 'cedro#1', target: 2, theirs: 'tiglio#1' }], [2, { type: 'respond', with: 'ability' }]).state;
  expect([cave.discard, cave.players[2]!.hand]).toEqual([['robinia#1'], []]);
});

test('牌堆用尽时重洗；两堆皆空时跳过抽牌和补牌', () => {
  const s = setup({ parks: three, hands: [[], [], []], nursery, discard: ['farnia', 'tiglio', 'carpino'], emptyDeck: true });
  s.next = 'round';
  const r = advance(s);
  expect(r.events.map((e) => e.type)).toContain('deck_reshuffled');
  expect([r.state.discard, r.state.deck]).toEqual([[], []]);
  expect(r.state.players.map((p) => p.hand.length)).toEqual([1, 1, 1]);

  const empty = setup({ parks: three, hands: [['tiglio'], [], []], nursery: ['salice'], emptyDeck: true });
  const took = play(reveal(empty, { 0: ['tiglio#1:skill'] }).state, [0, { type: 'skill', skill: 'propagazione', take: 'salice#1' }]).state;
  expect(took.nursery).toEqual(['tiglio#1']); // 弃掉的这张被洗回，补进苗圃
  const dry = structuredClone(empty);
  Object.assign(dry, { next: 'round' });
  expect(advance(dry).state.players.map((p) => p.hand.length)).toEqual([1, 0, 0]);
});

test('玩家视角不含隐藏信息', () => {
  let s = opened({ playerCount: 4, seed: 9 });
  const secret = (): void => {
    const { ruleset: _, ...view } = viewFor(s, 0);
    const text = JSON.stringify(view);
    const hidden = [...s.deck, ...s.players.slice(1).flatMap((p) => [...p.hand, ...(s.phase === 'commit' ? p.placed.map((x) => x.card) : [])])];
    for (const c of hidden) expect(text).not.toContain(`"${c}"`);
    for (const e of s.eventDeck) expect(text).not.toContain(e);
  };
  secret();
  const caller = s.startPlayer;
  const { hand } = s.players[caller]!;
  s = play(s, call(caller, hand[0]!, 'ombra')).state;
  const first = waitingFor(s)[0]!;
  s = play(s, [first, legalActions(s, first).at(-1)!]).state; // 有合适的牌就响应
  while (s.pending) s = play(s, [waitingFor(s)[0]!, legalActions(s, waitingFor(s)[0]!)[0]!]).state;
  secret();
  while (s.phase === 'trade') s = play(s, done(waitingFor(s)[0]!)).state;
  for (const i of [1, 2, 3]) s = play(s, [i, legalActions(s, i).find((a): a is Action & { type: 'place' } => a.type === 'place')!], [i, { type: 'ready' }]).state;
  secret();
  expect(redactEvent({ type: 'drew', player: 1, card: 'olmo#1', visibleTo: [1] }, 0)).toEqual({ type: 'drew', player: 1 });
});

test('育苗、再生之后再种一棵：共种两棵，手牌共少两张；也可以不种', () => {
  const run = (o: Setup, first: string, skill: Action) => play(reveal(setup(o), { 0: [`${first}:skill`] }).state, [0, skill]);
  const cases: [Setup, string, Action][] = [
    [{ hands: [['tiglio', 'olmo', 'cedro']], nursery: ['acero'] }, 'tiglio#1', { type: 'skill', skill: 'propagazione', take: 'acero#1' }],
    [{ hands: [['ontano', 'olmo', 'cedro']], discard: ['acero'] }, 'ontano#1', { type: 'skill', skill: 'rigenerazione', take: 'acero#1' }],
  ];
  for (const [o, first, skill] of cases) {
    const mid = run(o, first, skill).state;
    expect(kinds(mid, 0)).toEqual(['plant', 'skip_plant']);
    const two = play(mid, [0, { type: 'plant', card: 'olmo#1' }]).state;
    expect([two.players[0]!.planted, two.players[0]!.hand]).toEqual([['acero#1', 'olmo#1'], ['cedro#1']]);
    const one = play(mid, [0, { type: 'skip_plant' }]).state;
    expect([one.players[0]!.planted.length, one.players[0]!.hand.length]).toEqual([1, 2]);
    expect(allCards(two)).toHaveLength(66);
  }
});

test('没有手牌时，技能照常结算，直接轮到下一位；技能失去目标时仍可再种', () => {
  const alone = play(reveal(setup({ hands: [['tiglio']], nursery: ['acero'] }), { 0: ['tiglio#1:skill'] }).state, [0, { type: 'skill', skill: 'propagazione', take: 'acero#1' }]).state;
  expect([alone.players[0]!.planted, alone.pending?.type === 'after_skill']).toEqual([['acero#1'], false]);
  const lost = reveal(setup({ hands: [['ontano', 'olmo']] }), { 0: ['ontano#1:skill'] });
  expect(lost.events).toContainEqual(expect.objectContaining({ type: 'skill_failed', reason: 'no_target' }));
  expect(kinds(lost.state, 0)).toEqual(['plant', 'skip_plant']);
});

test('庇护抽到的牌本轮就能用；欧洲槭的技能是移栽', () => {
  const s = reveal(setup({ hands: [['acero', 'olmo'], ['platano']], planted: [['farnia'], ['cedro'], []], deckTop: ['ginkgo'] }), { 0: ['acero#1:skill'] }).state;
  const r = play(s, [0, { type: 'skill', skill: 'trapianto', own: 'farnia#1', target: 1, theirs: 'cedro#1' }], [1, { type: 'respond', with: 'protezione', card: 'platano#1' }]).state;
  expect([r.players[1]!.hand, r.discard.toSorted(), r.players[1]!.fresh]).toEqual([['ginkgo#1'], ['acero#1', 'platano#1'], []]);
  expect(kinds(r, 0)).toEqual(['plant', 'skip_plant']); // 被抵消，仍可再种
});
