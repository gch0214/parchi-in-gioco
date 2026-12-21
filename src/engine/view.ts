import { currentActor } from './legal.ts';
import type { Attribute, CardId, MilestoneChoice, EventId, GameEvent, GameState, ParkId, Pending, Phase, PlayerId, Ruleset, TurnState } from './types.ts';

export interface PublicPlayer {
  park: ParkId;
  planted: readonly CardId[];
  eventPoints: number;
  milestones: Readonly<Partial<Record<Attribute, MilestoneChoice>>>;
  milestonePoints: number;
  abilityUsed: boolean;
  handCount: number;
  trades: number;
}

/** 某位玩家应当知道的全部信息。电脑玩家和界面只能读取它，不能读取 GameState。 */
export interface PlayerView {
  ruleset: Ruleset;
  me: PlayerId;
  actor: PlayerId | null;
  round: number;
  phase: Phase;
  startPlayer: PlayerId;
  turn: TurnState | null;
  /** 与己无关的交易只显示双方，不显示牌。 */
  pending: Pending | { type: 'trade_hidden'; from: PlayerId; to: PlayerId } | null;
  /** 等待选择的里程碑（公开信息）。 */
  milestones: readonly { player: PlayerId; attribute: Attribute }[];
  hand: readonly CardId[];
  players: PublicPlayer[];
  nursery: readonly CardId[];
  discard: readonly CardId[];
  deckCount: number;
  currentEvent: EventId;
  pastEvents: readonly EventId[];
  eventsLeft: number;
  /** 仅 Portello 技能可得知，按公布顺序。 */
  knownEvents: readonly EventId[];
}

export function viewFor(s: GameState, me: PlayerId): PlayerView {
  const mine = s.players[me];
  if (!mine) throw new Error(`没有玩家 ${me}`);
  const p = s.pending;
  const hidden = (p?.type === 'trade_answer' || p?.type === 'trade_confirm') && p.from !== me && p.to !== me;
  return {
    ruleset: s.ruleset,
    me,
    actor: currentActor(s),
    round: s.round,
    phase: s.phase,
    startPlayer: s.startPlayer,
    turn: s.turn,
    pending: hidden ? { type: 'trade_hidden', from: p.from, to: p.to }
      : p?.type === 'opening' ? { ...p, chosen: p.chosen.map((c, i) => (i === me ? c : null)) } : p,
    milestones: s.milestones,
    hand: mine.hand,
    players: s.players.map((q) => ({
      park: q.park, planted: q.planted, eventPoints: q.eventPoints,
      milestones: q.milestones, milestonePoints: q.milestonePoints, abilityUsed: q.abilityUsed,
      handCount: q.hand.length, trades: q.trades,
    })),
    nursery: s.nursery,
    discard: s.discard,
    deckCount: s.deck.length,
    currentEvent: s.currentEvent,
    pastEvents: s.pastEvents,
    eventsLeft: s.eventDeck.length,
    knownEvents: mine.knownEvents,
  };
}

/** 去掉该玩家不应看到的字段。 */
export function redactEvent(e: GameEvent, viewer: PlayerId): GameEvent {
  if (!e.visibleTo || e.visibleTo.includes(viewer)) return e;
  switch (e.type) {
    case 'trade_proposed':
      return { type: e.type, player: e.player, to: e.to };
    case 'trade_done':
      return { type: e.type, player: e.player, to: e.to };
    case 'drew':
    case 'events_seen':
      return { type: e.type, player: e.player };
    case 'passed_left':
      return { type: e.type, player: e.player, to: e.to };
    default:
      throw new Error(`事件 ${e.type} 缺少隐藏规则`);
  }
}
