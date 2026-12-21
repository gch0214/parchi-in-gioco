import { expect, test } from 'vitest';
import { applyAction, currentActor, legalActions, type GameState } from '../src/engine/index.ts';
import { allCards, kinds, play, resolve, settle, setup } from './helpers.ts';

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

test('暴风雨：自选弃2张手牌或失去一张植物；做不到的不能选；都做不到则无事', () => {
  let s = resolve(setup({ parks: ['nord', 'forlanini', 'stella', 'sempione'], event: 'temporale', hands: [['farnia', 'olmo', 'tiglio'], ['tiglio'], ['farnia'], ['acero', 'olmo']], planted: [['cedro'], ['salice', 'cedro'], [], []] })).state;
  expect(kinds(s)).toEqual(['discard', 'lose_planted', 'respond_protezione']);
  s = play(s, { type: 'discard', cards: ['farnia#1', 'tiglio#1'] }).state;
  expect(currentActor(s)).toBe(1);
  expect(kinds(s)).toEqual(['lose_planted']);
  s = play(s, { type: 'lose_planted', cards: ['cedro#2'] }).state;
  expect(currentActor(s)).toBe(3); // 玩家2两项都做不到
  expect(kinds(s)).toEqual(['discard', 'respond_protezione']);
  s = play(s, { type: 'discard', cards: ['acero#1', 'olmo#2'] }).state;
  expect(s.players.map((p) => p.hand.length)).toEqual([1, 1, 1, 0]);
  expect(s.discard).toHaveLength(5);
  expect(s.round).toBe(2);
});

test('庇护与 Cave 技能都能抵消暴风雨', () => {
  const s = resolve(setup({ parks: ['nord', 'cave', 'stella'], event: 'temporale', hands: [['platano', 'olmo', 'farnia'], ['tiglio', 'farnia'], []] })).state;
  const end = play(s, { type: 'respond', with: 'protezione', card: 'platano#1' }, { type: 'respond', with: 'ability' }).state;
  expect(end.players.map((p) => p.hand.length)).toEqual([2, 2, 0]);
  expect(end.players[1]!.abilityUsed).toBe(true);
});

test('鼠鼠大迁徙：同时传给左侧，手牌数不变，空手者只收不传', () => {
  const s = setup({ parks, event: 'topi', hands: [['farnia'], [], ['olmo']] });
  const end = resolve(s).state;
  expect(end.players.map((p) => p.hand)).toEqual([['olmo#1'], ['farnia#1'], []]);
});

test('起始玩家每轮左移，五轮后结束', () => {
  let s = setup({ parks });
  for (let r = 1; r <= 5; r++) {
    expect(s.round).toBe(r);
    expect(s.startPlayer).toBe((r - 1) % 3);
    s.phase = 'turn';
    s.pending = null;
    s.currentEvent = 'topi';
    s = structuredClone(resolve(s).state);
  }
  expect(s.phase).toBe('over');
  expect(currentActor(s)).toBeNull();
  expect(legalActions(s)).toEqual([]);
  expect(() => applyAction(s, { type: 'end_turn' })).toThrow('游戏已结束');
});

// ---------- 专属技能 ----------

test('Sempione：拿苗圃牌并补牌，整局一次', () => {
  const s = setup({ parks: ['sempione', 'nord', 'stella'], hands: [['olmo']], nursery: ['salice', 'cedro', 'acero'] });
  const { state } = play(s, { type: 'ability', ability: 'take_from_nursery', take: 'cedro#1' });
  expect(state.players[0]!.hand).toEqual(['olmo#1', 'cedro#1']);
  expect(state.nursery).toHaveLength(3);
  expect(kinds(state)).not.toContain('ability');
  expect(allCards(state)).toHaveLength(54);
});

test('Montanelli：得事件积分时可额外加2分，整局一次', () => {
  const o = { parks: ['montanelli', 'nord', 'stella'], event: 'migrazione', planted: [['farnia'], [], []] };
  const ask = resolve(setup(o)).state;
  expect(currentActor(ask)).toBe(0);
  expect(points(play(ask, { type: 'event_bonus', use: false }).state)).toEqual([2, 0, 0]);
  const used = play(ask, { type: 'event_bonus', use: true }).state;
  expect(points(used)).toEqual([4, 0, 0]);
  const again = structuredClone(used);
  Object.assign(again, { phase: 'turn', startPlayer: 0, currentEvent: 'migrazione' });
  expect(points(resolve(again).state)).toEqual([6, 0, 0]);
  expect(points(resolve(setup({ ...o, planted: [[], ['farnia'], []] })).state)).toEqual([0, 2, 0]);
});

test('Nord：额外种植一张', () => {
  const s = setup({ parks: ['nord', 'sempione', 'stella'], hands: [['olmo', 'farnia', 'acero']] });
  const after = play(s, { type: 'plant', card: 'olmo#1' }).state;
  expect(currentActor(after)).toBe(0); // 主行动后仍可发动
  const end = settle(play(after, { type: 'ability', ability: 'extra_plant' }, { type: 'plant', card: 'farnia#1' }).state);
  expect(end.players[0]!.planted).toHaveLength(2);
  expect(currentActor(end)).toBe(1);
});

test('Boscoincittà：本轮完成交易后才能发动', () => {
  const s = setup({ parks: ['boscoincitta', 'nord', 'stella'], hands: [['olmo']], nursery: ['salice', 'cedro', 'acero'] });
  expect(kinds(s)).not.toContain('ability');
  s.players[0]!.trades = 1;
  expect(kinds(s)).toContain('ability');
});

test('Cave：抵消移栽', () => {
  const s = setup({ parks: ['sempione', 'cave', 'stella'], hands: [['robinia']], planted: [['farnia'], ['olmo'], []] });
  const end = play(s,
    { type: 'skill', skill: 'trapianto', card: 'robinia#1', own: 'farnia#1', target: 1, theirs: 'olmo#1' },
    { type: 'respond', with: 'ability' }).state;
  expect(end.players[1]!.planted).toEqual(['olmo#1']);
  expect(end.players[1]!.abilityUsed).toBe(true);
});

test('Monte Stella：从弃牌堆拿牌', () => {
  const s = setup({ parks: ['stella', 'nord', 'cave'], hands: [['olmo']], discard: ['farnia'] });
  expect(play(s, { type: 'ability', ability: 'take_from_discard', take: 'farnia#1' }).state.players[0]!.hand).toContain('farnia#1');
});

test('Portello：看两张并定序，只有自己知道；不足两张不能发动', () => {
  const s = setup({ parks: ['portello', 'nord', 'cave'], hands: [['olmo']] });
  const [a, b] = [s.eventDeck.at(-1)!, s.eventDeck.at(-2)!];
  const look = play(s, { type: 'ability', ability: 'order_events' });
  expect(look.events.find((e) => e.type === 'events_seen')).toMatchObject({ events: [a, b], visibleTo: [0] });
  const end = play(look.state, { type: 'order_events', order: [b, a] }).state;
  expect(end.eventDeck.at(-1)).toBe(b);
  expect(end.eventDeck.at(-2)).toBe(a);
  expect(end.eventDeck).toHaveLength(4);
  const next = resolve(end).state;
  expect(next.currentEvent).toBe(b);
  expect(next.players[0]!.knownEvents).toEqual([a]);
  s.eventDeck = s.eventDeck.slice(0, 1);
  expect(kinds(s)).not.toContain('ability');
});

test('Forlanini：最多三张等量交换', () => {
  const s = setup({ parks: ['forlanini', 'nord', 'cave'], hands: [['olmo', 'farnia', 'tiglio', 'robinia']], nursery: ['salice', 'cedro', 'acero'] });
  const end = play(s, { type: 'ability', ability: 'exchange', give: ['olmo#1', 'farnia#1', 'tiglio#1'], take: ['salice#1', 'cedro#1', 'acero#1'] }).state;
  expect(end.players[0]!.hand).toEqual(['robinia#1', 'salice#1', 'cedro#1', 'acero#1']);
  expect(kinds(end)).toContain('exchange'); // 不占用苗圃交换
});
