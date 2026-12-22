// 弹层内容。手机上从底部弹出，内容可滚动，底部按钮常驻。
import {
  ATTRIBUTES, countAttribute, milestoneStatus, qualified, scoreOf, slotsLeft,
  type Attribute, type CardId, type GameResult, type PlayerId, type PlayerView, type Ruleset,
} from '../engine/index.ts';
import { button, card, goalRows, placed, states, type Button } from './render.ts';
import { plantPreview } from './hints.ts';
import { chip, goalText, SKILLS, slotText, tipChip } from './rulebook.ts';
import { complete, milestoneToken, pickable, playerToken, wantToken, type Selection } from './select.ts';
import { ATTR, effectText, eventReminder, eventTodo, myEffect, perkText, playerName, skillText, STATUS } from './text.ts';
import { CURRENT } from './versions.ts';

export interface SheetView { title: string; body: string; buttons: Button[]; /** 不能用 × 关掉。 */ sticky?: boolean; wide?: boolean }

export function sheetHtml(s: SheetView, tip = ''): string {
  return `<div class="sheet${s.wide ? ' wide' : ''}"><header class="sheet-head"><h2 tabindex="-1">${s.title}</h2>${s.sticky ? '' : '<button class="x" data-act="close" aria-label="关闭">×</button>'}</header>${tip}
    <div class="sheet-body">${s.body}</div>${s.buttons.length ? `<footer class="sheet-foot btns">${s.buttons.map(button).join('')}</footer>` : ''}</div>`;
}

// ---------- 看牌 ----------

export function cardSheet(v: PlayerView, id: CardId, where: string, buttons: Button[], note = '', preview = false): SheetView {
  const p = v.ruleset.cards[id]!;
  const me = v.players[v.me]!;
  const sk = skillText(v.ruleset, p.skill);
  const goals = v.ruleset.parks[me.park]!.goals;
  const own = me.planted.includes(id);
  return {
    title: `${p.zh} <small>${p.it}</small>`,
    body: `<p class="where">${where}</p>
      <ul class="big">${p.attributes.map((a) => {
        const n = countAttribute(v.ruleset, me.planted, a);
        return `<li>${tipChip(a, '', goals.includes(a))}<span>${own ? `你有${n}个` : `你现有${n}个，种下后${n + 1}个`}${goals.includes(a) ? '，是你的目标' : ''}</span></li>`;
      }).join('')}</ul>
      ${preview ? `<p class="note"><b>种下它：</b>${plantPreview(v, id)}</p>` : ''}
      <p><b>技能：${sk.zh} ${sk.it}</b><br>${sk.text}</p>${note ? `<p class="note">${note}</p>` : ''}`,
    buttons,
  };
}

// ---------- 选牌 ----------

/** 牌在哪里；用于分组显示，也用于替换同组的选择。 */
export function groupOf(v: PlayerView, token: string): string {
  if (/^[pwm]:/.test(token)) return token.slice(0, 1);
  if (v.hand.includes(token)) return 'hand';
  if (v.nursery.includes(token)) return 'nursery';
  if (v.discard.includes(token)) return 'discard';
  return `park${v.players.findIndex((p) => p.planted.includes(token))}`;
}

export function pickSheet(v: PlayerView, title: string, prompt: string, sel: Selection, opts: { confirm: string; extra?: Button[]; intro?: string; /** 不能选的手牌也列出，但变灰。 */ dim?: boolean; /** 选中后显示种下它的变化。 */ preview?: boolean }): SheetView {
  const can = pickable(sel);
  const cards = (label: string, ids: readonly CardId[]): string => {
    const xs = ids.filter((c) => can.has(c));
    return xs.length ? `<h3>${label}</h3><div class="grid">${xs.map((c) => card(v, c, `tok|${c}`, { picked: sel.picks.includes(c) })).join('')}</div>` : '';
  };
  const offers = v.pending?.type === 'call_choice' ? v.pending.answers : [];
  const wants = ATTRIBUTES.filter((a) => can.has(wantToken(a)));
  const opt = (token: string, html: string): string => `<button class="opt${sel.picks.includes(token) ? ' picked' : ''}" data-act="tok|${token}" aria-pressed="${sel.picks.includes(token)}">${html}</button>`;
  return {
    title,
    body: `<p>${prompt}</p>${opts.intro ?? ''}
      ${offers.length ? `<h3>收到的响应</h3><div class="grid">${offers.map((o) => `<div class="offer">${card(v, o.give, `tok|${playerToken(o.player)}`, { picked: sel.picks.includes(playerToken(o.player)) })}<small>${playerName(v, o.player)}</small></div>`).join('')}</div>` : ''}
      ${opts.dim ? `<h3>你的手牌</h3><div class="grid fits">${v.hand.map((c) => card(v, c, `tok|${c}`, { picked: sel.picks.includes(c), disabled: !can.has(c) })).join('')}</div>` : cards('你的手牌', v.hand)}
      ${wants.length ? `<h3>想要的属性</h3><div class="opts tight">${wants.map((a) => opt(wantToken(a), chip(a, '', v.ruleset.parks[v.players[v.me]!.park]!.goals.includes(a)))).join('')}</div>` : ''}
      ${opts.preview && sel.picks.length === 1 ? `<p class="note"><b>种下它：</b>${plantPreview(v, sel.picks[0]!)}</p>` : ''}
      ${cards('苗圃', v.nursery)}${cards('弃牌堆', v.discard)}${cards('你的公园', v.players[v.me]!.planted)}
      ${v.players.map((p, i) => (i === v.me ? '' : cards(v.ruleset.parks[p.park]!.name, p.planted))).join('')}`,
    buttons: [{ label: opts.confirm, act: 'confirm', primary: true, disabled: !complete(sel) }, ...(opts.extra ?? [])],
  };
}

// ---------- 里程碑 ----------

export function milestoneSheet(v: PlayerView, sel: Selection, passAct: Button | null, remind = true): SheetView {
  const rs = v.ruleset;
  const c = rs.config;
  const me = v.players[v.me]!;
  const attrs = ATTRIBUTES.filter((a) => qualified(rs, me).some((q) => q.attribute === a));
  const can = pickable(sel);
  const left = c.rounds - v.round;
  const event = remind ? eventReminder(rs.events[v.currentEvent]?.effect, 'milestone') : '';
  const pick = complete(sel);
  const row = (a: Attribute): string => {
    const n = countAttribute(rs, me.planted, a);
    const k = slotsLeft(rs, v.players, a);
    if (k < 1) return `<section class="ms a-${a} none"><h3>${tipChip(a)} 你有${n}个 <span class="left">已满</span></h3></section>`;
    const need = c.milestone_points_threshold - n;
    const opt = (choice: 'ability' | 'points', html: string): string => {
      const t = milestoneToken(a, choice);
      return `<button class="pickone${sel.picks.includes(t) ? ' picked' : ''}" data-act="tok|${t}" aria-pressed="${sel.picks.includes(t)}" ${can.has(t) ? '' : 'disabled'}>${html}</button>`;
    };
    return `<section class="ms a-${a}"><h3>${tipChip(a)} 你有${n}个 <span class="left${k === 1 ? ' last' : ''}">${k === 1 ? '只剩最后1个名额' : `剩${k}个名额`}</span></h3><div class="two">
      ${opt('ability', `<b>拿能力：${perkText(rs, a).zh}</b><span>${perkText(rs, a).text}</span>`)}
      ${opt('points', `<b>拿${c.milestone_points}分</b><span>${need > 0 ? `要${c.milestone_points_threshold}个才能拿分` : '立即获得，永久保留'}</span>`)}</div>
      ${need > 0 ? `<p class="note">再有${need}个可拿${c.milestone_points}分，但名额可能被抢走。</p>` : ''}</section>`;
  };
  const chosen = pick?.type === 'milestone' ? `占领${ATTR[pick.attribute].zh}，${pick.choice === 'points' ? `拿${c.milestone_points}分` : '拿能力'}` : '确认占领';
  return {
    title: '占领里程碑',
    body: `<p>这一轮最多占${c.milestones_per_round}个。${left > 0 ? `之后还有${left}轮。` : '这是最后一轮。'}${event ? `${event}。` : ''}</p>${remind && left < 1 && attrs.some((a) => slotsLeft(rs, v.players, a) > 0) ? '<p class="note">这是最后一轮，能力只对本轮事件和终局加分还有用。</p>' : ''}${attrs.map(row).join('')}`,
    buttons: [{ label: chosen, act: 'confirm', primary: true, disabled: !pick }, ...(passAct ? [passAct] : [])],
  };
}

/** 有次数或分数上限的能力，写明用了多少。 */
function usedText(rs: Ruleset, p: PlayerView['players'][number], a: Attribute): string {
  const m = rs.abilities.milestones[a];
  if (p.milestones[a] !== 'ability') return '';
  const used = p.perkUses[a] ?? 0;
  if (m.type === 'event_count' && m.uses > 0) return `，用了${used}/${m.uses}次`;
  return m.type === 'trades' && m.maxPoints > 0 ? `，已得${used}/${m.maxPoints}分` : '';
}

export function boardSheet(v: PlayerView): SheetView {
  const rs = v.ruleset;
  const c = rs.config;
  return {
    title: '里程碑名额',
    body: `<p>每轮事件结算之前，每人可占${c.milestones_per_round}个。有${c.milestone_ability_threshold}个可拿能力，有${c.milestone_points_threshold}个可拿${c.milestone_points}分。</p>
      <ul class="lines">${ATTRIBUTES.map((a) => {
        const left = slotsLeft(rs, v.players, a);
        const who = v.players.flatMap((p, i) => (p.milestones[a] ? [`${playerName(v, i)}（${STATUS[milestoneStatus(rs, p, a)]}${usedText(rs, p, a)}）`] : []));
        return `<li>${tipChip(a)} <b>${left ? `剩${left}个名额` : '名额已满'}</b>${who.length ? `<br>${who.join('、')}` : ''}<br>${perkText(rs, a).zh}：${perkText(rs, a).text}</li>`;
      }).join('')}</ul>`,
    buttons: [{ label: '关闭', act: 'close', primary: true }],
  };
}

/** 能占却要跳过时，提醒一次。 */
export function skipMilestoneSheet(v: PlayerView, skip: Button): SheetView {
  const rs = v.ruleset;
  const open = ATTRIBUTES.filter((a) => qualified(rs, v.players[v.me]!).some((q) => q.attribute === a) && slotsLeft(rs, v.players, a) > 0);
  return {
    title: '这轮不占里程碑？',
    body: `<p>你现在可以占领：</p><ul class="lines">${open.map((a) => `<li>${tipChip(a)} 剩${slotsLeft(rs, v.players, a)}个名额</li>`).join('')}</ul><p>不占也可以，但名额可能被别人占满。</p>`,
    buttons: [{ label: '回去占领', act: 'decide', primary: true }, skip],
  };
}

// ---------- 每轮事件 ----------

export function eventSheet(v: PlayerView): SheetView {
  const e = v.ruleset.events[v.currentEvent]!;
  return {
    title: `第${v.round}轮`, sticky: true,
    body: `<div class="bigevent"><h3>${e.zh}</h3><p>${e.it}</p><p>${effectText(e.effect)}</p></div><h3>这轮你要做什么</h3><p>${eventTodo(myEffect(v)!)}</p>`,
    buttons: [{ label: '开始这一轮', act: 'close-event', primary: true }],
  };
}

// ---------- 暴风雨 ----------

/** 列出可用的付法，以及付完后的手牌数和积分。 */
export function stormSheet(v: PlayerView, ways: readonly number[], exempt: Button | null): SheetView {
  const e = myEffect(v);
  const costs = e?.type === 'storm' ? e.costs : 0;
  const me = v.players[v.me]!;
  const points = me.eventPoints;
  const row = (act: string, title: string, hand: number, left: number): string =>
    `<button type="button" class="opt pay" data-act="${act}"><b>${title}</b><span>手牌 ${v.hand.length}→${hand}张　事件积分 ${points}→${left}分</span></button>`;
  return {
    title: '夏季暴风雨',
    body: `<p>要付${costs}份代价：每份弃1张手牌，或扣1分事件积分。大家同时秘密选择，选好后一起公开。</p>
      <div class="opts">${ways.map((k) => {
        const lose = costs - k;
        const title = [k ? `弃${k}张手牌` : '', lose ? `扣${lose}分` : ''].filter(Boolean).join('，');
        return row(`storm|${k}`, title, v.hand.length - k, points - lose);
      }).join('')}${exempt ? row(exempt.act, '用专属技能免除全部代价', v.hand.length, points) : ''}</div>
      ${ways.some((k) => costs - k > points) ? '<p class="note">事件积分可以变成负数，计入总分。</p>' : ''}`,
    buttons: [],
  };
}

// ---------- 其他 ----------

export function seatSheet(v: PlayerView, id: PlayerId): SheetView {
  const p = v.players[id]!;
  const info = v.ruleset.parks[p.park]!;
  const s = scoreOf(v.ruleset, p, p.handCount);
  return {
    title: `${info.name} <small>${info.role}</small>`,
    body: `<p class="sum"><strong>${s.total}分</strong> 植物${s.planted}＋目标${s.goals.reduce((a, g) => a + g.points, 0)}＋里程碑${s.milestones}＋事件${s.events}＋手牌${s.hand}</p>
      ${placed(v, id)}<div class="goals">${goalRows(v, id)}</div>${states(v, id, true)}
      <p><b>专属技能</b>（${p.abilityUsed ? '已用' : '还没用'}）：${info.ability}</p>
      <h3>已种植 ${p.planted.length}张 · 手牌 ${p.handCount}张</h3><div class="grid">${p.planted.map((c) => card(v, c, `look|${c}|${id}`)).join('')}</div>`,
    buttons: [{ label: '关闭', act: 'close', primary: true }],
  };
}

export function listSheet(title: string, v: PlayerView, ids: readonly CardId[]): SheetView {
  return { title, body: ids.length ? `<div class="grid">${ids.map((c) => card(v, c, `card|discard|${c}`)).join('')}</div>` : '<p>还没有牌。</p>', buttons: [{ label: '关闭', act: 'close', primary: true }] };
}

/** 本局记录。顶部写明自己是哪座公园；终局后附上各家得分，复制出去也看得懂。 */
export function logSheet(v: PlayerView, messages: readonly { round: number; text: string }[], result: GameResult | null, seed = ''): SheetView {
  const park = v.ruleset.parks[v.players[v.me]!.park]!;
  const about = `<p><b>你是 ${park.name}</b>（${park.role}），目标：${park.goals.map((g) => ATTR[g].zh).join('、')}</p>
    <p class="where">${v.players.length}人局 · 规则 ${CURRENT.id}${seed ? ` · 种子 ${seed.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`)}` : ''}</p>${result ? `<h3>最终得分</h3>${scoreTable(v, result)}` : ''}`;
  const rounds = [...new Set(messages.map((m) => m.round))].reverse();
  return {
    title: '本局记录',
    body: about + rounds.map((r) => `<h3>${r ? `第${r}轮` : '开局'}</h3><ol class="history">${messages.filter((m) => m.round === r).map((m) => `<li>${m.text}</li>`).join('')}</ol>`).join(''),
    buttons: [{ label: '关闭', act: 'close', primary: true }],
  };
}

function scoreTable(v: PlayerView, r: GameResult): string {
  const order = v.players.map((_, i) => i).sort((a, b) => r.scores[b]!.total - r.scores[a]!.total || Number(r.winners.includes(b)) - Number(r.winners.includes(a)));
  return `<div class="scroll"><table class="scores"><thead><tr><th>公园</th><th>总分</th><th>植物</th><th>目标</th><th>里程碑</th><th>事件</th><th>手牌</th></tr></thead><tbody>
    ${order.map((i) => {
      const s = r.scores[i]!;
      return `<tr class="${r.winners.includes(i) ? 'win' : ''}"><th scope="row">${v.ruleset.parks[v.players[i]!.park]!.name}${i === v.me ? '（你）' : ''}</th><td><b>${s.total}</b></td><td>${s.planted}</td><td>${s.goals.map((g) => g.points).join('＋')}</td><td>${s.milestones}</td><td>${s.events}</td><td>${s.hand}</td></tr>`;
    }).join('')}</tbody></table></div>`;
}

export function resultSheet(v: PlayerView, r: GameResult): SheetView {
  const names = r.winners.map((w) => playerName(v, w)).join('、');
  return {
    title: r.winners.length > 1 ? `${names}共享胜利` : `${names}获胜`,
    body: `${scoreTable(v, r)}<p>平分时先比植物种类，仍平则共享胜利。</p>`,
    buttons: [{ label: '再来一局', act: 'again', primary: true }, { label: '回到首页', act: 'home' }, { label: '看本局记录', act: 'log' }],
    wide: true,
  };
}

export function roundSheet(v: PlayerView, messages: readonly string[]): SheetView {
  const last = v.round >= v.ruleset.config.rounds;
  const rows = v.players.map((p, i) => ({ i, total: scoreOf(v.ruleset, p, p.handCount).total })).sort((a, b) => b.total - a.total);
  return {
    title: `第${v.round}轮结果`,
    body: `<ol class="history">${messages.map((m) => `<li>${m}</li>`).join('')}</ol><h3>目前积分</h3><ul class="rank">${rows.map((x) => `<li class="${x.i === v.me ? 'mine' : ''}"><span>${v.ruleset.parks[v.players[x.i]!.park]!.name}${x.i === v.me ? '（你）' : ''}</span><b>${x.total}分</b></li>`).join('')}</ul>`,
    buttons: [{ label: last ? '看最终得分' : '进入下一轮', act: 'round-next', primary: true }],
    sticky: true,
  };
}

/** 教程的计分讲解和结束页。 */
export function lessonSheet(v: PlayerView, done: boolean): SheetView {
  if (done) {
    return {
      title: '教程完成', sticky: true,
      body: '<p>你已经用过交易、种植、技能、庇护和里程碑，可以开始了。</p><p>正式游戏中，右上角的“？”随时可以查属性、技能、能力和计分方法。</p>',
      buttons: [{ label: '开始正式游戏', act: 'tut-play', primary: true }, { label: '再看一遍', act: 'tutorial' }, { label: '回到首页', act: 'home' }],
    };
  }
  const p = v.players[v.me]!;
  const s = scoreOf(v.ruleset, p, v.hand.length);
  const rows: [string, number][] = [['已种植的植物', s.planted], ...s.goals.map((g): [string, number] => [`${ATTR[g.attribute].zh}目标（${g.count}个）`, g.points]), ['里程碑（拿了能力）', s.milestones], ['事件积分', s.events], [`剩余手牌（${v.hand.length}张）`, s.hand]];
  return {
    title: `你得了${s.total}分`, sticky: true,
    body: `<ul class="rank">${rows.map(([k, n]) => `<li><span>${k}</span><b>${n}分</b></li>`).join('')}<li class="mine"><span>总分</span><b>${s.total}分</b></li></ul>`,
    buttons: [],
  };
}

export function helpSheet(rs: Ruleset): SheetView {
  const c = rs.config;
  return {
    title: '速查',
    body: `<p>每轮：事件和抽牌 → 交易 → 扣牌 → 亮牌 → 里程碑 → 结算事件。</p>
      <h3>六种属性和里程碑能力</h3><ul class="lines">${ATTRIBUTES.map((a) => `<li>${chip(a)} <b>${perkText(rs, a).zh}</b>：${perkText(rs, a).text}</li>`).join('')}</ul>
      <p>每种属性的名额：${slotText(rs)}。有${c.milestone_ability_threshold}个可拿能力，有${c.milestone_points_threshold}个可拿${c.milestone_points}分，每轮最多占${c.milestones_per_round}个。</p>
      <h3>五种技能</h3><ul class="lines">${SKILLS.map((k) => `<li><b>${skillText(rs, k).zh} ${skillText(rs, k).it}</b>：${skillText(rs, k).text}</li>`).join('')}</ul>
      <h3>计分</h3><ul class="lines"><li>每张已种植的植物${c.points_per_plant}分</li><li>两项公园目标，每项${goalText(rs)}</li><li>里程碑每次拿分${c.milestone_points}分，有些能力终局时也加分</li><li>事件积分</li>${c.hand_cards_per_point ? `<li>剩余手牌每${c.hand_cards_per_point}张1分</li>` : ''}</ul>
      <h3>事件</h3><ul class="lines">${Object.values(rs.events).map((e) => `<li><b>${e.zh}</b>：${effectText(e.effect)}</li>`).join('')}</ul>`,
    buttons: [{ label: '看完整规则书', act: 'rules', primary: true }, { label: '关闭', act: 'close' }],
  };
}

export const ABOUT: SheetView = {
  title: '关于',
  body: `<p>《Parchi in gioco! 公园大作战》是一款3–6人卡牌桌游的网页试玩版，规则仍在调整。</p>
    <p>作者：Zimu</p>
    <p>植物的属性是为游戏设定的简化标签，不代表植物的全部生态功能。</p>
    <p>“公共价值”是游戏指标，不是对真实公园的评价。</p>
    <p>本游戏与公园管理机构、米兰市政府及任何品牌无关。</p>`,
  buttons: [{ label: '关闭', act: 'close', primary: true }],
};
