import {
  applyAction, createRuleset, legalActions, newGame, nextInt, seedToState, SYSTEM, waitingFor,
  type Action, type CardId, type EventId, type GameEvent, type GameState, type NewGameOptions, type ParkId, type PlayerId, type Ruleset, type Attribute, type MilestoneChoice, type Phase, type Use,
} from '../src/engine/index.ts';

export function allCards(s: GameState): CardId[] {
  return [...s.deck, ...s.discard, ...s.nursery, ...s.players.flatMap((p) => [...p.hand, ...p.planted, ...p.placed.map((x) => x.card)])];
}

export interface Setup {
  ruleset?: Ruleset;
  parks?: ParkId[];
  event?: EventId;
  /** 各座位的手牌、已种植；写植物 id 或具体牌。 */
  hands?: string[][];
  planted?: string[][];
  nursery?: string[];
  discard?: string[];
  /** 从上到下。 */
  deckTop?: string[];
  emptyDeck?: boolean;
  start?: PlayerId;
  /** 默认 trade。 */
  phase?: 'trade' | 'commit';
  /** 已公布过的轮数，默认第1轮。 */
  round?: number;
  /** 各座位已作出的里程碑选择。 */
  milestones?: Partial<Record<Attribute, MilestoneChoice>>[];
}

/** 摆出一个局面，停在交易阶段（已抽牌）或扣牌阶段。其余牌全部放回牌堆。 */
export function setup(o: Setup): GameState {
  const ruleset = o.ruleset ?? createRuleset();
  const parks = o.parks ?? ['nord', 'forlanini', 'stella'];
  const s = structuredClone(newGame({ playerCount: parks.length, seed: 1, ruleset, parks }).state);
  const pool = Object.keys(ruleset.cards);
  const take = (id: string): CardId => {
    const i = pool.findIndex((c) => c === id || c.startsWith(`${id}#`));
    if (i < 0) throw new Error(`没有可用的牌 ${id}`);
    return pool.splice(i, 1)[0]!;
  };
  s.players.forEach((p, i) => {
    p.hand = (o.hands?.[i] ?? []).map(take);
    p.planted = (o.planted?.[i] ?? []).map(take);
    p.milestones = o.milestones?.[i] ?? {};
  });
  s.nursery = (o.nursery ?? []).map(take);
  s.discard = (o.discard ?? []).map(take);
  const top = (o.deckTop ?? []).map(take);
  // 牌堆为空的局面，多余的牌移出游戏
  s.deck = o.emptyDeck ? [] : [...pool, ...top.reverse()];
  s.currentEvent = o.event ?? 'topi';
  s.round = o.round ?? 1;
  s.eventDeck = Object.keys(ruleset.events).filter((e) => e !== s.currentEvent).slice(0, ruleset.config.rounds - s.round);
  s.startPlayer = o.start ?? 0;
  s.phase = o.phase ?? 'trade';
  s.pending = null;
  const { effect } = ruleset.events[s.currentEvent]!;
  for (const p of s.players) {
    p.extraPlants = effect.type === 'extra_plant' ? effect.cards : 0;
    p.doneTrading = s.phase === 'commit';
  }
  return s;
}

/** 开局并完成开局种植（各选第一张）。 */
export function opened(opts: NewGameOptions): GameState {
  let s = newGame(opts).state;
  while (s.pending?.type === 'opening') s = act(s, waitingFor(s)[0]!, 'first').state;
  return s;
}

function act(s: GameState, player: PlayerId, a: Action | 'first') {
  return applyAction(s, player, a === 'first' ? legalActions(s, player)[0]! : a);
}

export type Step = [PlayerId, Action];
export interface Played { state: GameState; events: GameEvent[] }

export function play(s: GameState, ...steps: Step[]): Played {
  const events: GameEvent[] = [];
  for (const [player, a] of steps) {
    const r = applyAction(s, player, a);
    s = r.state;
    events.push(...r.events);
  }
  return { state: s, events };
}

/** 直接亮牌：各座位扣下的牌写成“牌:用途”，没写的座位视为没扣牌。 */
export function reveal(s: GameState, placed: Record<number, string[]>): Played {
  const t = structuredClone(s);
  t.phase = 'commit';
  t.players.forEach((p, i) => {
    p.doneTrading = p.ready = true;
    for (const x of placed[i] ?? []) {
      const [card, use] = x.split(':') as [CardId, Use];
      p.hand.splice(p.hand.indexOf(card), 1);
      p.placed.push({ card, use });
    }
  });
  t.next = 'reveal';
  return applyAction(t, SYSTEM, { type: 'advance' });
}

/** 直接结算本轮事件。 */
export function resolve(s: GameState): Played {
  const t = structuredClone(s);
  Object.assign(t, { phase: 'reveal' satisfies Phase, next: 'event', pending: null });
  return applyAction(t, SYSTEM, { type: 'advance' });
}

export const advance = (s: GameState): Played => applyAction(s, SYSTEM, { type: 'advance' });

export function randomGame(opts: NewGameOptions, onStep?: (s: GameState, events: GameEvent[]) => void): GameState {
  let { state } = newGame(opts);
  const rng = { rng: seedToState(`bot-${opts.seed}`) };
  const pick = <T>(xs: readonly T[]): T => xs[nextInt(rng, xs.length)]!;
  for (let i = 0; waitingFor(state).length > 0; i++) {
    if (i > 3000) throw new Error('对局没有结束');
    // 偶尔让已确认扣牌的玩家撤回
    const back = nextInt(rng, 12) === 0 ? state.players.flatMap((_, p) => (legalActions(state, p)[0]?.type === 'unready' ? [p] : [])) : [];
    const player = pick(back.length ? back : waitingFor(state));
    // 先抽动作类型再抽动作，避免组合数多的动作淹没其他动作
    const legal = legalActions(state, player);
    if (!legal.length) throw new Error('被等待的玩家没有合法动作');
    const k = pick([...new Set(legal.map(kind))]);
    const r = applyAction(state, player, pick(legal.filter((a) => kind(a) === k)));
    state = r.state;
    onStep?.(state, r.events);
  }
  return state;
}

export function kind(a: Action): string {
  return a.type === 'skill' ? a.skill : a.type === 'milestone' ? `milestone_${a.choice}` : a.type === 'respond' ? `respond_${a.with}`
    : a.type === 'place' ? `place_${a.use}` : a.type === 'ability' ? a.ability : a.type;
}
export const kinds = (s: GameState, player = 0): string[] => [...new Set(legalActions(s, player).map(kind))];
