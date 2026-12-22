import { waitingFor } from './legal.ts';
import type {
  Attribute, CardId, EventId, GameEvent, GameState, MilestoneChoice, NextStep, ParkId, Pending, Phase, PlayerId, Ruleset, Use,
} from './types.ts';

export interface PublicPlayer {
  park: ParkId;
  planted: readonly CardId[];
  /** 扣下的牌：方向公开；牌面只有本人在亮牌前知道。 */
  placed: readonly { use: Use; card: CardId | null }[];
  eventPoints: number;
  milestones: Readonly<Partial<Record<Attribute, MilestoneChoice>>>;
  milestonePoints: number;
  abilityUsed: boolean;
  perkUses: Readonly<Partial<Record<Attribute, number>>>;
  handCount: number;
  fresh: readonly CardId[];
  trades: number;
  called: boolean;
  exchanged: boolean;
  extraPlants: number;
  doneTrading: boolean;
  ready: boolean;
}

/** 某位玩家应当知道的全部信息。电脑玩家和界面只能读取它，不能读取 GameState。 */
export interface PlayerView {
  ruleset: Ruleset;
  me: PlayerId;
  waiting: readonly PlayerId[];
  round: number;
  phase: Phase;
  next: NextStep | null;
  /** 开局种植期间尚未公布，为 null。 */
  startPlayer: PlayerId | null;
  /** 喊价的响应：喊价者在所有人答完后才看到全部，其他人只看到自己的。 */
  pending: Pending | null;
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
  return {
    ruleset: s.ruleset,
    me,
    waiting: waitingFor(s),
    round: s.round,
    phase: s.phase,
    next: s.next,
    startPlayer: s.phase === 'opening' ? null : s.startPlayer,
    pending: p?.type === 'call' || (p?.type === 'call_choice' && p.from !== me) ? { ...p, answers: p.answers.filter((o) => o.player === me) }
      : p?.type === 'storm' ? { ...p, chosen: p.chosen.map((c, i) => (i === me ? c : null)) }
      : p?.type === 'opening' ? { ...p, chosen: p.chosen.map((c, i) => (i === me ? c : null)) } : p,
    hand: mine.hand,
    players: s.players.map((q, i) => ({
      park: q.park, planted: q.planted,
      placed: q.placed.map(({ use, card }) => ({ use, card: i === me || s.phase !== 'commit' ? card : null })),
      eventPoints: q.eventPoints, milestones: q.milestones, milestonePoints: q.milestonePoints, abilityUsed: q.abilityUsed, perkUses: q.perkUses,
      handCount: q.hand.length, fresh: q.fresh, trades: q.trades, called: q.called, exchanged: q.exchanged, extraPlants: q.extraPlants,
      doneTrading: q.doneTrading, ready: q.ready,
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
    case 'trade_done':
      return { type: e.type, player: e.player, to: e.to, give: e.give };
    case 'passed_left':
      return { type: e.type, player: e.player, to: e.to };
    case 'drew':
    case 'events_seen':
      return { type: e.type, player: e.player };
    case 'placed':
      return { type: e.type, player: e.player, use: e.use };
    default:
      throw new Error(`事件 ${e.type} 缺少隐藏规则`);
  }
}
