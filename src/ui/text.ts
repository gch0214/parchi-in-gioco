import { stormCosts } from '../engine/legal.ts';
import type { Attribute, CardId, EventEffect, GameEvent, MilestoneStatus, PlayerId, PlayerView, Ruleset, SkillId } from '../engine/index.ts';

export const ATTR: Record<Attribute, { zh: string; it: string }> = {
  ombra: { zh: '遮荫', it: 'Ombra' }, bosco: { zh: '森林', it: 'Bosco' }, acqua: { zh: '水岸', it: 'Acqua' },
  ornamento: { zh: '观赏', it: 'Ornamento' }, pioniere: { zh: '先锋', it: 'Pioniere' }, habitat: { zh: '栖息', it: 'Habitat' },
};

export function skillText(rs: Ruleset, id: SkillId): { zh: string; it: string; text: string } {
  const all: Record<SkillId, { zh: string; it: string; text: string }> = {
    protezione: { zh: '庇护', it: 'Protezione', text: `从手牌打出，抵消一次针对自己的移栽${rs.abilities.skills.protezione.gainCard ? '，并获得对方的这张移栽牌（下一轮起才能扣下）' : rs.abilities.skills.protezione.drawCards ? `，再抽${rs.abilities.skills.protezione.drawCards}张牌` : ''}。不能竖放，已扣下的也不能用来抵消。` },
    propagazione: { zh: '育苗', it: 'Propagazione', text: '从苗圃取一张植物直接种下，苗圃随即补牌。之后可再种一张手牌。' },
    trapianto: { zh: '移栽', it: 'Trapianto', text: '用自己一张已种植的植物，强制换走另一位玩家的一张。之后可再种一张手牌。' },
    rigenerazione: { zh: '再生', it: 'Rigenerazione', text: '从弃牌堆选一张植物直接种下，不能选刚弃掉的这张。之后可再种一张手牌。' },
    scambio: { zh: '资源调配', it: 'Scambio', text: `用最多${rs.abilities.skills.scambio.maxCards}张手牌与苗圃等量交换，然后种下一张手牌。` },
  };
  return all[id];
}

/** 能力说明，数值取自数据文件。 */
export function perkText(rs: Ruleset, a: Attribute): { zh: string; text: string } {
  const m = rs.abilities.milestones[a];
  return { zh: m.zh, text: m.text.replace(/\{(\w+)\}/g, (_, k: string) => String((m as unknown as Record<string, unknown>)[k])) };
}

/** 点图标时弹出的一句话说明。kind：attr 属性和它的能力；skill 植物技能；park 专属技能。 */
export function tipText(rs: Ruleset, kind: string, id: string): string {
  if (kind === 'skill') return `${skillText(rs, id as SkillId).zh}：${skillText(rs, id as SkillId).text}`;
  if (kind === 'park') return `专属技能（整局一次）：${rs.parks[id]!.ability}`;
  if (kind === 'shield') return '浓荫庇护生效中：别人不能移栽这座公园的任何植物，暴风雨也少付代价';
  const a = id as Attribute;
  return `${ATTR[a].zh}能力“${perkText(rs, a).zh}”：${perkText(rs, a).text}`;
}

export const STATUS: Record<MilestoneStatus, string> = { none: '未占领', points: '已拿分', active: '能力生效', paused: '能力暂停', spent: '能力已用完' };

/** 能力发挥作用时的简短提示。 */
const PERK_NOTE: Record<Attribute, string> = {
  bosco: '多抽一张', acqua: '多换了一张', ombra: '暴风雨少付代价', ornamento: '完成第二次交易', pioniere: '改为抽一张牌', habitat: '比较时数量加1',
};

export function effectText(e: EventEffect): string {
  const extra = e.block_nursery_trade ? '；本轮不能与苗圃交换' : '';
  const main = (): string => {
    switch (e.type) {
      case 'most': return `${ATTR[e.attribute].zh}最多的公园得${e.points}分，并列都得`;
      case 'most_attribute_types': return `属性种类最多的公园得${e.points}分，并列都得`;
      case 'storm': return `每人付${e.costs}份代价，每份任选：弃1张手牌，或扣1分事件积分。同时秘密选择，一起公开`;
      case 'extra_plant': return `本轮每人可多扣${e.cards}张手牌用于种植，须横放`;
      case 'pass_left_random': return `轮末每人随机抽${e.cards}张手牌，同时传给左侧玩家`;
    }
  };
  return main() + extra;
}

/** 对真人来说的事件效果：有“浓荫庇护”时，暴风雨要付的份数较少。 */
export function myEffect(v: PlayerView): EventEffect | undefined {
  const e = v.ruleset.events[v.currentEvent]?.effect;
  return e?.type === 'storm' ? { ...e, costs: stormCosts(v.ruleset, v.players[v.me]!, e.costs) } : e;
}

/** 每轮开始的事件卡片：这轮你要做什么。 */
export function eventTodo(e: EventEffect): string {
  const extra = e.block_nursery_trade ? '这轮不能与苗圃交换。' : '';
  const main = (): string => {
    switch (e.type) {
      case 'most': return `这轮结束时比谁的${ATTR[e.attribute].zh}多。多种带${ATTR[e.attribute].zh}的植物，数量最多就得${e.points}分。`;
      case 'most_attribute_types': return `这轮结束时比谁的属性种类多。种下你还没有的属性，种类最多就得${e.points}分。`;
      case 'storm': return `这轮结束时要付${e.costs}份代价，每份弃1张手牌，或扣1分。扣牌时想好要留几张手牌。`;
      case 'extra_plant': return `扣牌时可以扣${1 + e.cards}张：第一张种植或用技能，第二张只能种植。`;
      case 'pass_left_random': return `这轮结束时，你的手牌会被随机抽走${e.cards}张，传给左侧玩家。想用的牌可以先打出来。`;
    }
  };
  return main() + extra;
}

/** 事件影响到某一步时，在旁边的简短提醒；不影响则为空。 */
export function eventReminder(e: EventEffect | undefined, step: 'nursery' | 'commit' | 'milestone'): string {
  if (!e) return '';
  if (step === 'nursery') return e.block_nursery_trade ? '本轮不能交换' : '';
  if (e.type === 'most') return `本轮比${ATTR[e.attribute].zh}`;
  if (e.type === 'most_attribute_types') return '本轮比属性种类';
  if (step === 'milestone') return '';
  if (e.type === 'storm') return `轮末有暴风雨，要付${e.costs}份代价`;
  if (e.type === 'pass_left_random') return '轮末会随机传走手牌';
  return '';
}

export function playerName(v: PlayerView, id: PlayerId): string {
  return id === v.me ? '你' : v.ruleset.parks[v.players[id]!.park]!.name;
}

/** 名额标记上用的短名：取公园名的最后一个词。 */
export function shortName(v: PlayerView, id: PlayerId): string {
  return id === v.me ? '你' : v.ruleset.parks[v.players[id]!.park]!.name.split(' ').at(-1)!;
}

export const USE = { plant: '横放·种植', skill: '竖放·技能' } as const;

/** 播报文字；传入的事件须已用 redactEvent 处理。返回 null 表示不必播报。 */
export function eventText(v: PlayerView, e: GameEvent): string | null {
  const rs = v.ruleset;
  const n = (id: PlayerId): string => playerName(v, id);
  const c = (id: CardId): string => rs.cards[id]!.zh;
  const cs = (ids: CardId[]): string => ids.map(c).join('、');
  switch (e.type) {
    case 'opened': return `${n(e.player)}开局种下${cs(e.cards)}`;
    case 'milestone': return `${n(e.player)}占领${ATTR[e.attribute].zh}里程碑，${e.choice === 'points' ? `拿${rs.config.milestone_points}分` : `激活“${perkText(rs, e.attribute).zh}”`}`;
    case 'milestone_passed': return `${n(e.player)}这轮先不占里程碑`;
    case 'milestone_missed': return e.player === v.me ? `你的${ATTR[e.attribute].zh}够格，但里程碑名额已满` : null;
    case 'perk': return `${n(e.player)}的“${perkText(rs, e.attribute).zh}”生效：${PERK_NOTE[e.attribute]}`;
    case 'event_revealed': return `第${e.round}轮：${rs.events[e.event]!.zh} ${rs.events[e.event]!.it}`;
    case 'called': return `${n(e.player)}喊价：用${c(e.give)}换带${ATTR[e.want].zh}的植物`;
    case 'call_failed': return `${n(e.player)}的喊价没有成交`;
    case 'trade_done': return `${n(e.player)}与${n(e.to)}成交：${c(e.give)}换${e.get ? c(e.get) : '一张没有公开的牌'}`;
    case 'drew': return e.card ? `你抽到${c(e.card)}` : null;
    case 'draw_failed': return `牌堆和弃牌堆都空了，${n(e.player)}没有抽到牌`;
    case 'deck_reshuffled': return `牌堆用尽，弃牌堆${e.cards}张洗匀重用`;
    case 'exchanged': return `${n(e.player)}用${cs(e.give)}换走${e.with === 'nursery' ? '苗圃' : '弃牌堆'}的${cs(e.take)}`;
    case 'nursery_refreshed': return `${n(e.player)}弃掉苗圃的${cs(e.cards)}，重新翻开三张`;
    case 'commit_started': return '交易结束，开始扣牌';
    case 'placed': return e.card ? null : `${n(e.player)}${e.use === 'plant' ? '横放扣下一张，准备种植' : '竖放扣下一张，准备用技能'}`;
    case 'revealed': return '同时亮牌';
    case 'planted': return `${n(e.player)}${{ hand: '种下', nursery: '从苗圃种下', discard: '从弃牌堆种下' }[e.from]}${c(e.card)}`;
    case 'skill_used': return `${n(e.player)}用${c(e.card)}发动${skillText(rs, e.skill).zh}`;
    case 'skill_failed': return `${n(e.player)}的${c(e.card)}${e.reason === 'no_target' ? '没有可用的目标' : '放弃使用技能'}，直接弃掉`;
    case 'ability_used': return `${n(e.player)}发动专属技能：${rs.parks[e.park]!.ability}`;
    case 'events_seen': return e.events ? `接下来的事件：${e.events.map((x) => rs.events[x]!.zh).join('、')}` : `${n(e.player)}查看了接下来的事件`;
    case 'trapianto_declared': return `${n(e.player)}想用移栽，以${c(e.own)}换${n(e.to)}的${c(e.theirs)}`;
    case 'trapianto_done': return `${n(e.player)}用移栽换走了${n(e.to)}的${c(e.theirs)}，留下${c(e.own)}`;
    case 'blocked': return `${n(e.player)}${e.by === 'protezione' ? '用庇护' : '用专属技能'}${e.what === 'trapianto' ? '抵消了移栽' : '免除了暴风雨'}${e.gained ? `，得到${c(e.gained)}` : ''}`;
    case 'points': return `${n(e.player)}${e.points > 0 ? '得' : '扣'}${Math.abs(e.points)}分${e.reason === 'ability' ? '（专属技能）' : e.reason === 'perk' ? '（城市名片）' : ''}`;
    case 'discarded': return `${n(e.player)}弃掉${cs(e.cards)}`;
    case 'storm_paid': {
      const parts = [...(e.cards.length ? [`弃掉${cs(e.cards)}`] : []), ...(e.points ? [`扣${e.points}分`] : [])];
      return `暴风雨：${n(e.player)}${parts.join('，') || '没有手牌可弃'}`;
    }
    case 'passed_left': return `${n(e.player)}传给${n(e.to)}${e.cards ? cs(e.cards) : '一张牌'}`;
    case 'game_over': return '对局结束，计分';
  }
}
