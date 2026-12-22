// 能力加强的备选改法：默认规则没有启用，这里确认规则本身无误。
import { expect, test } from 'vitest';
import { createRuleset, legalActions, waitingFor } from '../src/engine/index.ts';
import { chooseAction } from '../src/ai/index.ts';
import { viewFor } from '../src/engine/view.ts';
import { allCards, kinds, play, randomGame, reveal, setup } from './helpers.ts';

const milestones = {
  acqua: { type: 'swap_planted' }, ornamento: { points: 1 }, ombra: { stormDiscount: 1 }, bosco: { cards: 2 }, pioniere: { uses: 2 },
} as never;
const ruleset = createRuleset({ config: { milestone_points_threshold: 4, milestone_points: 2 }, abilities: { milestones } });
const base = ['sempione', 'portello', 'forlanini'];

test('水岸：亮牌后，刚种下的一张可与苗圃互换，之后才结算技能', () => {
  const s = setup({ ruleset, parks: base, hands: [['farnia'], ['tiglio']], planted: [['salice', 'ontano'], [], []], nursery: ['cedro', 'acero', 'betulla'], milestones: [{ acqua: 'ability' }, {}, {}] });
  const r = reveal(s, { 0: ['farnia#1:plant'], 1: ['tiglio#1:skill'] }).state;
  expect([waitingFor(r), legalActions(r, 0).length]).toEqual([[0], 4]);
  const end = play(r, [0, { type: 'swap_planted', swap: { give: 'farnia#1', take: 'cedro#1' } }]).state;
  expect(end.players[0]!.planted).toEqual(['salice#1', 'ontano#1', 'cedro#1']);
  expect(end.nursery.toSorted()).toEqual(['acero#1', 'betulla#1', 'farnia#1']);
  expect([waitingFor(end), end.pending?.type]).toEqual([[1], 'skill']);
  expect(play(r, [0, { type: 'swap_planted', swap: null }]).state.players[0]!.planted).toContain('farnia#1');
  // 暂停时、只发动技能时，都不问
  const off = setup({ ruleset, parks: base, hands: [['farnia']], planted: [['salice'], [], []], nursery: ['cedro', 'acero', 'betulla'], milestones: [{ acqua: 'ability' }, {}, {}] });
  expect(reveal(off, { 0: ['farnia#1:plant'] }).state.pending?.type).not.toBe('swap_planted');
});

test('观赏：每轮只有第一次成交得1分', () => {
  const s = setup({ ruleset, parks: base, hands: [['farnia', 'olmo'], ['tiglio', 'cedro'], ['acero', 'salice']], planted: [['platano', 'betulla'], [], []], milestones: [{ ornamento: 'ability' }, {}, {}] });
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
  expect(costs(['acero', 'tiglio'])).toEqual([1, -1, -2]);
  expect(costs(['acero'])).toEqual([2, -2, -2]);
});

test('先锋：每局用满2次后，只能再种或不种', () => {
  const s = setup({ ruleset, parks: base, hands: [['tiglio', 'olmo']], planted: [['betulla', 'ontano'], [], []], nursery: ['acero'], milestones: [{ pioniere: 'ability' }, {}, {}] });
  const ask = (used: number) => {
    s.players[0]!.skillDraws = used;
    return play(reveal(s, { 0: ['tiglio#1:skill'] }).state, [0, { type: 'skill', skill: 'propagazione', take: 'acero#1' }]).state;
  };
  expect(kinds(ask(1))).toEqual(['plant', 'skill_draw', 'skip_plant']);
  expect(play(ask(1), [0, { type: 'skill_draw' }]).state.players[0]!.skillDraws).toBe(2);
  expect(kinds(ask(2))).toEqual(['plant', 'skip_plant']);
});

test.each([3, 6])('%i人随机对局：牌数守恒，能结束，电脑选的都合法', (playerCount) => {
  const all = Object.keys(ruleset.cards).sort().join();
  const seen = new Set<string>();
  for (let seed = 0; seed < 120; seed++) {
    randomGame({ playerCount, seed, ruleset }, (s) => {
      if (allCards(s).sort().join() !== all) throw new Error('牌数不守恒');
      if (s.pending) seen.add(s.pending.type);
      if (s.pending?.type === 'swap_planted') {
        const me = waitingFor(s)[0]!;
        const legal = legalActions(s, me);
        expect(legal).toContainEqual(chooseAction(viewFor(s, me), legal, 'full', { rng: 1 }));
      }
      if (s.players.some((p) => p.skillDraws > 2)) throw new Error('先锋用超过2次');
    });
  }
  expect(seen).toContain('swap_planted');
}, 60_000);
