import { expect, test } from 'vitest';
import { currentActor, legalActions, sameAction, type Action, type GameState } from '../src/engine/index.ts';
import { complete, pickable, toggle, tokensOf, type Selection } from '../src/ui/select.ts';
import { ME, Session, type GameSetup } from '../src/ui/session.ts';
import { randomGame, setup } from './helpers.ts';

const base: GameSetup = { version: 'v0.2', playerCount: 4, seed: 'x', park: 'cave', style: 'full' };

test('逐张点选可以到达每一个合法动作，且不会选出别的动作', () => {
  const s = setup({ parks: ['forlanini', 'nord', 'stella'], hands: [['ginkgo', 'cedro', 'robinia', 'ontano']], planted: [['farnia', 'olmo'], ['tiglio'], ['acero']], nursery: ['salice', 'carpino', 'betulla'], discard: ['platano'] });
  const kind = (a: Action) => (a.type === 'skill' ? `${a.skill}:${a.card}` : a.type === 'exchange' ? `exchange:${a.give}` : a.type);
  for (const a of legalActions(s).filter((x) => x.type !== 'plant')) {
    const fixed = a.type === 'ability' ? [] : [tokensOf(a)[0]!];
    let sel: Selection = { prompt: '', confirm: true, picks: [], fixed, options: legalActions(s).filter((b) => kind(b) === kind(a)) };
    for (const t of tokensOf(a).filter((x) => !fixed.includes(x))) {
      expect(pickable(sel).has(t)).toBe(true);
      sel = toggle(sel, t);
    }
    expect(sameAction(complete(sel)!, a)).toBe(true);
  }
});

test('读档后局面和电脑走法与原局一致；所选公园归真人', () => {
  const play = (s: Session, steps: number): void => {
    for (let i = 0; i < steps && !s.over; i++) {
      const legal = s.legal;
      if (legal.length) s.apply(legal[i % legal.length]!);
      else s.stepAi();
    }
  };
  const a = new Session(base);
  expect(a.view.players[ME]!.park).toBe('cave');
  play(a, 40);
  const saved = JSON.parse(JSON.stringify(a.saved));
  const b = new Session(saved.setup, saved.log);
  expect(b.view).toEqual(a.view);
  play(a, 400);
  play(b, 400);
  expect(a.over && b.over).toBe(true);
});

test('播报不泄露他人的牌', () => {
  const s = new Session({ ...base, playerCount: 6 });
  while (!s.over) {
    const legal = s.legal;
    if (legal.length) s.apply(legal[0]!);
    else s.stepAi();
  }
  expect(s.result!.winners.length).toBeGreaterThan(0);
  expect(s.messages.filter((m) => /undefined|null|\[object/.test(m))).toEqual([]);
  for (const m of s.messages.filter((x) => x.includes('提议交易') && !x.includes('你'))) expect(m).not.toContain('出示');
  for (const m of s.messages.filter((x) => x.includes('抽到'))) expect(m).toMatch(/^你/);
});

test('随机对局中，真人的每个决定都至少有一个合法动作', () => {
  let last: GameState | null = null;
  randomGame({ playerCount: 3, seed: 'ui' }, (s) => {
    if (currentActor(s) === ME) expect(legalActions(s).length).toBeGreaterThan(0);
    last = s;
  });
  expect(last!.phase).toBe('over');
});
