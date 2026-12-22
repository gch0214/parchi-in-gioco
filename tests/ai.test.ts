import { expect, test } from 'vitest';
import { chooseAction, type Style } from '../src/ai/index.ts';
import { blockChance, makeContext } from '../src/ai/evaluate.ts';
import { createRuleset, legalActions, viewFor, type Action, type GameState } from '../src/engine/index.ts';
import { mergeReports, playGame, simulate } from '../sim/simulate.ts';
import { play, resolve, reveal, setup } from './helpers.ts';

const pick = (s: GameState, player = 0, style: Style = 'full', seed = 1) => chooseAction(viewFor(s, player), legalActions(s, player), style, { rng: seed });

test('各档电脑玩家都能打完3–6人局，且同种子结果相同', () => {
  const ruleset = createRuleset();
  for (const players of [3, 4, 5, 6]) for (const style of ['random', 'greedy', 'goal', 'develop', 'easy', 'full'] as const) for (let i = 0; i < 3; i++) {
    const o = { ruleset, players, style, seed: `t${i}` };
    const a = playGame(o);
    expect(a.phase).toBe('over');
    expect(playGame(o)).toEqual(a);
  }
}, 30_000);

test('电脑玩家的选择不受隐藏信息影响：手牌、牌堆、事件堆、别人扣下的牌面', () => {
  const base = { hands: [['farnia', 'cedro', 'robinia'], ['olmo', 'acero', 'tiglio']], planted: [['olmo'], ['farnia'], []], nursery: ['salice', 'tiglio', 'carpino'] };
  const scramble = (s: GameState): GameState => {
    const t = structuredClone(s);
    t.deck.reverse();
    t.eventDeck.reverse();
    const rival = t.players[1]!;
    const old = [...rival.hand, ...rival.placed.map((p) => p.card)];
    rival.hand = t.deck.splice(0, rival.hand.length);
    rival.placed = rival.placed.map((p) => ({ ...p, card: t.deck.shift()! }));
    t.deck.push(...old);
    return t;
  };
  const trade = setup(base);
  expect(pick(scramble(trade))).toEqual(pick(trade));
  const commit = play(setup({ ...base, phase: 'commit' }), [1, { type: 'place', card: 'olmo#2', use: 'plant' }]).state;
  expect(pick(scramble(commit))).toEqual(pick(commit));
});

test('电脑玩家扣下完成目标的牌，并用庇护保住要紧的植物', () => {
  const s = setup({ parks: ['cave', 'sempione', 'portello'], phase: 'commit', round: 6, event: 'lavori_pubblici', hands: [['farnia', 'platano']], planted: [['olmo', 'farnia'], [], []] });
  expect(pick(s)).toEqual({ type: 'place', card: 'farnia#1', use: 'plant' });

  const t = setup({ parks: ['portello', 'nord', 'cave'], round: 6, hands: [['robinia'], ['platano']], planted: [['cedro'], ['farnia', 'olmo', 'farnia'], []] });
  const asked = play(reveal(t, { 0: ['robinia#1:skill'] }).state, [0, { type: 'skill', skill: 'trapianto', own: 'cedro#1', target: 1, theirs: 'olmo#1' }]).state;
  expect(pick(asked, 1)).toEqual({ type: 'respond', with: 'protezione', card: 'platano#1' });
});

test('里程碑的选择随局面变化：前期拿能力，够4个或到后期拿分，也会等待', () => {
  const at = (round: number, planted: string[], event = 'topi', hand = ['tiglio', 'robinia']): Action =>
    pick(reveal(setup({ parks: ['cave', 'sempione', 'stella', 'portello'], round, event, hands: [hand], planted: [planted, [], [], []] }), {}).state);
  expect(at(1, ['farnia', 'olmo', 'tiglio'], 'fashion_week', ['cedro', 'ginkgo'])).toMatchObject({ choice: 'ability' });
  expect(at(6, ['farnia', 'tiglio', 'robinia', 'olmo'])).toMatchObject({ attribute: 'habitat', choice: 'points' });
  const seen = new Set<string>();
  for (const round of [1, 2, 3, 4, 5, 6]) for (const p of [['farnia', 'frassino', 'pino_nero'], ['salice', 'cedro', 'platano'], ['betulla', 'ginkgo', 'ontano'], ['farnia', 'olmo', 'tiglio']]) seen.add(at(round, p).type);
  expect([...seen].sort()).toEqual(['milestone', 'milestone_pass']);
});

test('“轻松”偶尔选次优，“普通”始终选最好的', () => {
  const s = setup({ parks: ['cave', 'sempione', 'portello'], phase: 'commit', round: 6, event: 'lavori_pubblici', hands: [['farnia', 'platano', 'cedro']], planted: [['olmo', 'farnia'], [], []] });
  const picks = (style: Style) => Array.from({ length: 60 }, (_, i) => JSON.stringify(pick(s, 0, style, i * 7919)));
  expect(new Set(picks('full')).size).toBe(1);
  const slips = picks('easy').filter((x) => x !== picks('full')[0]).length;
  expect(slips).toBeGreaterThan(5);
  expect(slips).toBeLessThan(40);
});

test('电脑用没用的牌喊价换目标属性；划算才响应，不帮领先者', () => {
  const s = setup({ parks: ['cave', 'forlanini', 'stella'], round: 6, event: 'topi', hands: [['ginkgo', 'cedro'], ['salice', 'ontano', 'farnia'], ['olmo', 'tiglio']], planted: [['farnia', 'ontano'], ['frassino'], ['betulla']] });
  const a = pick(s);
  expect(a.type).toBe('call');
  expect(['acqua', 'habitat']).toContain(a.type === 'call' && a.want);

  // Cave 拿没用的银杏换自己的目标牌：响应；反过来：不响应
  const t = setup({ parks: ['stella', 'cave', 'nord'], round: 6, event: 'topi', hands: [['taxodio', 'cedro'], ['ginkgo'], []], planted: [['betulla'], ['farnia', 'ontano'], []] });
  const good = play(t, [0, { type: 'call', give: 'taxodio#1', want: 'pioniere' }]).state;
  expect(pick(good, 1)).toEqual({ type: 'call_answer', give: 'ginkgo#1' });
  const u = setup({ parks: ['stella', 'cave', 'nord'], round: 6, event: 'topi', hands: [['cedro'], ['taxodio'], []], planted: [['betulla'], ['farnia', 'ontano'], []] });
  const bad = play(u, [0, { type: 'call', give: 'cedro#1', want: 'acqua' }]).state;
  expect(pick(bad, 1)).toEqual({ type: 'call_answer', give: null });

  // 两份同样的响应，选不领先的那位
  for (const leader of [1, 2]) {
    const v = setup({ parks: ['cave', 'boscoincitta', 'nord'], round: 6, event: 'topi', hands: [['frassino'], ['tiglio'], ['tiglio']], planted: [['olmo'], ['salice', 'acero'], ['salice', 'acero']] });
    v.players[leader]!.eventPoints = 6;
    const both = play(v, [0, { type: 'call', give: 'frassino#1', want: 'habitat' }], [1, { type: 'call_answer', give: 'tiglio#1' }], [2, { type: 'call_answer', give: 'tiglio#2' }]).state;
    expect(pick(both)).toEqual({ type: 'call_choose', player: 3 - leader });
  }
});

test('模拟统计自洽，分片合并等于相加；指定公园每局都在场且座位轮换', () => {
  const o = { ruleset: createRuleset(), players: 4, games: 20, style: 'full' as const };
  const a = simulate({ ...o, seed: 'a' });
  const b = simulate({ ...o, seed: 'b' });
  const m = mergeReports([a, b]);
  const parks = Object.values(m.parks);
  expect(parks.reduce((x, p) => x + p.games, 0)).toBe(160);
  expect(parks.reduce((x, p) => x + p.wins, 0)).toBeCloseTo(40);
  expect(m.seatWins.reduce((x, y) => x + y)).toBeCloseTo(40);
  expect([m.games, m.players]).toEqual([40, 4]);
  expect(m.skills.propagazione).toBe(a.skills.propagazione + b.skills.propagazione);
  expect(simulate({ ...o, seed: 'a', park: 'cave' }).parks.cave!.games).toBe(20);
});

test('移栽前估算庇护风险：只看公开信息；庇护都露面后更愿意移栽', () => {
  const s = setup({ parks: ['cave', 'nord', 'stella'], hands: [['robinia'], ['platano', 'acero', 'olmo'], []], planted: [['cedro'], ['farnia'], []] });
  const risk = (t: GameState) => blockChance(makeContext(viewFor(t, 0)), 1);
  const swapped = structuredClone(s);
  swapped.players[1]!.hand = ['farnia#2', 'farnia#3', 'tiglio#1'];
  swapped.deck = swapped.deck.filter((c) => !['farnia#2', 'farnia#3', 'tiglio#1'].includes(c)).concat(['platano#1', 'acero#1', 'olmo#1']);
  expect(risk(swapped)).toBe(risk(s));
  expect(risk(s)).toBeGreaterThan(0.3);
  const seen = structuredClone(s);
  const shields = (c: string) => /^(platano|acero|olmo|ippocastano)#/.test(c);
  seen.discard = Object.keys(seen.ruleset.cards).filter(shields);
  seen.deck = seen.deck.filter((c) => !shields(c));
  seen.players[1]!.hand = ['tiglio#1', 'tiglio#2', 'tiglio#3'];
  expect(risk(seen)).toBe(0);
  expect(blockChance(makeContext(viewFor(s, 1)), 0)).toBeGreaterThan(0.7); // Cave 的专属技能还没用
});

test('暴风雨付法随局面变化', () => {
  const choice = (hand: string[], points: number, round: number) => {
    const s = resolve(setup({ parks: ['cave', 'sempione', 'stella'], round, event: 'temporale', hands: [hand, [], []], planted: [['farnia', 'ontano'], [], []] })).state;
    s.players[0]!.abilityUsed = true;
    s.players[0]!.eventPoints = points;
    const a = pick(s);
    return a.type === 'storm_pay' ? a.discard.length : -1;
  };
  const all = new Set([choice(['cedro', 'platano', 'taxodio'], 4, 6), choice(['taxodio', 'salice'], 4, 2), choice(['cedro', 'cedro', 'ginkgo', 'platano'], 4, 3), choice(['taxodio', 'cedro'], 4, 1)]);
  expect(all.size).toBeGreaterThan(1);
});
