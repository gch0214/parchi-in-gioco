import { expect, test } from 'vitest';
import { applyAction, createRuleset, currentActor, legalActions, newGame, replay, type Version } from '../src/engine/index.ts';
import { allCards, kind, randomGame } from './helpers.ts';

const GAMES = 60;
const cases = (['v0.1', 'v0.2'] as Version[]).flatMap((v) => [3, 4, 5, 6].map((n) => [v, n] as const));
const seen = new Set<string>();
let reshuffles = 0;

test.each(cases)('%s，%i人：随机对局牌数守恒、技能一次、苗圃补足、能结束', (version, playerCount) => {
  const ruleset = createRuleset(version);
  const all = Object.keys(ruleset.cards).sort();
  for (let seed = 0; seed < GAMES; seed++) {
    const abilityUses = new Map<number, number>();
    const end = randomGame({ playerCount, seed, ruleset }, (s, events) => {
      expect(allCards(s).sort()).toEqual(all);
      if (s.nursery.length < 3) expect(s.deck.length + s.discard.length).toBe(0);
      for (const e of events) {
        if (e.type === 'ability_used') abilityUses.set(e.player, (abilityUses.get(e.player) ?? 0) + 1);
        if (e.type === 'deck_reshuffled') reshuffles++;
      }
    });
    for (const n of abilityUses.values()) expect(n).toBe(1);
    expect(end.round).toBe(5);
    expect(end.pastEvents).toHaveLength(5);
    for (const { action } of end.log) seen.add(action.type === 'ability' ? action.ability : kind(action));
  }
});

test('随机对局覆盖了所有动作，并发生过重洗', () => {
  expect([...seen].sort()).toEqual([
    'discard', 'end_turn', 'event_bonus', 'exchange', 'extra_plant', 'lose_planted', 'order_events', 'plant',
    'propagazione', 'respond_ability', 'respond_pass', 'respond_protezione', 'rigenerazione', 'scambio',
    'take_from_discard', 'take_from_nursery', 'trade_answer', 'trade_confirm', 'trade_pass', 'trade_propose', 'trapianto',
  ].sort());
  expect(reshuffles).toBeGreaterThan(0);
});

test('同一种子加同一动作序列，结果完全一致', () => {
  for (let seed = 0; seed < 20; seed++) {
    const opts = { playerCount: 5, seed };
    const end = randomGame(opts);
    expect(replay(opts, JSON.parse(JSON.stringify(end.log)))).toEqual(end);
  }
  expect(newGame({ playerCount: 5, seed: 1 }).state.deck).not.toEqual(newGame({ playerCount: 5, seed: 2 }).state.deck);
});

test('applyAction 不修改传入的状态', () => {
  let s = newGame({ playerCount: 4, seed: 3 }).state;
  for (let i = 0; currentActor(s) !== null; i++) {
    const before = structuredClone(s);
    const legal = legalActions(s);
    const next = applyAction(s, legal[i % legal.length]!).state;
    expect(s).toEqual(before);
    s = next;
  }
});
