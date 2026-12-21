import { expect, test } from 'vitest';
import { createRuleset, gameResult, scoreOf } from '../src/engine/index.ts';
import { play, settle, setup } from './helpers.ts';

const nord = { park: 'nord', planted: ['platano#1', 'farnia#1', 'farnia#2', 'betulla#1', 'acero#1'], eventPoints: 3, milestonePoints: 2 };

test('第7节用例：14分', () => {
  const s = scoreOf(createRuleset(), nord, 0);
  expect(s).toMatchObject({ planted: 5, milestones: 2, events: 3, hand: 0, total: 14 });
  expect(s.goals.map((g) => [g.attribute, g.count, g.points])).toEqual([['bosco', 3, 3], ['habitat', 2, 1]]);
});

test('第7节用例：按实际流程种下，共触发四次里程碑', () => {
  let s = setup({ parks: ['nord', 'sempione', 'stella'], hands: [['acero', 'betulla']], planted: [['platano', 'farnia', 'farnia'], [], []] });
  s.players[0]!.eventPoints = 3;
  s = play(s, { type: 'ability', ability: 'extra_plant' }, { type: 'plant', card: 'acero#1' }).state;
  expect(s.milestones.map((m) => m.attribute).sort()).toEqual(['bosco', 'habitat', 'ombra']);
  s = play(s, { type: 'milestone', attribute: 'bosco', choice: 'points' }).state;
  s = settle(s, 'ability');
  s = play(s, { type: 'plant', card: 'betulla#1' }).state;
  expect(s.milestones.map((m) => m.attribute)).toEqual(['ornamento']);
  s = settle(s, 'ability');
  expect(scoreOf(s.ruleset, s.players[0]!, 0).total).toBe(14);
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

