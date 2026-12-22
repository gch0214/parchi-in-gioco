import { expect, test } from 'vitest';
import { applyAction, legalActions, scoreOf, SYSTEM, viewFor, waitingFor, type GameState } from '../src/engine/index.ts';
import { advance, allCards, kinds, play, resolve, reveal, setup } from './helpers.ts';

const points = (s: GameState) => s.players.map((p) => p.eventPoints);
const parks = ['nord', 'forlanini', 'stella'];

test('most：并列都得分；全员为0时无人得分', () => {
  const tie = resolve(setup({ parks, event: 'migrazione', planted: [['farnia'], ['olmo'], ['platano']] })).state;
  expect(points(tie)).toEqual([2, 2, 0]);
  expect(points(resolve(setup({ parks, event: 'migrazione', planted: [['platano'], [], []] })).state)).toEqual([0, 0, 0]);
});

test('属性种类最多', () => {
  const planted = [['farnia', 'olmo', 'tiglio'], ['platano', 'pioppo_bianco'], []];
  expect(points(resolve(setup({ parks, event: 'verso_il_parco', planted })).state)).toEqual([0, 2, 0]);
});

const pay = (s: GameState, player: number) => legalActions(s, player).flatMap((a) => (a.type === 'storm_pay' ? [a.discard.length] : []));

test('暴风雨：手牌0、1、2张及以上，分别有1、2、3种付法；庇护和遮荫能力都不能免除', () => {
  const s = resolve(setup({
    parks: ['nord', 'forlanini', 'stella', 'sempione'], event: 'temporale', start: 0,
    hands: [[], ['platano'], ['farnia', 'olmo'], ['acero', 'tiglio', 'cedro']], planted: [[], [], [], ['platano', 'ippocastano']], milestones: [{}, {}, {}, { ombra: 'ability' }],
  })).state;
  expect(s.pending).toMatchObject({ type: 'storm', queue: [0, 1, 2, 3] });
  const all: number[][] = [];
  let t = s;
  for (let i = 0; i < 4; i++) {
    all.push([...new Set(pay(t, i))].sort());
    expect(kinds(t, i)).toEqual(['storm_pay']);
    t = play(t, [i, legalActions(t, i)[0]!]).state;
  }
  expect(all).toEqual([[0], [0, 1], [0, 1, 2], [0, 1, 2]]);
});

test('暴风雨：秘密选择，选完一起执行；事件积分可以为负', () => {
  const s = resolve(setup({ parks, event: 'temporale', hands: [['farnia', 'olmo'], ['tiglio'], ['acero', 'cedro', 'salice']] })).state;
  [5, 1, 3].forEach((n, i) => (s.players[i]!.eventPoints = n));
  const one = play(s, [0, { type: 'storm_pay', discard: ['farnia#1'] }]);
  expect([one.events, one.state.players[0]!.hand.length, points(one.state)]).toEqual([[], 2, [5, 1, 3]]);
  expect(viewFor(one.state, 1).pending).toMatchObject({ chosen: [null, null, null] });
  expect(viewFor(one.state, 0).pending).toMatchObject({ chosen: [{ discard: ['farnia#1'] }, null, null] });
  const end = play(one.state, [1, { type: 'storm_pay', discard: [] }], [2, { type: 'storm_pay', discard: ['acero#1', 'salice#1'] }]);
  expect([points(end.state), end.state.players.map((p) => p.hand.length)]).toEqual([[4, -1, 3], [1, 1, 1]]);
  expect(end.events).toContainEqual({ type: 'storm_paid', player: 1, cards: [], points: 2 });
  expect(end.state.discard.toSorted()).toEqual(['acero#1', 'farnia#1', 'salice#1']);
  expect(advance(end.state).state.round).toBe(2);
});

test('0分时选扣2分，得到－2分，总分也可以为负', () => {
  const s = resolve(setup({ parks, event: 'temporale', planted: [['olmo'], [], []], hands: [['farnia', 'olmo'], [], []] })).state;
  const end = play(s, [0, { type: 'storm_pay', discard: [] }]).state;
  const done = play(end, [1, { type: 'storm_pay', discard: [] }], [2, { type: 'storm_pay', discard: [] }]).state;
  expect(points(done)).toEqual([-2, -2, -2]);
  expect(scoreOf(done.ruleset, done.players[1]!, 0)).toMatchObject({ events: -2, total: -2 });
});

test('Cave 技能免除暴风雨的全部代价，整局一次', () => {
  const s = resolve(setup({ parks: ['nord', 'cave', 'stella'], event: 'temporale', hands: [['olmo'], ['tiglio', 'farnia'], []] })).state;
  s.players[1]!.eventPoints = 2;
  const mid = play(s, [0, { type: 'storm_pay', discard: [] }]).state;
  expect(kinds(mid, 1)).toEqual(['storm_pay', 'respond_ability']);
  const end = play(mid, [1, { type: 'respond', with: 'ability' }], [2, { type: 'storm_pay', discard: [] }]).state;
  expect([end.players[1]!.hand.length, end.players[1]!.eventPoints, end.players[1]!.abilityUsed]).toEqual([2, 2, true]);
  const used = setup({ parks: ['cave', 'nord', 'stella'], event: 'temporale' });
  used.players[0]!.abilityUsed = true;
  expect(kinds(resolve(used).state, 0)).toEqual(['storm_pay']);
});

test('鼠鼠大迁徙：同时传给左侧，手牌数不变，空手者只收不传', () => {
  const end = resolve(setup({ parks, event: 'topi', hands: [['farnia'], [], ['olmo']] })).state;
  expect(end.players.map((p) => p.hand)).toEqual([['olmo#1'], ['farnia#1'], []]);
});

test('起始玩家每轮左移，六轮后结束', () => {
  let s = setup({ parks });
  for (let r = 1; r <= 6; r++) {
    expect([s.round, s.startPlayer]).toEqual([r, (r - 1) % 3]);
    s.currentEvent = 'topi';
    s = structuredClone(advance(resolve(s).state).state);
  }
  expect(s.phase).toBe('over');
  expect(waitingFor(s)).toEqual([]);
  expect(legalActions(s, 0)).toEqual([]);
  expect(() => applyAction(s, SYSTEM, { type: 'advance' })).toThrow('游戏已结束');
});

// ---------- 专属技能 ----------

test('Sempione：弃掉苗圃，重新翻开三张；整局一次；手牌不变', () => {
  const s = setup({ parks: ['sempione', 'nord', 'stella'], hands: [['olmo']], nursery: ['salice', 'cedro', 'acero'], deckTop: ['farnia', 'tiglio', 'carpino'] });
  const { state } = play(s, [0, { type: 'ability', ability: 'refresh_nursery' }]);
  expect(state.nursery).toEqual(['farnia#1', 'tiglio#1', 'carpino#1']);
  expect(state.discard).toEqual(['salice#1', 'cedro#1', 'acero#1']);
  expect(state.players[0]!.hand).toEqual(['olmo#1']);
  expect(kinds(state)).not.toContain('refresh_nursery');
  expect(allCards(state)).toHaveLength(60);
});

test('Montanelli：得事件积分时可额外加1分，整局一次', () => {
  const o = { parks: ['montanelli', 'nord', 'stella'], event: 'migrazione', planted: [['farnia'], [], []] };
  const ask = resolve(setup(o)).state;
  expect(waitingFor(ask)).toEqual([0]);
  expect(points(play(ask, [0, { type: 'event_bonus', use: false }]).state)).toEqual([2, 0, 0]);
  const used = play(ask, [0, { type: 'event_bonus', use: true }]).state;
  expect(points(used)).toEqual([3, 0, 0]);
  expect(points(resolve(used).state)).toEqual([5, 0, 0]);
  expect(points(resolve(setup({ ...o, planted: [[], ['farnia'], []] })).state)).toEqual([0, 2, 0]);
});

test('Nord：扣牌时弃一张，多扣一张且须横放；手牌不够用时不能发动', () => {
  const s = setup({ parks: ['nord', 'sempione', 'stella'], phase: 'commit', hands: [['tiglio', 'farnia', 'acero'], [], []] });
  const placed = play(s, [0, { type: 'place', card: 'tiglio#1', use: 'skill' }]).state; // 先扣一张再发动也可以
  const used = play(placed, [0, { type: 'ability', ability: 'discard_extra_plant', cards: ['acero#1'] }]).state;
  expect(used.discard).toEqual(['acero#1']);
  expect(kinds(used)).toEqual(['place_plant', 'unplace', 'ready']);
  expect(play(used, [0, { type: 'place', card: 'farnia#1', use: 'plant' }]).state.players[0]!.placed).toHaveLength(2);
  expect(kinds(setup({ parks: ['nord', 'sempione', 'stella'], phase: 'commit', hands: [['tiglio', 'farnia'], [], []] }))).not.toContain('discard_extra_plant');
  expect(kinds(setup({ parks: ['nord', 'sempione', 'stella'], hands: [['tiglio', 'farnia', 'acero']] }))).not.toContain('discard_extra_plant');
});

test('Boscoincittà：本轮完成交易后抽一张、弃一张', () => {
  const s = setup({ parks: ['boscoincitta', 'nord', 'stella'], hands: [['olmo']], deckTop: ['farnia'] });
  expect(kinds(s)).not.toContain('draw_discard');
  s.players[0]!.trades = 1;
  const drawn = play(s, [0, { type: 'ability', ability: 'draw_discard' }]).state;
  expect(drawn.players[0]!.hand).toEqual(['olmo#1', 'farnia#1']);
  expect(kinds(drawn)).toEqual(['discard']);
  const end = play(drawn, [0, { type: 'discard', cards: ['olmo#1'] }]).state;
  expect([end.players[0]!.hand, end.phase]).toEqual([['farnia#1'], 'trade']);
});

test('Boscoincittà：回合已过才因响应成交，立即询问是否发动', () => {
  const s = setup({ parks: ['boscoincitta', 'nord', 'stella'], hands: [['olmo'], ['cedro'], []], deckTop: ['farnia'] });
  const asked = play(s, [0, { type: 'trade_done' }], [1, { type: 'call', give: 'cedro#1', want: 'bosco' }], [0, { type: 'call_answer', give: 'olmo#1' }], [1, { type: 'call_choose', player: 0 }]).state;
  expect(kinds(asked)).toEqual(['draw_discard', 'skip_ability']);
  const used = play(asked, [0, { type: 'ability', ability: 'draw_discard' }], [0, { type: 'discard', cards: ['cedro#1'] }]).state;
  expect([used.players[0]!.hand, used.players[0]!.abilityUsed]).toEqual([['farnia#1'], true]);
  const kept = play(asked, [0, { type: 'skip_ability' }]).state;
  expect([kept.players[0]!.hand, kept.players[0]!.abilityUsed]).toEqual([['cedro#1'], false]);
  expect(kinds(kept, 1)).toContain('trade_done'); // 回到喊价者的回合
});

test('Cave：抵消移栽', () => {
  const s = setup({ parks: ['sempione', 'cave', 'stella'], hands: [['robinia']], planted: [['farnia'], ['olmo'], []] });
  const end = play(reveal(s, { 0: ['robinia#1:skill'] }).state,
    [0, { type: 'skill', skill: 'trapianto', own: 'farnia#1', target: 1, theirs: 'olmo#1' }],
    [1, { type: 'respond', with: 'ability' }]).state;
  expect(end.players[1]!.planted).toEqual(['olmo#1']);
  expect(end.players[1]!.abilityUsed).toBe(true);
});

test('Monte Stella：用手牌交换弃牌堆中的一张', () => {
  const s = setup({ parks: ['stella', 'nord', 'cave'], hands: [['olmo']], discard: ['farnia'] });
  const end = play(s, [0, { type: 'ability', ability: 'swap_discard', give: 'olmo#1', take: 'farnia#1' }]).state;
  expect([end.players[0]!.hand, end.discard]).toEqual([['farnia#1'], ['olmo#1']]);
});

test('Portello：看两张并定序，只有自己知道；不足两张不能发动', () => {
  const s = setup({ parks: ['portello', 'nord', 'cave'], hands: [['olmo']] });
  const [a, b] = [s.eventDeck.at(-1)!, s.eventDeck.at(-2)!];
  const look = play(s, [0, { type: 'ability', ability: 'order_events' }]);
  expect(look.events.find((e) => e.type === 'events_seen')).toMatchObject({ events: [a, b], visibleTo: [0] });
  const end = play(look.state, [0, { type: 'order_events', order: [b, a] }]).state;
  expect([end.eventDeck.at(-1), end.eventDeck.at(-2), end.eventDeck.length]).toEqual([b, a, 5]);
  const next = advance(resolve(end).state).state;
  expect(next.currentEvent).toBe(b);
  expect(next.players[0]!.knownEvents).toEqual([a]);
  s.eventDeck = s.eventDeck.slice(0, 1);
  expect(kinds(s)).not.toContain('order_events');
});

test('Forlanini：最多两张等量交换，不占用苗圃交换', () => {
  const s = setup({ parks: ['forlanini', 'nord', 'cave'], hands: [['olmo', 'farnia', 'tiglio']], nursery: ['salice', 'cedro', 'acero'] });
  expect(Math.max(...legalActions(s, 0).flatMap((a) => (a.type === 'ability' && a.ability === 'exchange' ? [a.give.length] : [])))).toBe(2);
  const end = play(s, [0, { type: 'ability', ability: 'exchange', give: ['olmo#1', 'farnia#1'], take: ['salice#1', 'cedro#1'] }]).state;
  expect(end.players[0]!.hand).toEqual(['tiglio#1', 'salice#1', 'cedro#1']);
  expect(legalActions(end, 0).some((a) => a.type === 'exchange')).toBe(true);
});

test('牌不够时先重洗弃牌堆，再从起始玩家依次抽，抽不到的跳过', () => {
  const s = setup({ parks, event: 'topi', start: 0, emptyDeck: true, nursery: ['salice', 'cedro', 'acero'], discard: ['farnia', 'olmo'] });
  // 下一轮的起始玩家是1号，两张牌归1号和2号
  const r = advance(resolve(s).state);
  expect(r.state.round).toBe(2);
  expect(r.state.players.map((p) => p.hand.length)).toEqual([0, 1, 1]);
  expect(r.events.filter((e) => e.type === 'deck_reshuffled' || e.type === 'draw_failed')).toEqual([{ type: 'deck_reshuffled', cards: 2 }, { type: 'draw_failed', player: 0 }]);
  expect(r.state.phase).toBe('trade');
});
