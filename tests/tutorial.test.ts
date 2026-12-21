import { expect, test } from 'vitest';
import { sameAction, scoreOf } from '../src/engine/index.ts';
import { SCRIPT, Tutorial, TUTORIAL_STEPS } from '../src/ui/tutorial.ts';

test('教程走完整局：每个规定动作都合法，最终正好11分', () => {
  const t = new Tutorial();
  const facts: Record<string, unknown> = {};
  while (!t.finished) {
    const b = t.beat!;
    if (b.kind === 'do') expect(t.legal.some((a) => sameAction(a, b.action)), `${b.step} ${b.title}`).toBe(true);
    if (b.kind === 'say' && b.step === 3) facts.drew = t.view.hand.at(-1);
    if (b.kind === 'say' && b.step === 7) facts.first = t.view.players.map((p) => p.eventPoints);
    if (b.kind === 'say' && b.step === 11) facts.second = t.view.players.map((p) => p.eventPoints);
    t.next();
  }
  expect(facts).toEqual({ drew: 'ippocastano#1', first: [2, 0, 0], second: [4, 0, 0] });
  expect(t.over).toBe(true);
  const me = t.view.players[0]!;
  const s = scoreOf(t.view.ruleset, me, me.handCount);
  expect(s).toMatchObject({ planted: 3, milestones: 0, events: 4, hand: 0, total: 11 });
  expect(s.goals.map((g) => [g.attribute, g.points])).toEqual([['bosco', 3], ['habitat', 1]]);
  expect(me.milestones).toEqual({ bosco: 'ability', habitat: 'ability' });
  expect(t.view.players.slice(1).every((p) => Object.keys(p.milestones).length === 0)).toBe(true);
  expect(t.result!.winners).toEqual([0]);
});

test('教程可从任意一步恢复；只允许规定的动作；说明不超过两句', () => {
  const t = new Tutorial();
  for (let i = 0; i <= SCRIPT.length; i++) {
    const back = new Tutorial(i);
    expect([back.index, back.view]).toEqual([t.index, t.view]);
    if (t.beat?.kind === 'do') expect(t.legal.filter((a) => t.allows(a))).toHaveLength(1);
    t.next();
  }
  const talks = SCRIPT.flatMap((b) => (b.kind === 'auto' ? [] : [b]));
  for (const b of talks) expect(b.text.split('。').length - 1, b.text).toBeLessThanOrEqual(2);
  expect([...new Set(talks.map((b) => b.step))]).toEqual(Array.from({ length: TUTORIAL_STEPS - 1 }, (_, i) => i + 1)); // 第13步是结束页
});
