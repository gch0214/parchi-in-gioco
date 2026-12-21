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
  | { type: 'storm'; discard: number; or_lose_planted: number }
  | { type: 'extra_plant'; cards: number }
  | { type: 'pass_left_random'; cards: number }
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

/** 里程碑选择“拿能力”后得到的长期能力。 */
export type MilestoneRule = { zh: string; text: string } & (
  | { type: 'draw_discard'; cards: number }
  | { type: 'nursery_exchange'; cards: number }
  | { type: 'shelter' }
  | { type: 'trades'; trades: number }
  | { type: 'draw_after_skill'; cards: number }
  | { type: 'event_count'; plus: number }
);

/** data/config.json 的结构。 */
export interface Config {
  players: number[];
  rounds: number;
  starting_hand: number;
  starting_planted: number;
  nursery: number;
  trades_per_round: number;
  points_per_plant: number;
  /** 数量 → 分数；取满足条件的最高一档，不累加。 */
  goal_points: Record<string, number>;
  milestone_enabled: boolean;
  milestone_threshold: number;
  milestone_points: number;
  /** 每多少张剩余手牌得1分；0 表示不计分。 */
  hand_cards_per_point: number;
}

/** data/abilities.json 的结构：能力和技能的参数。 */
export interface Abilities {
  milestones: Record<Attribute, MilestoneRule>;
  /** 为 null 时该公园没有专属技能。 */
  parks: Record<ParkId, AbilityRule | null>;
  skills: Record<SkillId, { enabled: boolean; maxCards?: number }>;
  nurseryExchangeCards: number;
  durationMinutes: number[];
}

export interface Ruleset {
  config: Config;
  abilities: Abilities;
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
  /** 各属性里程碑的选择；未触发则没有该项。 */
  milestones: Partial<Record<Attribute, MilestoneChoice>>;
  milestonePoints: number;
  abilityUsed: boolean;
  /** 本轮已完成的交易次数 / 已提议的次数。 */
  trades: number;
  proposals: number;
  /** 发动 Portello 技能后，自己知道的后续事件（按公布顺序）。 */
  knownEvents: EventId[];
}

export type MilestoneChoice = 'points' | 'ability';

export type Phase = 'opening' | 'trade' | 'turn' | 'event' | 'over';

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
  /** 开局种植；chosen 在全部选完前保密。 */
  | { type: 'opening'; queue: PlayerId[]; chosen: (CardId[] | null)[] }
  /** 森林能力：多抽之后弃牌。 */
  | { type: 'draw_discard'; player: PlayerId; cards: number }
  | { type: 'storm'; queue: PlayerId[] }
  | { type: 'event_bonus'; queue: PlayerId[] };

/** turn：继续当前回合；skill：先结算“发动技能后抽牌”，再继续回合；start：开始第一轮。 */
export type Resume = 'turn' | 'skill' | 'start';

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
  /** 等待选择的里程碑，优先于其他决定；全部选完后从 resume 继续。 */
  milestones: { player: PlayerId; attribute: Attribute }[];
  resume: Resume | null;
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
  | { type: 'open'; cards: CardId[] }
  | { type: 'milestone'; attribute: Attribute; choice: MilestoneChoice }
  | { type: 'trade_pass' }
  | { type: 'trade_propose'; to: PlayerId; give: CardId }
  /** give 为 null 表示拒绝。 */
  | { type: 'trade_answer'; give: CardId | null }
  | { type: 'trade_confirm'; accept: boolean }
  | { type: 'exchange'; give: CardId[]; take: CardId[] }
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
  | { type: 'lose_planted'; cards: CardId[] }
  | { type: 'event_bonus'; use: boolean };

// ---------- 过程事件（供界面播报和模拟统计） ----------

export type EventBody =
  | { type: 'opened'; player: PlayerId; cards: CardId[] }
  | { type: 'milestone'; player: PlayerId; attribute: Attribute; choice: MilestoneChoice }
  /** 长期能力实际发挥了作用。 */
  | { type: 'perk'; player: PlayerId; attribute: Attribute }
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
  | { type: 'lost_planted'; player: PlayerId; cards: CardId[] }
  | { type: 'passed_left'; player: PlayerId; to: PlayerId; cards?: CardId[] }
  | { type: 'game_over' };

/** visibleTo 存在时，body 中的可选字段只对这些玩家公开；用 redactEvent 处理后再给界面。 */
export type GameEvent = EventBody & { visibleTo?: PlayerId[] };

export interface StepResult {
  state: GameState;
  events: GameEvent[];
}
