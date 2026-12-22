// v0.8 的能力细则：次数、加分、终局分。
import { expect, test } from 'vitest';
import { createRuleset, goalPoints, legalActions, milestoneStatus, qualified, scoreOf, waitingFor, type ParkId } from '../src/engine/index.ts';
import { allCards, kinds, play, randomGame, reveal, setup } from './helpers.ts';

const ruleset = createRuleset();
const base = ['sempione', 'portello', 'forlanini'];

test('观赏：每轮只有第一次成交得1分', () => {
  const s = setup({ ruleset, parks: base, hands: [['farnia', 'olmo'], ['tiglio', 'cedro'], ['acero', 'salice']], planted: [['platano', 'betulla', 'ciliegio'], [], []], milestones: [{ ornamento: 'ability' }, {}, {}] });
  const one = play(s, [0, { type: 'call', give: 'farnia#1', want: 'ombra' }], [1, { type: 'call_answer', give: 'tiglio#1' }], [2, { type: 'call_answer', give: null }], [0, { type: 'call_choose', player: 1 }]).state;
  expect(one.players.map((p) => p.eventPoints)).toEqual([1, 0, 0]);
  const two = play(one, [0, { type: 'trade_done' }], [1, { type: 'trade_done' }], [2, { type: 'call', give: 'acero#1', want: 'bosco' }], [0, { type: 'call_answer', give: 'olmo#1' }], [2, { type: 'call_choose', player: 0 }]).state;
  expect([two.players[0]!.trades, two.players[0]!.eventPoints]).toEqual([2, 1]);
});

test('遮荫：暴风雨只付1份；暂停时照付2份', () => {
  const costs = (planted: string[]) => {
    const s = setup({ ruleset, parks: base, event: 'temporale', phase: 'commit', hands: [['farnia', 'olmo', 'robinia']], planted: [planted, [], []], milestones: [{ ombra: 'ability' }, {}, {}] });
    const r = reveal(s, { 0: ['robinia#1:plant'] }).state;
    let t = r;
    while (t.pending?.type !== 'storm') t = play(t, [waitingFor(t)[0]!, waitingFor(t)[0] === -1 ? { type: 'advance' } : { type: 'milestone_pass' }]).state;
    const max = Math.max(...legalActions(t, 0).map((a) => (a.type === 'storm_pay' ? a.discard.length : 0)));
    while (t.pending?.type === 'storm') t = play(t, [waitingFor(t)[0]!, { type: 'storm_pay', discard: [] }]).state;
    return [max, t.players[0]!.eventPoints, t.players[1]!.eventPoints];
  };
  expect(costs(['acero', 'tiglio', 'ginkgo'])).toEqual([1, -1, -2]);
  expect(costs(['acero', 'tiglio'])).toEqual([2, -2, -2]);
});

test('先锋：可以设次数上限（现行规则不限），用满后只能再种或不种', () => {
  const ruleset = createRuleset({ abilities: { milestones: { pioniere: { uses: 2 } } } as never });
  const s = setup({ ruleset, parks: base, hands: [['tiglio', 'olmo']], planted: [['betulla', 'ontano', 'ginkgo'], [], []], nursery: ['acero'], milestones: [{ pioniere: 'ability' }, {}, {}] });
  const ask = (used: number) => {
    s.players[0]!.perkUses = { pioniere: used };
    return play(reveal(s, { 0: ['tiglio#1:skill'] }).state, [0, { type: 'skill', skill: 'propagazione', take: 'acero#1' }]).state;
  };
  expect(kinds(ask(1))).toEqual(['plant', 'skill_draw', 'skip_plant']);
  expect(play(ask(1), [0, { type: 'skill_draw' }]).state.players[0]!.perkUses.pioniere).toBe(2);
  expect(kinds(ask(2))).toEqual(['plant', 'skip_plant']);
});

test('4个可拿分；开关打开时，自己公园目标的属性只能拿能力；目标3个封顶得3分', () => {
  const second = createRuleset({ config: { milestone_points_own_goals: false } });
  const four = ['farnia#1', 'farnia#2', 'farnia#3', 'farnia#4']; // 森林、栖息各4
  const at = (park: ParkId) => qualified(second, { park, planted: four, milestones: {} }).map((q) => `${q.attribute}:${q.choice}`);
  expect(at('nord')).toEqual(['bosco:ability', 'habitat:ability']);
  expect(at('sempione')).toEqual(['bosco:ability', 'bosco:points', 'habitat:ability', 'habitat:points']);
  expect(at('forlanini')).toEqual(['bosco:ability', 'habitat:ability', 'habitat:points']);
  expect([1, 2, 3, 4].map((k) => goalPoints(second, k))).toEqual([0, 1, 3, 3]);
});

test('水岸、森林能力终局生效时加1分，暂停时不加', () => {
  const score = (planted: string[], milestones: object) => scoreOf(ruleset, { park: 'sempione', planted, milestones, milestonePoints: 2, eventPoints: 0 }, 0).milestones;
  expect(score(['frassino#1', 'frassino#2', 'frassino#3'], { acqua: 'ability', bosco: 'ability' })).toBe(4);
  expect(score(['frassino#1', 'frassino#2', 'frassino#3'], { acqua: 'points' })).toBe(2);
  expect(score(['frassino#1', 'frassino#2'], { acqua: 'ability' })).toBe(2);
});

test('所有人抽完牌，森林才多抽', () => {
  const s = setup({ ruleset, parks: base, hands: [[], ['tiglio'], []], planted: [['acero', 'pino_nero', 'carpino'], [], []], milestones: [{ bosco: 'ability' }, {}, {}], start: 2 });
  s.next = 'round';
  const r = play(s, [-1, { type: 'advance' }]);
  expect(r.events.flatMap((e) => (e.type === 'drew' ? [e.player] : []))).toEqual([0, 1, 2, 0]);
});

test('生物走廊的加成起作用才算一次，用满2次后不再加', () => {
  const at = (used: number, rival: string[]) => {
    const s = setup({ ruleset, parks: base, event: 'fashion_week', phase: 'commit', planted: [['ciliegio', 'farnia', 'olmo'], rival, []], milestones: [{ habitat: 'ability' }, {}, {}] });
    s.players[0]!.perkUses = { habitat: used };
    s.phase = 'milestone';
    s.next = 'event';
    const p = play(s, [-1, { type: 'advance' }]).state.players;
    if (p[0]!.perkUses.habitat === 2) expect(milestoneStatus(ruleset, p[0]!, 'habitat')).toBe('spent');
    return [p[0]!.eventPoints, p[1]!.eventPoints, p[0]!.perkUses.habitat];
  };
  expect(at(1, ['cedro'])).toEqual([2, 0, 2]); // 没有加成就要平分
  expect(at(2, ['cedro'])).toEqual([2, 2, 2]);
  expect(at(1, ['olmo'])).toEqual([2, 0, 1]); // 本来就赢，不算用
});

test('观赏每局最多得2分', () => {
  const s = setup({ ruleset, parks: base, hands: [['farnia', 'olmo'], ['tiglio'], []], planted: [['platano', 'betulla', 'ciliegio'], [], []], milestones: [{ ornamento: 'ability' }, {}, {}] });
  const trade = (used: number) => {
    s.players[0]!.perkUses = { ornamento: used };
    return play(s, [0, { type: 'call', give: 'farnia#1', want: 'ombra' }], [1, { type: 'call_answer', give: 'tiglio#1' }], [0, { type: 'call_choose', player: 1 }]).state.players[0]!.eventPoints;
  };
  expect([trade(0), trade(1), trade(2)]).toEqual([1, 1, 0]);
});

test.each([3, 6])('%i人随机对局，牌数守恒，次数不超', (playerCount) => {
  const all = Object.keys(ruleset.cards).sort().join();
  for (let seed = 0; seed < 120; seed++) {
    randomGame({ playerCount, seed, ruleset }, (s) => {
      if (allCards(s).sort().join() !== all) throw new Error('牌数不守恒');
      for (const p of s.players) {
        if ((p.perkUses.habitat ?? 0) > 2 || (p.perkUses.ornamento ?? 0) > 2) throw new Error('能力超过次数');
      }
    });
  }
}, 60_000);
