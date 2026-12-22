import { expect, test } from 'vitest';
import { createRuleset, gameResult, goalPoints, scoreOf } from '../src/engine/index.ts';
import { play, reveal, setup } from './helpers.ts';

const nord = { park: 'nord', planted: ['frassino#1', 'farnia#1', 'farnia#2', 'betulla#1', 'acero#1'], eventPoints: 3, milestonePoints: 2 };

test('计分用例（v0.8）：5＋3＋1＋2＋3＝14分', () => {
  const s = scoreOf(createRuleset(), nord, 0);
  expect(s).toMatchObject({ planted: 5, milestones: 2, events: 3, hand: 0, total: 14 });
  expect(s.goals.map((g) => [g.attribute, g.count, g.points])).toEqual([['bosco', 4, 3], ['habitat', 2, 1]]);
});

test('计分用例：按实际流程占领森林拿分', () => {
  const s = setup({ parks: ['nord', 'sempione', 'stella'], hands: [['acero']], planted: [['frassino', 'farnia', 'farnia', 'betulla'], [], []] });
  s.players[0]!.eventPoints = 3;
  const end = play(reveal(s, { 0: ['acero#1:plant'] }).state, [0, { type: 'milestone', attribute: 'bosco', choice: 'points' }]).state;
  expect(scoreOf(end.ruleset, end.players[0]!, 0).total).toBe(14);
});

test('每项目标2个得1分，3个及以上得3分；两项最多6分', () => {
  const rs = createRuleset();
  expect([0, 1, 2, 3, 4, 5].map((n) => goalPoints(rs, n))).toEqual([0, 0, 1, 3, 3, 3]);
  const both = scoreOf(rs, { ...nord, planted: ['farnia#1', 'farnia#2', 'olmo#1', 'olmo#2', 'farnia#3'] }, 0);
  expect(both.goals.map((g) => g.points)).toEqual([3, 3]);
});

test('剩余手牌每2张1分，向下取整；可关闭', () => {
  expect(scoreOf(createRuleset(), nord, 5).hand).toBe(2);
  expect(scoreOf(createRuleset({ config: { hand_cards_per_point: 0 } }), nord, 5).hand).toBe(0);
});

test('平分先比植物种类，再平则共享胜利', () => {
  const s = setup({
    parks: ['nord', 'sempione', 'montanelli'],
    planted: [['platano', 'platano'], ['farnia', 'pioppo_bianco'], ['acero', 'pino_nero']],
  });
  expect(gameResult(s).scores.map((x) => x.total)).toEqual([2, 2, 2]);
  expect(gameResult(s).winners).toEqual([1, 2]);
});

