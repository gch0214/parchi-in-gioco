import { expect, test } from 'vitest';
import { applyAction, createRuleset, currentActor, legalActions, newGame, replay } from '../src/engine/index.ts';
import { allCards, kind, randomGame } from './helpers.ts';

const seen = new Set<string>();
let reshuffles = 0;

// 共 4 × 250 = 1000 局
test.each([3, 4, 5, 6])('%i人：250局随机对局，牌数守恒、技能和里程碑各一次、苗圃补足、能结束', (playerCount) => {
  const ruleset = createRuleset();
  const all = Object.keys(ruleset.cards).sort();
  for (let seed = 0; seed < 250; seed++) {
    const milestones = new Set<string>();
    const abilityUses = new Map<number, number>();
    const end = randomGame({ playerCount, seed, ruleset }, (s, events) => {
      if (allCards(s).sort().join() !== all.join()) throw new Error('牌数不守恒');
      if (s.nursery.length < 3 && s.phase !== 'opening') expect(s.deck.length + s.discard.length).toBe(0);
      for (const e of events) {
        if (e.type === 'ability_used') abilityUses.set(e.player, (abilityUses.get(e.player) ?? 0) + 1);
        if (e.type === 'deck_reshuffled') reshuffles++;
        if (e.type === 'milestone') {
          const key = `${e.player}:${e.attribute}`;
          if (milestones.has(key)) throw new Error('里程碑重复触发');
          milestones.add(key);
        }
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
    'discard', 'milestone_ability', 'milestone_points', 'open', 'end_turn', 'event_bonus', 'exchange', 'extra_plant', 'lose_planted', 'order_events', 'plant',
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
