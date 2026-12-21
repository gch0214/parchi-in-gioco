import {
  applyAction, createRuleset, currentActor, legalActions, newGame, nextInt, seedToState,
  type Action, type CardId, type EventId, type GameEvent, type GameState, type NewGameOptions, type ParkId, type PlayerId, type Ruleset, type Attribute, type MilestoneChoice,
} from '../src/engine/index.ts';

export function allCards(s: GameState): CardId[] {
  return [...s.deck, ...s.discard, ...s.nursery, ...s.players.flatMap((p) => [...p.hand, ...p.planted])];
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
  /** 各座位已作出的里程碑选择。 */
  milestones?: Partial<Record<Attribute, MilestoneChoice>>[];
}

/** 摆出一个局面，停在第一轮起始玩家的行动阶段（已抽牌）。其余牌全部放回牌堆。 */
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
  s.eventDeck = Object.keys(ruleset.events).filter((e) => e !== s.currentEvent).slice(0, ruleset.config.rounds - 1);
  s.startPlayer = o.start ?? 0;
  s.round = 1;
  s.phase = 'turn';
  s.cursor = 0;
  s.pending = null;
  const effect = ruleset.events[s.currentEvent]!.effect;
  s.turn = {
    exchangeOpen: !effect.block_nursery_trade,
    actionLeft: true, extraPlants: effect.type === 'extra_plant' ? effect.cards : 0, acted: false,
  };
  return s;
}

/** 开局并完成开局种植（各选第一张）。 */
export function opened(opts: NewGameOptions): GameState {
  let s = newGame(opts).state;
  while (s.pending?.type === 'opening') s = applyAction(s, legalActions(s)[0]!).state;
  return s;
}

export function play(s: GameState, ...actions: Action[]): { state: GameState; events: GameEvent[] } {
  const events: GameEvent[] = [];
  for (const a of actions) {
    const r = applyAction(s, a);
    s = r.state;
    events.push(...r.events);
  }
  return { state: s, events };
}

/** 直接跳到本轮事件结算：假设最后一位玩家正要结束回合。 */
export function resolve(s: GameState): { state: GameState; events: GameEvent[] } {
  const t = structuredClone(s);
  t.cursor = t.players.length - 1;
  t.turn = { exchangeOpen: false, actionLeft: false, extraPlants: 0, acted: true };
  return applyAction(t, { type: 'end_turn' });
}

export function randomGame(opts: NewGameOptions, onStep?: (s: GameState, events: GameEvent[]) => void): GameState {
  let { state } = newGame(opts);
  const rng = { rng: seedToState(`bot-${opts.seed}`) };
  for (let i = 0; currentActor(state) !== null; i++) {
    if (i > 2000) throw new Error('对局没有结束');
    // 先抽动作类型再抽动作，避免组合数多的动作淹没其他动作
    const legal = legalActions(state);
    if (!legal.length) throw new Error('行动者没有合法动作');
    const kinds = [...new Set(legal.map(kind))];
    const k = kinds[nextInt(rng, kinds.length)];
    const options = legal.filter((a) => kind(a) === k);
    const r = applyAction(state, options[nextInt(rng, options.length)]!);
    state = r.state;
    onStep?.(state, r.events);
  }
  return state;
}

/** 把出现的里程碑全部选为 choice。 */
export function settle(s: GameState, choice: MilestoneChoice = 'points'): GameState {
  while (s.milestones.length) s = applyAction(s, legalActions(s).find((a) => a.type === 'milestone' && a.choice === choice)!).state;
  return s;
}

export function kind(a: Action): string {
  return a.type === 'skill' ? a.skill : a.type === 'milestone' ? `milestone_${a.choice}` : a.type === 'respond' ? `respond_${a.with}` : a.type;
}
export const kinds = (s: GameState): string[] => [...new Set(legalActions(s).map(kind))];
