import type { Attribute, CardId, EventEffect, GameEvent, MilestoneStatus, PlayerId, PlayerView, Ruleset, SkillId } from '../engine/index.ts';

export const ATTR: Record<Attribute, { zh: string; it: string }> = {
  ombra: { zh: '遮荫', it: 'Ombra' }, bosco: { zh: '森林', it: 'Bosco' }, acqua: { zh: '水岸', it: 'Acqua' },
  ornamento: { zh: '观赏', it: 'Ornamento' }, pioniere: { zh: '先锋', it: 'Pioniere' }, habitat: { zh: '栖息', it: 'Habitat' },
};

export function skillText(rs: Ruleset, id: SkillId): { zh: string; it: string; text: string } {
  const all: Record<SkillId, { zh: string; it: string; text: string }> = {
    protezione: { zh: '庇护', it: 'Protezione', text: '弃掉此卡，抵消一次针对自己的负面事件或移栽。只在被询问时使用。' },
    propagazione: { zh: '育苗', it: 'Propagazione', text: '弃掉此卡，从苗圃取一张植物直接种下。' },
    trapianto: { zh: '移栽', it: 'Trapianto', text: '弃掉此卡，用自己一张已种植的植物，强制换另一位玩家的一张。' },
    rigenerazione: { zh: '再生', it: 'Rigenerazione', text: '弃掉此卡，从弃牌堆选一张植物直接种下。' },
    scambio: { zh: '资源调配', it: 'Scambio', text: `弃掉此卡，用最多${rs.abilities.skills.scambio.maxCards}张手牌与苗圃等量交换，然后种下一张手牌。` },
  };
  return all[id];
}

/** 能力说明，数值取自数据文件。 */
export function perkText(rs: Ruleset, a: Attribute): { zh: string; text: string } {
  const m = rs.abilities.milestones[a];
  return { zh: m.zh, text: m.text.replace(/\{(\w+)\}/g, (_, k: string) => String((m as unknown as Record<string, unknown>)[k])) };
}

export const STATUS: Record<MilestoneStatus, string> = { none: '未达标', points: '已拿分', active: '生效中', paused: '暂停' };

/** 能力发挥作用时的简短提示。 */
const PERK_NOTE: Record<Attribute, string> = {
  bosco: '多抽一张', acqua: '多换了一张', ombra: '不受暴风雨影响', ornamento: '完成第二次交易', pioniere: '抽一张牌', habitat: '比较时数量加1',
};

export function effectText(e: EventEffect): string {
  const extra = e.block_nursery_trade ? '；本轮不能与苗圃交换' : '';
  const main = (): string => {
    switch (e.type) {
      case 'most': return `${ATTR[e.attribute].zh}最多的公园得${e.points}分，并列都得`;
      case 'most_attribute_types': return `属性种类最多的公园得${e.points}分，并列都得`;
      case 'storm': return `每人自选：弃${e.discard}张手牌，或失去${e.or_lose_planted}张已种植的植物。可用庇护或遮荫能力免除`;
      case 'extra_plant': return `本轮每人可多种${e.cards}张手牌`;
      case 'pass_left_random': return `行动结束后，每人随机抽${e.cards}张手牌传给左侧玩家`;
    }
  };
  return main() + extra;
}

export function playerName(v: PlayerView, id: PlayerId): string {
  return id === v.me ? '你' : v.ruleset.parks[v.players[id]!.park]!.name;
}

/** 播报文字；传入的事件须已用 redactEvent 处理。返回 null 表示不必播报。 */
export function eventText(v: PlayerView, e: GameEvent): string | null {
  const rs = v.ruleset;
  const n = (id: PlayerId): string => playerName(v, id);
  const c = (id: CardId): string => rs.cards[id]!.zh;
  const cs = (ids: CardId[]): string => ids.map(c).join('、');
  switch (e.type) {
    case 'opened': return `${n(e.player)}开局种下${cs(e.cards)}`;
    case 'milestone': return `${n(e.player)}${ATTR[e.attribute].zh}达标，${e.choice === 'points' ? `拿${rs.config.milestone_points}分` : `激活“${perkText(rs, e.attribute).zh}”`}`;
    case 'perk': return `${n(e.player)}的“${perkText(rs, e.attribute).zh}”生效：${PERK_NOTE[e.attribute]}`;
    case 'event_revealed': return `第${e.round}轮：${rs.events[e.event]!.zh} ${rs.events[e.event]!.it}`;
    case 'trade_proposed': return `${n(e.player)}向${n(e.to)}提议交易${e.give ? `，出示${c(e.give)}` : ''}`;
    case 'trade_failed': return `${n(e.player)}与${n(e.to)}没有成交`;
    case 'trade_done': return `${n(e.player)}与${n(e.to)}成交${e.give && e.get ? `：${c(e.give)}换${c(e.get)}` : ''}`;
    case 'drew': return e.card ? `你抽到${c(e.card)}` : null;
    case 'deck_reshuffled': return `牌堆用尽，弃牌堆${e.cards}张洗匀重用`;
    case 'exchanged': return `${n(e.player)}用${cs(e.give)}换走苗圃的${cs(e.take)}`;
    case 'planted': return `${n(e.player)}${{ hand: '种下', nursery: '从苗圃种下', discard: '从弃牌堆种下' }[e.from]}${c(e.card)}`;
    case 'skill_used': return `${n(e.player)}弃掉${c(e.card)}，发动${skillText(rs, e.skill).zh}`;
    case 'ability_used': return `${n(e.player)}发动专属技能`;
    case 'took': return `${n(e.player)}从${e.from === 'nursery' ? '苗圃' : '弃牌堆'}拿走${c(e.card)}`;
    case 'events_seen': return e.events ? `接下来的事件：${e.events.map((x) => rs.events[x]!.zh).join('、')}` : `${n(e.player)}查看了接下来的事件`;
    case 'trapianto_declared': return `${n(e.player)}想用${c(e.own)}换${n(e.to)}的${c(e.theirs)}`;
    case 'trapianto_done': return `移栽完成：${c(e.own)}与${c(e.theirs)}互换`;
    case 'blocked': return `${n(e.player)}${e.by === 'protezione' ? '用庇护' : '用专属技能'}抵消了${e.what === 'trapianto' ? '移栽' : '事件'}`;
    case 'points': return `${n(e.player)}${e.points > 0 ? '得' : '扣'}${Math.abs(e.points)}分${e.reason === 'ability' ? '（专属技能）' : ''}`;
    case 'discarded': return `${n(e.player)}弃掉${cs(e.cards)}`;
    case 'lost_planted': return `${n(e.player)}失去${cs(e.cards)}`;
    case 'passed_left': return `${n(e.player)}传给${n(e.to)}${e.cards ? cs(e.cards) : '一张牌'}`;
    case 'game_over': return '五轮结束，计分';
  }
}
