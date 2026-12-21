import { expect, test } from 'vitest';
import { chooseAction } from '../src/ai/index.ts';
import { applyAction, createRuleset, legalActions, viewFor, type GameState } from '../src/engine/index.ts';
import { mergeReports, playGame, simulate } from '../sim/simulate.ts';
import { setup } from './helpers.ts';

const pick = (s: GameState, player = 0) => chooseAction(viewFor(s, player), legalActions(s), 'full', { rng: 1 });

test.each(['v0.1', 'v0.2'] as const)('%s：两种电脑玩家都能打完3–6人局，且同种子结果相同', (version) => {
  const ruleset = createRuleset(version);
  for (const players of [3, 4, 5, 6]) for (const style of ['greedy', 'full'] as const) for (let i = 0; i < 4; i++) {
    const o = { ruleset, players, style, seed: `t${i}` };
    const a = playGame(o);
    expect(a.phase).toBe('over');
    expect(playGame(o)).toEqual(a);
  }
});

test('电脑玩家的选择不受隐藏信息影响', () => {
  const s = setup({ hands: [['farnia', 'cedro', 'robinia'], ['olmo', 'acero']], planted: [['olmo'], ['farnia'], []], nursery: ['salice', 'tiglio', 'carpino'] });
  const other = structuredClone(s);
  other.deck.reverse();
  other.eventDeck.reverse();
  const swap = other.players[1]!.hand;
  other.players[1]!.hand = other.deck.splice(0, 2);
  other.deck.push(...swap);
  expect(pick(other)).toEqual(pick(s));
});

test('电脑玩家种下完成目标的牌，并用庇护保住要紧的植物', () => {
  const s = setup({ parks: ['cave', 'sempione', 'portello'], event: 'lavori_pubblici', hands: [['farnia', 'platano']], planted: [['olmo', 'farnia'], [], []] });
  s.round = 5;
  expect(pick(s)).toEqual({ type: 'plant', card: 'farnia#1' });

  const t = setup({ parks: ['portello', 'nord', 'cave'], hands: [['robinia'], ['platano']], planted: [['cedro'], ['farnia', 'olmo', 'farnia'], []] });
  const asked = applyAction(t, { type: 'skill', skill: 'trapianto', card: 'robinia#1', own: 'cedro#1', target: 1, theirs: 'olmo#1' }).state;
  expect(pick(asked, 1)).toEqual({ type: 'respond', with: 'protezione', card: 'platano#1' });
});

test('模拟统计自洽，分片合并等于相加', () => {
  const o = { ruleset: createRuleset('v0.2'), players: 4, games: 20, style: 'full' as const };
  const a = simulate({ ...o, seed: 'a' });
  const b = simulate({ ...o, seed: 'b' });
  const m = mergeReports([a, b]);
  const parks = Object.values(m.parks);
  expect(parks.reduce((x, p) => x + p.games, 0)).toBe(160);
  expect(parks.reduce((x, p) => x + p.wins, 0)).toBeCloseTo(40);
  expect(m.seatWins.reduce((x, y) => x + y)).toBeCloseTo(40);
  expect([m.games, m.players]).toEqual([40, 4]);
  expect(m.skills.propagazione).toBe(a.skills.propagazione + b.skills.propagazione);
});
