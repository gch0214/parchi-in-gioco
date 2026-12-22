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
  /** 专属技能的使用时机（说明文字）。 */
  when: string;
}

export type EventEffect = (
  | { type: 'most'; attribute: Attribute; points: number }
  | { type: 'most_attribute_types'; points: number }
  | { type: 'storm'; costs: number; options: readonly ('discard_1' | 'lose_1_point')[] }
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
  | { type: 'refresh_nursery' }
  | { type: 'event_bonus'; points: number }
  | { type: 'discard_extra_plant'; discard: number; cards: number }
  | { type: 'draw_discard'; cards: number }
  | { type: 'block' }
  | { type: 'swap_discard' }
  | { type: 'order_events'; cards: number }
  | { type: 'exchange'; maxCards: number };

/** 里程碑选择“拿能力”后得到的长期能力。finalPoints：终局时能力仍然生效，另加几分。 */
export type MilestoneRule = { zh: string; text: string; finalPoints?: number } & (
  /** last：等所有人都抽完牌，才轮到多抽的。 */
  | { type: 'draw_discard'; cards: number; last: boolean }
  | { type: 'nursery_exchange'; cards: number }
  /** 本轮横放种下的牌，亮牌后可有一张与苗圃互换。 */
  | { type: 'swap_planted' }
  /** stormDiscount：暴风雨少付几份代价。 */
  | { type: 'shelter'; stormDiscount: number }
  /** points：每轮第一次成交得几分；maxPoints：每局最多得几分，0 为不限。 */
  | { type: 'trades'; trades: number; points: number; maxPoints: number }
  /** uses：每局最多用几次；0 为不限。 */
  | { type: 'draw_after_skill'; cards: number; uses: number }
  /** uses：加成起作用（没有它就不得分，或要与别人平分）才算用一次。 */
  | { type: 'event_count'; plus: number; uses: number }
  /** 关闭这项能力，仅供开关对比。 */
  | { type: 'none' }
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
  /** 人数 → 每种属性的里程碑名额，拿能力和拿分共用。 */
  milestone_slots: Record<string, number>;
  /** 每人每轮最多占领几个。 */
  milestones_per_round: number;
  milestone_ability_threshold: number;
  milestone_points_threshold: number;
  milestone_points: number;
  /** 自己公园目标的属性，里程碑能不能拿分。 */
  milestone_points_own_goals: boolean;
  /** 每多少张剩余手牌得1分；0 表示不计分。 */
  hand_cards_per_point: number;
}

/** data/abilities.json 的结构：能力和技能的参数。 */
export interface Abilities {
  milestones: Record<Attribute, MilestoneRule>;
  /** 为 null 时该公园没有专属技能。 */
  parks: Record<ParkId, AbilityRule | null>;
  /** 庇护抵消移栽后：gainCard 获得对方的那张移栽牌（否则进弃牌堆），drawCards 抽几张牌。 */
  skills: Record<SkillId, { enabled: boolean; maxCards?: number; gainCard?: boolean; drawCards?: number }>;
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

export type MilestoneChoice = 'points' | 'ability';

/** 扣牌的用途，也就是牌的方向：plant 横放，skill 竖放。方向公开，牌面保密。 */
export type Use = 'plant' | 'skill';
export interface Placement { card: CardId; use: Use }

export interface PlayerState {
  park: ParkId;
  hand: CardId[];
  planted: CardId[];
  /** 已扣下、尚未结算的牌。 */
  placed: Placement[];
  eventPoints: number;
  /** 各属性里程碑的选择；未触发则没有该项。 */
  milestones: Partial<Record<Attribute, MilestoneChoice>>;
  milestonePoints: number;
  abilityUsed: boolean;
  /** 有次数限制的能力已用过几次；观赏记已得的分。 */
  perkUses: Partial<Record<Attribute, number>>;
  /** 发动 Portello 技能后，自己知道的后续事件（按公布顺序）。 */
  knownEvents: EventId[];
  // 以下每轮重置
  /** 本轮用庇护得到的牌：下一轮才能种下或使用。 */
  fresh: CardId[];
  /** 本轮已完成的玩家交易次数。 */
  trades: number;
  /** 本轮已用掉喊价机会。 */
  called: boolean;
  /** 本轮已与苗圃交换。 */
  exchanged: boolean;
  /** 本轮可额外扣下用于种植的张数。 */
  extraPlants: number;
  /** 自己的交易回合已结束；仍可响应别人的喊价。 */
  doneTrading: boolean;
  /** 已确认扣牌。 */
  ready: boolean;
}

/** 每轮依次经过 draw → trade → commit → reveal → milestone → event。 */
export type Phase = 'opening' | 'draw' | 'trade' | 'commit' | 'reveal' | 'milestone' | 'event' | 'over';

/** 对喊价的响应。 */
export interface Offer { player: PlayerId; give: CardId }

/** 等待某一位玩家作出的决定。为 null 时，看阶段和 next。 */
export type Pending =
  /** 开局种植；chosen 在全部选完前保密。 */
  | { type: 'opening'; queue: PlayerId[]; chosen: (CardId[] | null)[] }
  /** 多抽之后弃牌（森林能力、Boscoincittà）。 */
  | { type: 'draw_discard'; queue: { player: PlayerId; cards: number }[] }
  /** 喊价：公开 give，想要带 want 的牌。queue 中的玩家依次作答，答案保密。 */
  | { type: 'call'; from: PlayerId; give: CardId; want: Attribute; queue: PlayerId[]; answers: Offer[] }
  /** 所有人都答完，喊价者选一张。 */
  | { type: 'call_choice'; from: PlayerId; give: CardId; want: Attribute; answers: Offer[] }
  /** 回合已过的玩家响应成交后，可立即发动“完成交易后”的专属技能。 */
  | { type: 'after_trade'; player: PlayerId }
  | { type: 'order_events'; player: PlayerId }
  /** 亮牌后、技能之前：队首玩家可把 cards 中的一张与苗圃互换。 */
  | { type: 'swap_planted'; queue: { player: PlayerId; cards: CardId[] }[] }
  /** 亮牌后结算技能；目标此时才选。 */
  | { type: 'skill'; player: PlayerId; skill: SkillId; card: CardId }
  /** 资源调配附带的种植；draw 大于0时（先锋能力），可以不种，改为抽 draw 张。 */
  | { type: 'must_plant'; player: PlayerId; draw: number }
  /** 用完育苗、再生、移栽后，可再种一张手牌，也可以不种；draw 同上。 */
  | { type: 'after_skill'; player: PlayerId; draw: number }
  /** card 是移栽牌本身，响应之前仍留在 from 的 placed 里。 */
  | { type: 'trapianto'; from: PlayerId; to: PlayerId; card: CardId; own: CardId; theirs: CardId }
  /** 里程碑阶段：队首玩家可再占领 left 个。 */
  | { type: 'milestone'; queue: PlayerId[]; left: number }
  /** 秘密付代价；chosen 在全部选完前保密。弃掉 discard，其余份数扣分；'exempt' 为免除。 */
  | { type: 'storm'; queue: PlayerId[]; chosen: ({ discard: CardId[] } | 'exempt' | null)[] }
  | { type: 'event_bonus'; queue: PlayerId[] };

/** 不需要玩家决定、由系统推进的一步。单独列出，方便界面控制节奏。 */
export type NextStep = 'reveal' | 'event' | 'round';

export interface GameState {
  /** 只读引用，整局不变。 */
  ruleset: Ruleset;
  seed: string;
  rng: number;
  round: number;
  phase: Phase;
  startPlayer: PlayerId;
  pending: Pending | null;
  /** 还没结算技能的玩家；正在结算的是 acting。 */
  skillQueue: PlayerId[];
  acting: PlayerId | null;
  next: NextStep | null;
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
  /** SYSTEM 表示系统推进。 */
  player: PlayerId;
  action: Action;
}

// ---------- 动作 ----------

export type Action =
  | { type: 'open'; cards: CardId[] }
  | { type: 'milestone'; attribute: Attribute; choice: MilestoneChoice }
  /** 这轮先不占。 */
  | { type: 'milestone_pass' }
  | { type: 'discard'; cards: CardId[] }
  // 交易阶段
  | { type: 'call'; give: CardId; want: Attribute }
  /** give 为 null 表示不响应。 */
  | { type: 'call_answer'; give: CardId | null }
  /** player 为 null 表示全部拒绝。 */
  | { type: 'call_choose'; player: PlayerId | null }
  | { type: 'exchange'; give: CardId[]; take: CardId[] }
  /** 结束自己的交易回合（没喊价就是跳过）。 */
  | { type: 'trade_done' }
  // 扣牌阶段
  | { type: 'place'; card: CardId; use: Use }
  | { type: 'unplace'; card: CardId }
  | { type: 'ready' }
  | { type: 'unready' }
  // 公园专属技能
  | { type: 'ability'; ability: 'refresh_nursery' }
  | { type: 'ability'; ability: 'draw_discard' }
  | { type: 'skip_ability' }
  | { type: 'ability'; ability: 'order_events' }
  | { type: 'ability'; ability: 'swap_discard'; give: CardId; take: CardId }
  | { type: 'ability'; ability: 'exchange'; give: CardId[]; take: CardId[] }
  | { type: 'ability'; ability: 'discard_extra_plant'; cards: CardId[] }
  /** 按公布顺序排列。 */
  | { type: 'order_events'; order: EventId[] }
  /** 把刚种下的 give 换成苗圃的 take；null 为不换。 */
  | { type: 'swap_planted'; swap: { give: CardId; take: CardId } | null }
  // 技能结算
  | { type: 'skill'; skill: 'propagazione'; take: CardId }
  | { type: 'skill'; skill: 'rigenerazione'; take: CardId }
  | { type: 'skill'; skill: 'trapianto'; own: CardId; target: PlayerId; theirs: CardId }
  | { type: 'skill'; skill: 'scambio'; give: CardId[]; take: CardId[] }
  /** 放弃这次技能，牌照样弃掉。 */
  | { type: 'skip_skill' }
  | { type: 'plant'; card: CardId }
  /** 用完技能后不再种。 */
  | { type: 'skip_plant' }
  /** 先锋能力：不种，改为抽牌。 */
  | { type: 'skill_draw' }
  // 响应与事件
  | { type: 'respond'; with: 'pass' }
  | { type: 'respond'; with: 'protezione'; card: CardId }
  | { type: 'respond'; with: 'ability' }
  /** 暴风雨：弃掉这些手牌，不足的份数扣事件积分。 */
  | { type: 'storm_pay'; discard: CardId[] }
  | { type: 'event_bonus'; use: boolean }
  /** 系统推进 next。 */
  | { type: 'advance' };

// ---------- 过程事件（供界面播报和模拟统计） ----------

export type EventBody =
  | { type: 'opened'; player: PlayerId; cards: CardId[] }
  | { type: 'event_revealed'; round: number; event: EventId }
  | { type: 'drew'; player: PlayerId; card?: CardId }
  | { type: 'deck_reshuffled'; cards: number }
  | { type: 'draw_failed'; player: PlayerId }
  | { type: 'called'; player: PlayerId; give: CardId; want: Attribute }
  | { type: 'call_failed'; player: PlayerId }
  /** 只有双方知道 get。 */
  | { type: 'trade_done'; player: PlayerId; to: PlayerId; give: CardId; get?: CardId }
  | { type: 'exchanged'; player: PlayerId; give: CardId[]; take: CardId[]; with: 'nursery' | 'discard' }
  | { type: 'swapped_planted'; player: PlayerId; give: CardId; take: CardId }
  | { type: 'nursery_refreshed'; player: PlayerId; cards: CardId[] }
  | { type: 'events_seen'; player: PlayerId; events?: EventId[] }
  | { type: 'commit_started' }
  | { type: 'placed'; player: PlayerId; use: Use; card?: CardId }
  | { type: 'revealed'; placements: { player: PlayerId; cards: Placement[] }[] }
  | { type: 'planted'; player: PlayerId; card: CardId; from: 'hand' | 'nursery' | 'discard' }
  | { type: 'skill_used'; player: PlayerId; skill: SkillId; card: CardId }
  | { type: 'skill_failed'; player: PlayerId; skill: SkillId; card: CardId; reason: 'no_target' | 'skipped' }
  | { type: 'ability_used'; player: PlayerId; park: ParkId }
  | { type: 'trapianto_declared'; player: PlayerId; to: PlayerId; own: CardId; theirs: CardId }
  | { type: 'trapianto_done'; player: PlayerId; to: PlayerId; own: CardId; theirs: CardId }
  /** gained：庇护得到的移栽牌。 */
  | { type: 'blocked'; player: PlayerId; by: 'protezione' | 'ability'; what: 'trapianto' | 'event'; gained?: CardId }
  | { type: 'milestone'; player: PlayerId; attribute: Attribute; choice: MilestoneChoice }
  /** 够格，但名额已被占满（每轮各报一次）。 */
  | { type: 'milestone_missed'; player: PlayerId; attribute: Attribute }
  | { type: 'milestone_passed'; player: PlayerId }
  /** 长期能力实际发挥了作用。 */
  | { type: 'perk'; player: PlayerId; attribute: Attribute }
  | { type: 'points'; player: PlayerId; points: number; reason: 'event' | 'ability' }
  | { type: 'discarded'; player: PlayerId; cards: CardId[] }
  /** 付了暴风雨的代价：弃掉 cards，另有 points 份选择扣分，实际扣了 lost 分。 */
  | { type: 'storm_paid'; player: PlayerId; cards: CardId[]; points: number }
  | { type: 'passed_left'; player: PlayerId; to: PlayerId; cards?: CardId[] }
  | { type: 'game_over' };

/** visibleTo 存在时，body 中的可选字段只对这些玩家公开；用 redactEvent 处理后再给界面。 */
export type GameEvent = EventBody & { visibleTo?: PlayerId[] };

export interface StepResult {
  state: GameState;
  events: GameEvent[];
}
