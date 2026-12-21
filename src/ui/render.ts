import { countAttribute, scoreOf, type Action, type Attribute, type CardId, type GameResult, type PlayerId, type PlayerView } from '../engine/index.ts';
import { icon } from './icons.ts';
import { complete, pickable, playerToken, type Selection } from './select.ts';
import { ATTR, effectText, playerName, skillText } from './text.ts';

export interface Button { label: string; act: string; primary?: boolean }
export interface Screen {
  view: PlayerView;
  legal: Action[];
  selection: Selection | null;
  focus: CardId | null;
  prompt: string;
  buttons: Button[];
  messages: string[];
  result: GameResult | null;
}

export function chip(a: Attribute, goal = false, count?: string): string {
  return `<span class="chip a-${a}${goal ? ' goal' : ''}">${icon(a)}${ATTR[a].zh}${count === undefined ? '' : ` ${count}`}</span>`;
}

type Where = 'hand' | 'nursery' | 'planted' | 'discard';

function card(s: Screen, id: CardId, where: Where, mini = false): string {
  const { view, selection } = s;
  const p = view.ruleset.cards[id]!;
  const goals = view.ruleset.parks[view.players[view.me]!.park]!.goals;
  const can = selection ? pickable(selection).has(id) : where === 'hand';
  const picked = s.focus === id || !!selection && (selection.picks.includes(id) || selection.fixed.includes(id));
  const sk = skillText(view.ruleset, p.skill);
  const enabled = can || !!selection?.picks.includes(id);
  const cls = ['card', mini ? 'mini' : '', can && selection ? 'can' : '', picked ? 'picked' : ''].filter(Boolean).join(' ');
  const attrs = mini
    ? `<span class="icons">${p.attributes.map((a) => `<i class="a-${a}" title="${ATTR[a].zh}">${icon(a)}</i>`).join('')}</span>`
    : `<span class="chips">${p.attributes.map((a) => chip(a, goals.includes(a))).join('')}</span><span class="skill">${sk.zh}</span>`;
  const label = `${p.zh} ${p.it}，${p.attributes.map((a) => ATTR[a].zh).join('、')}，技能${sk.zh}`;
  return `<button class="${cls}" data-act="card:${id}" ${enabled ? '' : 'disabled'} aria-pressed="${picked}" aria-label="${label}" title="${label}">
    <b>${p.zh}</b><span class="it">${p.it}</span>${attrs}</button>`;
}

function park(s: Screen, id: PlayerId): string {
  const { view } = s;
  const rs = view.ruleset;
  const p = view.players[id]!;
  const info = rs.parks[p.park]!;
  const mine = id === view.me;
  const score = scoreOf(rs, p, p.handCount);
  const top = Math.max(...rs.rules.scoring.goalTiers.map((t) => t.min));
  const token = playerToken(id);
  const can = !!s.selection && pickable(s.selection).has(token);
  const goals = score.goals.map((g) => mine
    ? `<div class="goalrow">${chip(g.attribute)}<span class="pips" role="img" aria-label="${g.count}个">${Array.from({ length: top }, (_, i) => `<i class="${i < g.count ? 'on' : ''}"></i>`).join('')}</span><span>${g.count}个，得${g.points}分</span></div>`
    : chip(g.attribute, false, `${g.count}`)).join('');
  const others = mine
    ? `<div class="chips all">${(Object.keys(ATTR) as Attribute[]).filter((a) => !info.goals.includes(a)).map((a) => chip(a, false, `${countAttribute(rs, p.planted, a)}`)).join('')}</div>` : '';
  const tag = view.actor === id ? '<span class="tag now">行动中</span>' : '';
  const first = view.startPlayer === id ? '<span class="tag">起始</span>' : '';
  return `<section class="park${mine ? ' me' : ''}${view.actor === id ? ' acting' : ''}" data-seat="${id}">
    <header><div><h2>${info.name}</h2><p>${mine ? '你 · ' : ''}${info.role}${mine ? '' : ` · 手牌${p.handCount}`}${p.abilityUsed ? ' · 技能已用' : ''}</p></div>
    <strong class="score" title="植物${score.planted}＋目标${score.goals.reduce((a, g) => a + g.points, 0)}＋事件${score.events}＋手牌${score.hand}">${score.total}<small>分</small></strong></header>
    <div class="tags">${tag}${first}</div>
    <div class="goals">${goals}</div>${others}
    ${mine ? `<p class="ability"><b>专属技能</b>${info.ability}${p.abilityUsed ? '（已用）' : '（整局一次）'}</p>` : ''}
    <div class="planted">${p.planted.map((c) => card(s, c, 'planted', true)).join('') || '<span class="empty">还没有植物</span>'}</div>
    ${can ? `<button class="btn primary" data-act="card:${token}">选择${info.name}</button>` : ''}
  </section>`;
}

export function renderGame(s: Screen): string {
  const { view, selection } = s;
  const rs = view.ruleset;
  const e = rs.events[view.currentEvent]!;
  const n = view.players.length;
  const rivals = Array.from({ length: n - 1 }, (_, i) => i + 1);
  const useDiscard = selection && view.discard.some((c) => pickable(selection).has(c) || selection.picks.includes(c));
  const done = selection && complete(selection);
  const buttons = [
    ...(selection?.confirm ? [`<button class="btn primary" data-act="confirm" ${done ? '' : 'disabled'}>确认</button>`] : []),
    ...s.buttons.map((b) => `<button class="btn${b.primary ? ' primary' : ''}" data-act="${b.act}">${b.label}</button>`),
  ].join('');
  const focus = s.focus && !selection ? rs.cards[s.focus] : null;
  const hint = focus ? `<p class="hint"><b>${skillText(rs, focus.skill).zh} ${skillText(rs, focus.skill).it}</b>：${skillText(rs, focus.skill).text}</p>` : '';
  const steps = [['trade', '交易'], ['turn', '行动'], ['event', '事件结算']] as const;

  const mine = scoreOf(rs, view.players[view.me]!, view.hand.length);
  const top = Math.max(...rs.rules.scoring.goalTiers.map((t) => t.min));
  const progress = `<div class="progress"><b>${mine.total}分</b>${mine.goals.map((g) => chip(g.attribute, false, `${g.count}/${top}`)).join('')}</div>`;

  return `<div class="top"><h1>米兰公园大作战</h1><span>第 ${view.round} / ${rs.rules.rounds} 轮</span>
    <ol class="steps">${steps.map(([k, t]) => `<li ${view.phase === k ? 'aria-current="step"' : ''}>${t}</li>`).join('')}</ol>
    <nav><button data-act="speed" id="speed"></button><button data-act="help">规则</button><button data-act="about">关于</button><button data-act="quit">新游戏</button></nav></div>
  <main class="table n${n}">
    ${rivals.map((i) => `<div class="seat s${i}">${park(s, i)}</div>`).join('')}
    <div class="center">
      <section class="event"><p>本轮事件${view.eventsLeft ? `，之后还有${view.eventsLeft}张` : '，最后一轮'}</p><h2>${e.zh} <span>${e.it}</span></h2><p class="fx">${effectText(e.effect)}</p>
      ${view.knownEvents.length ? `<p class="known">你已知接下来是：${view.knownEvents.map((x) => rs.events[x]!.zh).join('，然后')}</p>` : ''}</section>
      <ul class="log" aria-live="polite" tabindex="0" aria-label="对局记录">${s.messages.slice(-40).reverse().map((m) => `<li>${m}</li>`).join('')}</ul>
      <section class="nursery"><h3>苗圃 <small>牌堆${view.deckCount} · 弃牌${view.discard.length}</small></h3><div class="row">${view.nursery.map((c) => card(s, c, 'nursery')).join('')}</div></section>
      ${useDiscard ? `<section class="nursery"><h3>弃牌堆</h3><div class="row wrap">${view.discard.map((c) => card(s, c, 'discard')).join('')}</div></section>` : ''}
    </div>
    <div class="own">${park(s, view.me)}</div>
  </main>
  <footer class="dock${s.legal.length ? ' active' : ''}">
    <div class="bar"><div class="line"><p class="prompt" role="status">${s.prompt}</p>${progress}</div>${hint}<div class="btns">${buttons}</div></div>
    <div class="row hand">${view.hand.map((c) => card(s, c, 'hand')).join('') || '<span class="empty">没有手牌</span>'}</div>
  </footer>`;
}

export function renderResult(view: PlayerView, r: GameResult): string {
  const order = view.players.map((_, i) => i).sort((a, b) => r.scores[b]!.total - r.scores[a]!.total || Number(r.winners.includes(b)) - Number(r.winners.includes(a)));
  const names = r.winners.map((w) => playerName(view, w)).join('、');
  return `<h2>${r.winners.length > 1 ? `${names}共享胜利` : `${names}获胜`}</h2>
  <div class="scroll"><table><thead><tr><th>公园</th><th>总分</th><th>植物</th><th>目标</th><th>事件</th><th>手牌</th></tr></thead><tbody>
  ${order.map((i) => {
    const s = r.scores[i]!;
    return `<tr class="${r.winners.includes(i) ? 'win' : ''}"><th>${playerName(view, i)}${i === view.me ? `（${view.ruleset.parks[view.players[i]!.park]!.name}）` : ''}</th><td><b>${s.total}</b></td><td>${s.planted}</td><td>${s.goals.map((g) => g.points).join('＋')}</td><td>${s.events}</td><td>${s.hand}</td></tr>`;
  }).join('')}</tbody></table></div>
  <p>平分时先比植物种类，仍平则共享胜利。</p>
  <div class="btns"><button class="btn primary" data-act="again">再来一局</button><button class="btn" data-act="copylog">复制对局记录</button><button class="btn" data-act="close">查看桌面</button></div>`;
}
