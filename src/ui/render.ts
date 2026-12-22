// 桌面渲染：只读 PlayerView，返回 HTML。弹层在 sheets.ts。
import {
  activePerk, ATTRIBUTES, countAttribute, goalPoints, goalTop, milestoneStatus, scoreOf, slotsLeft,
  type CardId, type PlayerId, type PlayerView,
} from '../engine/index.ts';
import { goalsDone, hints } from './hints.ts';
import { icon, SHIELD } from './icons.ts';
import { cardChip, tipChip } from './rulebook.ts';
import { TUTORIAL_STEPS } from './tutorial.ts';
import { ATTR, effectText, eventReminder, shortName, skillText, STATUS, USE } from './text.ts';

export interface Button { label: string; act: string; primary?: boolean; disabled?: boolean }
export interface TutorTip { step: number; title: string; text: string; next: boolean }
export interface Screen {
  view: PlayerView;
  prompt: string;
  buttons: Button[];
  /** 轮到真人。 */
  active: boolean;
  messages: string[];
  speed: string;
  /** 弹层打开时，教程说明显示在弹层里。 */
  tutor: TutorTip | null;
  tutorial: boolean;
  /** 得分提示区：off 为在设置中关闭。 */
  hints: 'open' | 'closed' | 'off';
  /** 事件影响某一步时，在旁边提醒。 */
  remind: boolean;
}

export function button(b: Button): string {
  return `<button class="btn${b.primary ? ' primary' : ''}" data-act="${b.act}" ${b.disabled ? 'disabled' : ''}>${b.label}</button>`;
}

export function tutorBar(t: TutorTip | null): string {
  return t ? `<div class="tutor" role="status"><p><b>${t.title}</b><span>${t.step}/${TUTORIAL_STEPS}</span><button data-act="tut-quit">退出教程</button></p><p>${t.text}</p>
    ${t.next ? '<button class="btn primary" data-act="tut-next">下一步</button>' : ''}</div>` : '';
}

export function card(v: PlayerView, id: CardId, act: string, state: { picked?: boolean; disabled?: boolean } = {}): string {
  const p = v.ruleset.cards[id]!;
  const goals = v.ruleset.parks[v.players[v.me]!.park]!.goals;
  return `<button class="card${state.picked ? ' picked' : ''}" data-act="${act}" data-card="${id}" ${state.disabled ? 'disabled' : ''} ${state.picked === undefined ? '' : `aria-pressed="${state.picked}"`}>
    <b>${p.zh}</b><span class="it">${p.it}</span><span class="chips">${p.attributes.map((a) => cardChip(a, goals.includes(a))).join('')}</span><span class="skill" data-tip="skill|${p.skill}">${skillText(v.ruleset, p.skill).zh}</span></button>`;
}

/** 已种植的牌：名称和两个属性图标。 */
function mini(v: PlayerView, id: CardId, owner: PlayerId, clickable: boolean): string {
  const p = v.ruleset.cards[id]!;
  const inner = `<b>${p.zh}</b><span class="icons">${p.attributes.map((a) => `<i class="a-${a}" data-tip="attr|${a}">${icon(a)}</i>`).join('')}</span>`;
  return clickable ? `<button class="mini" data-act="look|${id}|${owner}" aria-label="${p.zh}，${p.attributes.map((a) => ATTR[a].zh).join('、')}">${inner}</button>` : `<span class="mini">${inner}</span>`;
}

/** 扣下的牌：横放或竖放的牌背；自己的写出牌名。 */
export function placed(v: PlayerView, id: PlayerId): string {
  const ps = v.players[id]!.placed;
  if (ps.length === 0) return '';
  return `<span class="placed">${ps.map((p) => `<span class="down"><i class="back ${p.use === 'plant' ? 'h' : 'v'}"></i><span>${p.card ? v.ruleset.cards[p.card]!.zh : ''}<small>${USE[p.use]}</small></span></span>`).join('')}</span>`;
}

/** 六种属性的数量和里程碑状态。 */
export function states(v: PlayerView, id: PlayerId, labels: boolean): string {
  const p = v.players[id]!;
  const goals = v.ruleset.parks[p.park]!.goals;
  const mark = { none: '', points: '分', active: '能', paused: '停', spent: '完' };
  return `<span class="states${labels ? ' wide' : ''}">${ATTRIBUTES.map((a) => {
    const st = milestoneStatus(v.ruleset, p, a);
    const n = countAttribute(v.ruleset, p.planted, a);
    const goal = goals.includes(a);
    const full = st === 'none' && v.round > 0 && slotsLeft(v.ruleset, v.players, a) < 1;
    const status = full ? '名额已满' : STATUS[st];
    const label = `${ATTR[a].zh}${n}个，${status}${goal ? '，公园目标' : ''}`;
    return `<${labels ? `button type="button" data-act="tip|attr|${a}"` : `span role="img" data-tip="attr|${a}"`} class="st a-${a} st-${st}${full ? ' st-full' : ''}" aria-label="${label}">${icon(a)}${labels ? `<span>${ATTR[a].zh}</span>` : ''}<b>${n}</b>${goal ? '<em>★</em>' : ''}${labels ? `<small>${status}</small>` : full ? '<small>满</small>' : mark[st] ? `<small>${mark[st]}</small>` : ''}</${labels ? 'button' : 'span'}>`;
  }).join('')}</span>`;
}

function flags(v: PlayerView, id: PlayerId): string {
  const p = v.players[id]!;
  const out: string[] = [];
  if (v.startPlayer === id) out.push('<span class="tag">起始</span>');
  const wait = v.waiting.includes(id) && v.phase !== 'commit';
  if (wait) out.push('<span class="tag now">行动中</span>');
  if (v.phase === 'commit') out.push(p.ready ? '<span class="tag">已扣好</span>' : id === v.me ? '' : '<span class="tag now">扣牌中</span>');
  return out.join('');
}

/** 对手：整块可点，展开详情。 */
function seat(v: PlayerView, id: PlayerId): string {
  const p = v.players[id]!;
  const info = v.ruleset.parks[p.park]!;
  const s = scoreOf(v.ruleset, p, p.handCount);
  return `<button class="seat s${id}${v.waiting.includes(id) ? ' acting' : ''}" data-act="seat|${id}" aria-label="查看${info.name}">
    <span class="who"><b>${info.name}${activePerk(v.ruleset, p, 'shelter') ? `<span data-tip="shield|">${SHIELD}</span>` : ''}</b><strong>${s.total}<small>分</small></strong></span>
    ${states(v, id, false)}
    <span class="meta"><span>手牌${p.handCount}${p.abilityUsed ? ' · 技能已用' : ''}</span>${flags(v, id)}${placed(v, id)}</span>
    <span class="planted">${p.planted.map((c) => mini(v, c, id, false)).join('')}</span></button>`;
}

export function goalRows(v: PlayerView, id: PlayerId): string {
  const p = v.players[id]!;
  const top = goalTop(v.ruleset);
  // 每格下标出达到这一格的分数；与前一格相同的不标
  const pip = (i: number, count: number): string => {
    const pts = goalPoints(v.ruleset, i + 1);
    return `<i class="${i < count ? 'on' : ''}">${pts > goalPoints(v.ruleset, i) ? `${pts}分` : ''}</i>`;
  };
  return scoreOf(v.ruleset, p, p.handCount).goals.map((g) => `<div class="goalrow">${tipChip(g.attribute)}<span class="pips" aria-hidden="true">${Array.from({ length: top }, (_, i) => pip(i, g.count)).join('')}</span><span>${g.count}个，${g.count >= top ? `<b>已完成</b> ${g.points}分` : `得${g.points}分`}</span></div>`).join('');
}

function hintBox(v: PlayerView, state: Screen['hints']): string {
  if (state === 'off') return '';
  const list = hints(v);
  if (list.length === 0) return '';
  return `<div class="hints"><button type="button" data-act="hints" aria-expanded="${state === 'open'}">得分提示${goalsDone(v) ? '（目标已完成）' : ''}<span>${state === 'open' ? '收起' : '展开'}</span></button>${state === 'open' ? `<ul>${list.map((t) => `<li>${t}</li>`).join('')}</ul>` : ''}</div>`;
}

function own(v: PlayerView, hint: Screen['hints']): string {
  const p = v.players[v.me]!;
  const info = v.ruleset.parks[p.park]!;
  const s = scoreOf(v.ruleset, p, v.hand.length);
  return `<section class="own"><header><div><h2>${info.name}${activePerk(v.ruleset, p, 'shelter') ? `<button type="button" class="tipicon" data-act="tip|shield|">${SHIELD}</button>` : ''}</h2><p>你 · ${info.role}</p></div>${flags(v, v.me)}<strong class="score">${s.total}<small>分</small></strong></header>
    <div class="goals">${goalRows(v, v.me)}</div>
    ${hintBox(v, hint)}
    ${states(v, v.me, true)}
    <p class="ability"><b>专属技能</b> ${info.ability}（${p.abilityUsed ? '已用' : `${info.when}，整局一次`}）</p>
    <div class="planted">${p.planted.map((c) => mini(v, c, v.me, true)).join('') || '<span class="empty">还没有植物</span>'}</div></section>`;
}

/** 六种里程碑的剩余名额和占领者。 */
function board(v: PlayerView): string {
  const total = v.ruleset.config.milestone_slots[v.players.length] ?? 0;
  return `<button class="board" data-act="board" aria-label="里程碑名额，点开看说明"><span class="cap">里程碑名额</span>${ATTRIBUTES.map((a) => {
    const left = slotsLeft(v.ruleset, v.players, a);
    const who = v.players.flatMap((p, i) => (p.milestones[a] ? [`<span class="${i === v.me ? 'mine' : ''}">${shortName(v, i)}${p.milestones[a] === 'points' ? '分' : '能'}</span>`] : []));
    return `<span class="slot a-${a}${left === 0 ? ' full' : ''}"><span class="n">${icon(a)}<b>${ATTR[a].zh}</b><em class="${left === 1 && total > 1 ? 'last' : ''}">${left === 0 ? '已满' : `剩${left}`}</em></span><span class="by">${who.join('')}</span></span>`;
  }).join('')}</button>`;
}

/** 能扣不止一张时（城市造林日等），画出空位；否则只列出已扣下的牌。 */
function slots(v: PlayerView): string {
  const p = v.players[v.me]!;
  const total = 1 + p.extraPlants;
  if (v.phase !== 'commit' || total < 2) return placed(v, v.me);
  return `<ol class="slots">${Array.from({ length: total }, (_, i) => {
    const x = p.placed[i];
    const no = `<b>${i + 1}/${total}</b>`;
    if (x) return `<li class="done">${no}<i class="back ${x.use === 'plant' ? 'h' : 'v'}"></i><span>${v.ruleset.cards[x.card!]!.zh}<small>${USE[x.use]}</small></span></li>`;
    // 后面的空位手里已经没有牌可放
    if (i - p.placed.length >= v.hand.length) return `<li class="none">${no}<span>${i ? '手牌不足，本轮只能打出一张' : '没有手牌'}</span></li>`;
    return `<li class="${i ? 'hot' : ''}">${no}<span>${i ? '再种一棵：只能种植' : '种植或使用技能'}</span></li>`;
  }).join('')}</ol>`;
}

const STEPS = [['trade', '交易'], ['commit', '扣牌'], ['reveal', '亮牌'], ['milestone', '里程碑'], ['event', '事件']] as const;

export function renderGame(s: Screen): string {
  const { view: v } = s;
  const e = v.ruleset.events[v.currentEvent];
  const n = v.players.length;
  const phase = v.phase === 'draw' ? '抽牌' : v.phase === 'opening' ? '开局种植' : STEPS.find(([k]) => k === v.phase)?.[1] ?? '结束';
  return `<div class="game n${n}">
  <header class="top"><h1>${s.tutorial ? '新手教程' : '公园大作战'}</h1><p>${v.round ? `第${v.round}/${v.ruleset.config.rounds}轮` : '准备'} · <b>${phase}</b></p>
    <ol class="steps">${STEPS.map(([k, t]) => `<li ${v.phase === k ? 'aria-current="step"' : ''}>${t}</li>`).join('')}</ol>
    <nav><button data-act="log">记录</button>${s.tutorial ? '' : `<button data-act="speed" aria-label="速度：${s.speed}">${s.speed}</button>`}<button data-act="help" aria-label="查规则" class="q">？</button><button data-act="menu">菜单</button></nav></header>
  <main class="table">
    <button class="ticker" data-act="log" aria-label="对局记录"><span>${s.messages.at(-1) ?? ''}</span></button>
    <section class="event">${e ? `<h2>${e.zh} <span>${e.it}</span></h2><p>${effectText(e.effect)}</p>${v.knownEvents.length ? `<p class="known">你知道接下来是：${v.knownEvents.map((x) => v.ruleset.events[x]!.zh).join('，然后')}</p>` : ''}` : '<h2>开局种植</h2><p>每人选1张手牌种下，同时亮出</p>'}</section>
    <div class="seats">${Array.from({ length: n - 1 }, (_, i) => seat(v, i + 1)).join('')}</div>
    <section class="nursery"><h3>苗圃 ${s.remind && eventReminder(e?.effect, 'nursery') ? `<span class="tag warn">${eventReminder(e?.effect, 'nursery')}</span>` : ''}<small>牌堆${v.deckCount} · <button class="link" data-act="discards">弃牌堆${v.discard.length}</button></small></h3><div class="row">${v.nursery.map((c) => card(v, c, `card|nursery|${c}`)).join('') || '<span class="empty">开局后翻开</span>'}</div></section>
    ${board(v)}
    <div class="log" aria-hidden="true"><ul>${s.messages.slice(-30).reverse().map((m) => `<li>${m}</li>`).join('')}</ul></div>
    ${own(v, s.hints)}
  </main>
  <footer class="dock${s.active ? ' active' : ''}">
    <div class="bar">${s.tutor ? tutorBar(s.tutor) : `<p class="prompt" role="status">${s.prompt}</p>`}${slots(v)}<div class="btns">${s.buttons.map(button).join('')}</div></div>
    <div class="hand" aria-label="手牌">${v.hand.map((c) => card(v, c, `card|hand|${c}`)).join('') || '<span class="empty">没有手牌</span>'}</div>
  </footer></div>`;
}

