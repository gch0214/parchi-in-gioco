import { expect, test } from 'vitest';
import { createRuleset, gameResult, scoreOf } from '../src/engine/index.ts';
import { setup } from './helpers.ts';

const nord = { park: 'nord', planted: ['platano#1', 'farnia#1', 'farnia#2', 'betulla#1', 'acero#1'], eventPoints: 3 };

test('第6节用例', () => {
  const v2 = scoreOf(createRuleset('v0.2'), nord, 0);
  expect(v2).toMatchObject({ planted: 5, events: 3, hand: 0, total: 12 });
  expect(v2.goals.map((g) => [g.attribute, g.count, g.points])).toEqual([['bosco', 3, 3], ['habitat', 2, 1]]);
  const v1 = scoreOf(createRuleset('v0.1'), nord, 0);
  expect(v1.goals.map((g) => g.points)).toEqual([2, 2]);
  expect(v1.total).toBe(12);
});

test('剩余手牌：v0.2 每2张1分向下取整，v0.1 不计', () => {
  expect(scoreOf(createRuleset('v0.2'), nord, 5).hand).toBe(2);
  expect(scoreOf(createRuleset('v0.1'), nord, 5).hand).toBe(0);
});

test('平分先比植物种类，再平则共享胜利', () => {
  // 三人均为2分且无目标达成；玩家0只有1种，玩家1、2各2种
  const s = setup({
    parks: ['nord', 'sempione', 'montanelli'],
    planted: [['platano', 'platano'], ['farnia', 'pioppo_bianco'], ['acero', 'pino_nero']],
  });
  const r = gameResult(s);
  expect(r.scores.map((x) => x.total)).toEqual([2, 2, 2]);
  expect(r.winners).toEqual([1, 2]);
});
