export type Version = 'v0.1' | 'v0.2';
export type Attribute = 'ombra' | 'bosco' | 'acqua' | 'ornamento' | 'pioniere' | 'habitat';
export type SkillId = 'protezione' | 'propagazione' | 'trapianto' | 'rigenerazione' | 'scambio';
export type PlantId = string;
export type ParkId = string;
export type EventId = string;
/** 一张实体牌，如 "farnia#2"。 */
export type CardId = string;
/** 座位号，从 0 开始；左侧玩家 = (座位 + 1) % 人数。 */
export type PlayerId = number;

// ---------- 数据与规则 ----------

export interface Plant {
  id: PlantId;
  zh: string;
  it: string;
  copies: number;
  skill: SkillId;
  attributes: readonly Attribute[];
}

export interface Park {
  id: ParkId;
  name: string;
  role: string;
  goals: readonly Attribute[];
  ability: string;
}

export type EventEffect = (
  | { type: 'most'; attribute: Attribute; points: number }
  | { type: 'most_attribute_types'; points: number }
  | { type: 'most_species'; points: number }
  | { type: 'threshold'; attribute: Attribute; min: number; points: number }
  | { type: 'penalty'; attribute: Attribute; points: number }
  | { type: 'discard'; cards: number; otherwise?: 'lose_one_planted'; otherwise_points?: number }
  | { type: 'extra_plant'; cards: number }
  | { type: 'pass_left_random'; cards: number }
  | { type: 'block_nursery_trade' }
) & { block_nursery_trade?: boolean };

export interface CityEvent {
  id: EventId;
  zh: string;
  it: string;
  effect: EventEffect;
}

export type AbilityRule =
  | { type: 'take_from_nursery'; requiresTrade?: boolean }
  | { type: 'event_bonus'; points: number }
  | { type: 'extra_plant'; cards: number }
  | { type: 'block' }
  | { type: 'take_from_discard' }
  | { type: 'order_events'; cards: number }
  | { type: 'exchange'; maxCards: number };

export interface Rules {
  minPlayers: number;
  maxPlayers: number;
  rounds: number;
  startingHand: number;
  nurserySize: number;
  durationMinutes: readonly number[];
  trade: { maxTradesPerRound: number; maxProposalsPerRound: number };
  scoring: {
    perPlanted: number;
    /** 取满足条件的最高一档，不累加。 */
    goalTiers: readonly { min: number; points: number }[];
    /** 每多少张剩余手牌得 1 分；null 表示不计分。 */
    handCardsPerPoint: number | null;
  };
  skills: Record<SkillId, { enabled: boolean; maxCards?: number }>;
  /** 某公园为 null 时，该局没有专属技能。 */
  abilities: Record<ParkId, AbilityRule | null>;
}

export interface Ruleset {
  version: Version;
  rules: Rules;
  plants: Readonly<Record<PlantId, Plant>>;
  parks: Readonly<Record<ParkId, Park>>;
  events: Readonly<Record<EventId, CityEvent>>;
  /** 牌 → 植物。 */
  cards: Readonly<Record<CardId, Plant>>;
}

// ---------- 状态 ----------

export interface PlayerState {
  park: ParkId;
  hand: CardId[];
  planted: CardId[];
  eventPoints: number;
  abilityUsed: boolean;
  /** 本轮已完成的交易次数 / 已提议的次数。 */
  trades: number;
  proposals: number;
  /** 发动 Portello 技能后，自己知道的后续事件（按公布顺序）。 */
  knownEvents: EventId[];
}

export type Phase = 'trade' | 'turn' | 'event' | 'over';

export interface TurnState {
  /** 尚可进行苗圃交换。 */
  exchangeOpen: boolean;
  /** 尚未使用“种植或发动技能”的那次行动。 */
  actionLeft: boolean;
  /** 尚可额外种植的张数。 */
  extraPlants: number;
  /** 已经种植或发动过技能；为真后才可结束回合。 */
  acted: boolean;
}

/** 等待某位玩家作出的决定。没有 pending 时，由当前阶段的 cursor 决定行动者。 */
export type Pending =
  | { type: 'trade_answer'; from: PlayerId; to: PlayerId; give: CardId }
  | { type: 'trade_confirm'; from: PlayerId; to: PlayerId; give: CardId; get: CardId }
  | { type: 'must_plant'; player: PlayerId }
  | { type: 'order_events'; player: PlayerId }
  | { type: 'trapianto'; from: PlayerId; to: PlayerId; own: CardId; theirs: CardId }
  | { type: 'event_discard'; queue: PlayerId[] }
  | { type: 'event_penalty'; queue: PlayerId[] }
  | { type: 'event_bonus'; queue: PlayerId[] };

export interface GameState {
  /** 只读引用，整局不变。 */
  ruleset: Ruleset;
  seed: string;
  rng: number;
  round: number;
  phase: Phase;
  startPlayer: PlayerId;
  /** 本阶段已轮到第几位（相对起始玩家）。 */
  cursor: number;
  turn: TurnState | null;
  pending: Pending | null;
  players: PlayerState[];
  /** 牌堆与事件堆：数组末尾是最上面一张。 */
  deck: CardId[];
  discard: CardId[];
  nursery: CardId[];
  eventDeck: EventId[];
  currentEvent: EventId;
  pastEvents: EventId[];
  log: LogEntry[];
}

export interface LogEntry {
  player: PlayerId;
  action: Action;
}

// ---------- 动作 ----------

export type Action =
  | { type: 'trade_pass' }
  | { type: 'trade_propose'; to: PlayerId; give: CardId }
  /** give 为 null 表示拒绝。 */
  | { type: 'trade_answer'; give: CardId | null }
  | { type: 'trade_confirm'; accept: boolean }
  | { type: 'exchange'; give: CardId; take: CardId }
  | { type: 'plant'; card: CardId }
  | { type: 'skill'; skill: 'propagazione'; card: CardId; take: CardId }
  | { type: 'skill'; skill: 'rigenerazione'; card: CardId; take: CardId }
  | { type: 'skill'; skill: 'trapianto'; card: CardId; own: CardId; target: PlayerId; theirs: CardId }
  | { type: 'skill'; skill: 'scambio'; card: CardId; give: CardId[]; take: CardId[] }
  | { type: 'ability'; ability: 'take_from_nursery'; take: CardId }
  | { type: 'ability'; ability: 'take_from_discard'; take: CardId }
  | { type: 'ability'; ability: 'exchange'; give: CardId[]; take: CardId[] }
  | { type: 'ability'; ability: 'extra_plant' }
  | { type: 'ability'; ability: 'order_events' }
  /** 按公布顺序排列。 */
  | { type: 'order_events'; order: EventId[] }
  | { type: 'end_turn' }
  /** 对移栽或负面事件的响应。 */
  | { type: 'respond'; with: 'pass' }
  | { type: 'respond'; with: 'protezione'; card: CardId }
  | { type: 'respond'; with: 'ability' }
  | { type: 'discard'; cards: CardId[] }
  | { type: 'lose_planted'; card: CardId }
  | { type: 'event_bonus'; use: boolean };

// ---------- 过程事件（供界面播报和模拟统计） ----------

export type EventBody =
  | { type: 'event_revealed'; round: number; event: EventId }
  | { type: 'trade_proposed'; player: PlayerId; to: PlayerId; give?: CardId }
  | { type: 'trade_failed'; player: PlayerId; to: PlayerId }
  | { type: 'trade_done'; player: PlayerId; to: PlayerId; give?: CardId; get?: CardId }
  | { type: 'drew'; player: PlayerId; card?: CardId }
  | { type: 'deck_reshuffled'; cards: number }
  | { type: 'exchanged'; player: PlayerId; give: CardId[]; take: CardId[] }
  | { type: 'planted'; player: PlayerId; card: CardId; from: 'hand' | 'nursery' | 'discard' }
  | { type: 'skill_used'; player: PlayerId; skill: SkillId; card: CardId }
  | { type: 'ability_used'; player: PlayerId; park: ParkId }
  | { type: 'took'; player: PlayerId; card: CardId; from: 'nursery' | 'discard' }
  | { type: 'events_seen'; player: PlayerId; events?: EventId[] }
  | { type: 'trapianto_declared'; player: PlayerId; to: PlayerId; own: CardId; theirs: CardId }
  | { type: 'trapianto_done'; player: PlayerId; to: PlayerId; own: CardId; theirs: CardId }
  | { type: 'blocked'; player: PlayerId; by: 'protezione' | 'ability'; what: 'trapianto' | 'event' }
  | { type: 'points'; player: PlayerId; points: number; reason: 'event' | 'ability' }
  | { type: 'discarded'; player: PlayerId; cards: CardId[] }
  | { type: 'lost_planted'; player: PlayerId; card: CardId }
  | { type: 'passed_left'; player: PlayerId; to: PlayerId; cards?: CardId[] }
  | { type: 'game_over' };

/** visibleTo 存在时，body 中的可选字段只对这些玩家公开；用 redactEvent 处理后再给界面。 */
export type GameEvent = EventBody & { visibleTo?: PlayerId[] };

export interface StepResult {
  state: GameState;
  events: GameEvent[];
}
