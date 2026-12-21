import { expect, test } from 'vitest';
import { applyAction, ATTRIBUTES, createRuleset, legalActions, newGame, replay, slotsLeft, waitingFor } from '../src/engine/index.ts';
import { tradeLimit } from '../src/engine/legal.ts';
import { allCards, kind, randomGame } from './helpers.ts';

const seen = new Set<string>();
let reshuffles = 0;
let missed = 0;

// 共 4 × 250 = 1000 局
test.each([3, 4, 5, 6])('%i人：250局随机对局，牌数守恒、技能一次、里程碑不超名额、苗圃补足、能结束', (playerCount) => {
  const ruleset = createRuleset();
  const all = Object.keys(ruleset.cards).sort().join();
  for (let seed = 0; seed < 250; seed++) {
    const claims = new Set<string>();
    const perRound = new Set<string>();
    const abilityUses = new Map<number, number>();
    const end = randomGame({ playerCount, seed, ruleset }, (s, events) => {
      if (allCards(s).sort().join() !== all) throw new Error('牌数不守恒');
      if (s.nursery.length < 3 && s.phase !== 'opening' && s.deck.length + s.discard.length > 0) throw new Error('苗圃没有补足');
      if (s.phase === 'trade' && s.players.some((p) => p.placed.length > 0)) throw new Error('扣下的牌没有结算');
      if (s.phase === 'trade' && s.players.some((p, i) => p.trades > tradeLimit(s, i))) throw new Error('成交次数超出上限');
      for (const e of events) {
        if (e.type === 'ability_used') abilityUses.set(e.player, (abilityUses.get(e.player) ?? 0) + 1);
        if (e.type === 'deck_reshuffled') reshuffles++;
        if (e.type === 'milestone_missed') missed++;
        if (e.type === 'milestone') {
          for (const [set, key] of [[claims, `${e.player}:${e.attribute}`], [perRound, `${e.player}:${s.round}`]] as const) {
            if (set.has(key)) throw new Error('里程碑重复占领');
            set.add(key);
          }
          if (ATTRIBUTES.some((a) => slotsLeft(ruleset, s.players, a) < 0)) throw new Error('里程碑超出名额');
        }
      }
    });
    for (const n of abilityUses.values()) expect(n).toBe(1);
    expect([end.round, end.pastEvents.length]).toEqual([6, 6]);
    for (const { action } of end.log) seen.add(action.type === 'ability' && action.ability === 'exchange' ? 'ability_exchange' : action.type === 'ability' ? `ability_${action.ability}` : kind(action));
  }
}, 60_000);

test('随机对局覆盖了所有动作，并发生过重洗和名额落空', () => {
  expect([...seen].sort()).toEqual([
    'open', 'discard', 'milestone_ability', 'milestone_points', 'milestone_pass', 'call', 'call_answer', 'call_choose', 'exchange', 'trade_done', 'skip_ability',
    'place_plant', 'place_skill', 'unplace', 'ready', 'unready', 'order_events', 'propagazione', 'rigenerazione', 'trapianto', 'scambio', 'skip_skill', 'plant', 'skip_plant', 'skill_draw',
    'respond_pass', 'respond_protezione', 'respond_ability', 'storm_pay', 'event_bonus', 'advance',
    'ability_refresh_nursery', 'ability_draw_discard', 'ability_order_events', 'ability_swap_discard', 'ability_exchange', 'ability_discard_extra_plant',
  ].sort());
  expect(Math.min(reshuffles, missed)).toBeGreaterThan(0);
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
  for (let i = 0; i < 400 && waitingFor(s).length > 0; i++) {
    const before = structuredClone(s);
    const player = waitingFor(s)[0]!;
    const legal = legalActions(s, player);
    const next = applyAction(s, player, legal[(i * 7) % legal.length]!).state;
    expect(s).toEqual(before);
    s = next;
  }
});
