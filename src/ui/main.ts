import './style.css';
import { activePerk, canTransplant, createRuleset, sameAction, type Action, type CardId, type PlayerView } from '../engine/index.ts';
import { askMore, goalsDone, morePlants } from './hints.ts';
import { SCENE } from './icons.ts';
import { card, renderGame, tutorBar, type Button, type TutorTip } from './render.ts';
import { chip, rulebook, rulesPage } from './rulebook.ts';
import { complete, toggle, tokensOf, type Selection } from './select.ts';
import { ME, Session, type GameSetup, type Saved, type Table } from './session.ts';
import {
  ABOUT, boardSheet, cardSheet, eventSheet, groupOf, helpSheet, lessonSheet, listSheet, logSheet, milestoneSheet, pickSheet, resultSheet, roundSheet, seatSheet, sheetHtml, skipMilestoneSheet, stormSheet,
  type SheetView,
} from './sheets.ts';
import { ATTR, eventReminder, myEffect, perkText, playerName, skillText, tipText, USE } from './text.ts';
import { Tutorial } from './tutorial.ts';
import { BUILD, CURRENT, versionList } from './versions.ts';

const app = document.getElementById('app')!;
const toasts = document.getElementById('toasts')!;
const printArea = document.getElementById('print')!;
const dlg = document.getElementById('dlg') as HTMLDialogElement;
const SPEEDS = [['慢速', 1700], ['正常', 1000], ['快速', 130]] as const;
const FAST = 2;
const KEY = 'parchi:v8';

interface Sheet { view: () => SheetView; sel?: Selection }

let table: Table | null = null;
let sheet: Sheet | null = null;
let timer = 0;
/** 已自动弹出过的决定，避免关掉后反复弹出。 */
let asked = -1;
let roundShown = 0;
let resultShown = false;
let tutorShown = -1;
let speed = Number(load('speed') ?? 1);
if (!SPEEDS[speed]) speed = 1;
/** 得分提示：在菜单里开关，在桌面上收起或展开。 */
let hintsOn = load('hints') !== false;
let hintsOpen = true;
let goalsShown = false;
/** 操作提醒：事件卡片、少种一棵、里程碑等。 */
let remindOn = load('remind') !== false;
let eventShown = 0;
/** 本轮已提醒过跳过里程碑。 */
let skipShown = 0;
let setup: GameSetup = { playerCount: 4, seed: '', park: '', style: 'full', ...(load('setup') as Partial<GameSetup> | null) };

function load(k: string): unknown {
  try { return JSON.parse(localStorage.getItem(`${KEY}:${k}`) ?? 'null'); } catch { return null; }
}
function save(k: string, v: unknown): void {
  try {
    if (v === null) localStorage.removeItem(`${KEY}:${k}`);
    else localStorage.setItem(`${KEY}:${k}`, JSON.stringify(v));
  } catch { /* 无法保存时照常游戏 */ }
}

const tutorial = (): Tutorial | null => (table instanceof Tutorial ? table : null);
/** 真人现在能做的动作；教程中只留规定的那一个。 */
function options(): Action[] {
  const t = tutorial();
  return t ? t.legal.filter((a) => t.allows(a)) : table?.legal ?? [];
}

// ---------- 首页 ----------

function renderStart(): void {
  const rs = createRuleset();
  const [min = 3, max = 6] = rs.config.players;
  const radio = (name: keyof GameSetup, value: string, label: string): string =>
    `<label class="radio"><input type="radio" name="${name}" value="${value}" ${String(setup[name]) === value ? 'checked' : ''}><span>${label}</span></label>`;
  const fresh = !load('seen');
  app.innerHTML = `<div class="start">${SCENE}<div class="inner">
    <h1>公园大作战</h1><p class="sub">Parchi in gioco! 经营一座米兰公园，六轮后公共价值最高者获胜。</p><p class="author">作者 Zimu</p>
    <section class="release"><p><b>当前版本 ${CURRENT.id}</b>　${CURRENT.title}<br><small>提交号 ${BUILD} · ${CURRENT.date}</small></p><button class="btn" data-act="versions">更新记录</button></section>
    ${load('game') ? '<button class="btn primary wide" data-act="resume">继续上一局</button>' : ''}
    <section class="lead${fresh ? ' fresh' : ''}"><div><h2>${fresh ? '第一次玩？先走一遍教程' : '新手教程'}</h2><p>边玩边学，约5分钟。随时可以退出。</p></div><button class="btn${fresh ? ' primary' : ''}" data-act="tutorial">${load('tut') ? '继续教程' : '新手教程'}</button></section>
    <section class="lead"><div><h2>规则书</h2><p>完整规则，线上和线下通用，末尾附里程碑板和计分表。</p></div><button class="btn" data-act="rules">打开规则书</button></section>
    <form id="setup">
      <fieldset><legend>总人数（含你）</legend>${Array.from({ length: max - min + 1 }, (_, i) => radio('playerCount', String(min + i), `${min + i}人`)).join('')}</fieldset>
      <fieldset><legend>电脑难度</legend>${radio('style', 'easy', '轻松')}${radio('style', 'full', '普通')}</fieldset>
      <fieldset class="parks"><legend>你的公园</legend>${radio('park', '', '<b>随机分配</b>')}${Object.values(rs.parks).map((p) =>
        radio('park', p.id, `<b>${p.name}</b> ${p.role}<span class="chips">${p.goals.map((g) => chip(g)).join('')}</span><small>${p.ability}</small>`)).join('')}</fieldset>
      <details><summary>指定种子</summary><label class="seed" for="seed">同一种子、同样设置，牌序相同；留空则随机<input id="seed" name="seed" value="" autocomplete="off" maxlength="40"></label></details>
      <div class="btns"><button class="btn primary" type="submit">开始游戏</button><button class="btn" type="button" data-act="about">关于</button></div>
    </form></div></div>`;
}

function readSetup(form: HTMLFormElement): void {
  const f = new FormData(form);
  setup = {
    playerCount: Number(f.get('playerCount')), style: f.get('style') === 'easy' ? 'easy' : 'full',
    park: String(f.get('park') ?? ''), seed: String(f.get('seed') ?? '').trim(),
  };
}

function begin(t: Table): void {
  table = t;
  asked = tutorShown = -1;
  resultShown = false;
  goalsShown = false;
  roundShown = t.view.round - 1;
  eventShown = t.view.round;
  skipShown = 0;
  save('seen', true);
  save('active', t instanceof Tutorial ? 'tut' : 'game');
  closeSheet();
  update();
}

const newSession = (seed = ''): Session => new Session({ ...setup, seed: seed || Math.random().toString(36).slice(2, 10) });

function resume(): boolean {
  const s = load('game') as Saved | null;
  try {
    if (s) {
      begin(new Session(s.setup, s.log));
      return true;
    }
  } catch { /* 规则数据已更新，旧档不能重放 */ }
  save('game', null);
  return false;
}

function toStart(): void {
  clearTimeout(timer);
  table = null;
  save('active', null);
  closeSheet();
  if (location.hash === '#rules') location.hash = '';
  renderStart();
}

// ---------- 流程 ----------

/** 每次状态变化后调用：存档、重画，并安排下一步。 */
function update(): void {
  if (!table) return;
  const t = tutorial();
  if (t) save('tut', t.finished ? null : t.index);
  else save('game', table.over ? null : (table as Session).saved);
  render();
  notify();
  schedule();
}

/** 只有一种选择（不抵消、不响应、暴风雨只能扣分），自动执行。 */
function forced(legal: Action[]): boolean {
  return legal.length === 1 && (legal[0]!.type === 'respond' || legal[0]!.type === 'call_answer' || legal[0]!.type === 'storm_pay');
}

let pressing = false;

function schedule(): void {
  clearTimeout(timer);
  if (!table || sheet) return; // 弹层打开时，电脑等着
  const t = tutorial();
  if (t) return scheduleTutorial(t);
  const s = table as Session;
  const v = s.view;
  if (s.over) {
    if (!resultShown) {
      resultShown = true;
      timer = window.setTimeout(showResult, 500);
    }
    return;
  }
  if (remindOn && v.phase !== 'opening' && eventShown < v.round) {
    const { round } = v;
    timer = window.setTimeout(() => {
      eventShown = round;
      openSheet({ view: () => eventSheet(v) });
    }, 300);
    return;
  }
  const mine = v.pending && v.waiting.includes(ME) && v.pending.type !== 'opening';
  if (mine) {
    const legal = s.legal;
    // 没有可用的响应，自动跳过
    if (forced(legal)) timer = window.setTimeout(() => act(legal[0]!), SPEEDS[speed]![1]);
    else if (asked !== s.log.length) {
      asked = s.log.length;
      timer = window.setTimeout(decide, 250);
    }
    return;
  }
  if (v.next === 'round' && speed !== FAST && roundShown < v.round) {
    timer = window.setTimeout(() => {
      roundShown = v.round;
      const all = s.messages.filter((m) => m.round === v.round).map((m) => m.text);
      openSheet({ view: () => roundSheet(v, all.slice(all.lastIndexOf('同时亮牌') + 1)) });
    }, 600);
    return;
  }
  // 扣牌时电脑同时进行，走得快些；亮牌之后留出看清的时间
  const pace = (v.phase === 'commit' && !v.next) || v.pending?.type === 'call' ? 0.3 : v.next === 'reveal' ? 0.8 : 1;
  const go = (): void => {
    // 手指正按着时先不重画，否则这次点击会落空
    if (pressing) timer = window.setTimeout(go, 60);
    else if (s.step() !== 'idle') update();
  };
  timer = window.setTimeout(go, SPEEDS[speed]![1] * pace);
}

function scheduleTutorial(t: Tutorial): void {
  if (t.finished) return openSheet({ view: () => lessonSheet(t.view, true) });
  const b = t.beat!;
  if (b.kind === 'auto') {
    timer = window.setTimeout(() => {
      t.next();
      update();
    }, b.action.type === 'open' || b.action.type === 'trade_done' || b.action.type === 'ready' ? 150 : 750);
  } else if (b.kind === 'say' && t.over) openSheet({ view: () => lessonSheet(t.view, false) });
  else if (b.kind === 'do' && t.view.pending && t.view.pending.type !== 'opening' && asked !== t.index) {
    asked = t.index;
    timer = window.setTimeout(decide, 350);
  }
}

function tip(): TutorTip | null {
  const b = tutorial()?.beat;
  return b && b.kind !== 'auto' ? { step: b.step, title: b.title, text: b.text, next: b.kind === 'say' } : null;
}

/** 能力生效、分数变化等的短暂提示。 */
function notify(): void {
  for (const text of table!.notices.splice(0)) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    toasts.append(el);
    setTimeout(() => el.remove(), 3000);
  }
  while (toasts.children.length > 2) toasts.firstElementChild!.remove();
}

function act(...actions: Action[]): void {
  if (!table) return;
  const t = tutorial();
  if (t && !(actions.length === 1 && t.allows(actions[0]!))) return;
  closeSheet();
  if (t) t.next();
  else for (const a of actions) table.apply(a);
  update();
}

function showResult(): void {
  if (table?.result) openSheet({ view: () => resultSheet(table!.view, table!.result!) });
}

// ---------- 真人的决定 ----------

function pick(title: string, prompt: string, list: Action[], confirm: string, extra: Button[] = [], picks: string[] = [], intro = '', dim = false, preview = false): void {
  const s: Sheet = { sel: { options: list, picks }, view: () => pickSheet(table!.view, title, prompt, s.sel!, { confirm, extra, intro, dim, preview }) };
  openSheet(s);
}

const button = (a: Action, label: string, primary = false): Button => ({ label, act: `do|${table!.legal.findIndex((x) => sameAction(x, a))}`, primary, disabled: !options().some((x) => sameAction(x, a)) });

/** 打开当前必须作出的决定。 */
function decide(): void {
  if (!table) return;
  const v = table.view;
  const p = v.pending;
  const { legal } = table;
  const can = options();
  if (!p || legal.length === 0) return;
  const zh = (c: CardId): string => v.ruleset.cards[c]!.zh;
  const kinds = (c: CardId): string => v.ruleset.cards[c]!.attributes.map((a) => ATTR[a].zh).join('、');
  const find = (f: (a: Action) => boolean): Action[] => legal.filter(f);
  const simple = (title: string, body: string, buttons: Button[]): void => openSheet({ view: () => ({ title, body, buttons }) });
  switch (p.type) {
    case 'call': {
      const pass = find((a) => a.type === 'call_answer' && a.give === null).map((a) => button(a, '不响应'));
      return pick(`${playerName(v, p.from)}喊价`, `用这张牌，换一张带${chip(p.want)}的植物。你的响应只有对方看得到，对方可能收到几份响应，只选一张。`,
        can.filter((a) => a.type === 'call_answer' && a.give !== null), '响应', pass, [], `<div class="onsale">${card(v, p.give, `card|other|${p.give}`)}</div>`, true);
    }
    case 'call_choice':
      return pick('选择响应', `你用<b>${zh(p.give)}</b>（${kinds(p.give)}）换其中一张。`, can.filter((a) => a.type === 'call_choose' && a.player !== null), '成交',
        find((a) => a.type === 'call_choose' && a.player === null).map((a) => button(a, '全部拒绝')));
    case 'after_trade':
      return simple('交易完成', `<p>要发动专属技能吗？${v.ruleset.parks[v.players[ME]!.park]!.ability}。整局一次。</p>`,
        legal.map((a) => button(a, a.type === 'ability' ? '发动' : '留到以后', a.type === 'ability')));
    case 'draw_discard':
      return pick('弃一张手牌', `多抽了${p.queue[0]!.cards}张，现在选${p.queue[0]!.cards}张手牌弃掉。`, can, '弃掉');
    case 'skill': {
      const sk = skillText(v.ruleset, p.skill);
      const skip = find((a) => a.type === 'skip_skill').map((a) => button(a, '放弃技能'));
      return pick(`${zh(p.card)}：${sk.zh}`, sk.text, can.filter((a) => a.type === 'skill'), p.skill === 'scambio' ? '确认，接着种植' : '发动', skip);
    }
    case 'must_plant':
    case 'after_skill': {
      const plants = can.filter((a) => a.type === 'plant');
      const extra = legal.flatMap((a) => (a.type === 'skill_draw' ? [button(a, `抽${p.draw === 1 ? '一' : p.draw}张牌`)] : a.type === 'skip_plant' ? [button(a, '不种了')] : []));
      const draw = p.draw > 0 ? '也可以不种，改为抽一张牌。' : '';
      if (p.type === 'must_plant') return pick('资源调配', `现在选一张手牌种下。${draw}`, plants, '种下', extra, [], '', false, hintsOn);
      if (!legal.some((a) => a.type === 'plant')) return simple('技能用完了', '<p>你没有可以种的手牌，可以抽一张牌。</p>', extra);
      // 教程里种植按钮不可选，仍列出手牌
      return pick('还可以从手里种一棵', `选一张种下，也可以不种。${draw}`, plants.length ? plants : [], '选一张种下', extra, [], '', plants.length === 0, hintsOn);
    }
    case 'milestone': {
      const skip = find((a) => a.type === 'milestone_pass').map((a) => button(a, '这轮先不占'))[0] ?? null;
      const pass = skip && remindOn && !tutorial() && skipShown < v.round ? { ...skip, act: 'skip-milestone' } : skip;
      const s: Sheet = { sel: { options: can.filter((a) => a.type === 'milestone'), picks: [] }, view: () => milestoneSheet(table!.view, s.sel!, pass, remindOn) };
      return openSheet(s);
    }
    case 'trapianto':
      return simple('有人要移栽你的植物', `<p>${playerName(v, p.from)}要用<b>${zh(p.own)}</b>（${kinds(p.own)}）换走你的<b>${zh(p.theirs)}</b>（${kinds(p.theirs)}）。</p>${legal.some((a) => a.type === 'respond' && a.with === 'protezione') ? `<p class="note">打出庇护：抵消移栽${v.ruleset.abilities.skills.protezione.gainCard ? `，并获得对方的这张牌（${zh(p.card)}）` : v.ruleset.abilities.skills.protezione.drawCards ? '，再抽一张牌' : ''}。</p>` : ''}`, respondButtons(legal));
    case 'storm': {
      const ways = [...new Set(legal.flatMap((a) => (a.type === 'storm_pay' ? [a.discard.length] : [])))].sort((a, b) => b - a);
      const exempt = find((a) => a.type === 'respond').map((a) => button(a, ''))[0] ?? null;
      return openSheet({ view: () => stormSheet(table!.view, ways, exempt) });
    }
    case 'event_bonus':
      return simple('获得事件积分', `<p>要发动专属技能吗？${v.ruleset.parks[v.players[ME]!.park]!.ability}。整局一次。</p>`,
        legal.map((a) => button(a, a.type === 'event_bonus' && a.use ? '发动' : '留到以后', a.type === 'event_bonus' && a.use)));
    case 'order_events':
      return simple('决定事件顺序', `<p>接下来两张事件，先公布哪一张？只有你知道。</p>`,
        legal.map((a) => button(a, a.type === 'order_events' ? `先${a.order.map((x) => v.ruleset.events[x]!.zh).join('，后')}` : '', true)));
  }
}

function respondButtons(legal: Action[]): Button[] {
  const v = table!.view;
  return legal.flatMap((a) => (a.type !== 'respond' ? []
    : [button(a, a.with === 'pass' ? '不抵消' : a.with === 'ability' ? '用专属技能抵消' : `打出${v.ruleset.cards[a.card]!.zh}抵消`, a.with !== 'pass')])).sort((a, b) => Number(!!b.primary) - Number(!!a.primary));
}

/** 本轮还能再扣几张。 */
function freeSlots(v: PlayerView): number {
  const me = v.players[ME]!;
  return 1 + me.extraPlants - me.placed.length;
}

function dock(): { prompt: string; buttons: Button[]; active: boolean } {
  const v = table!.view;
  const { legal } = table!;
  const can = options();
  const me = v.players[ME]!;
  const enabled = (f: (a: Action) => boolean): boolean => can.some(f);
  if (table!.over) return { prompt: '对局结束', active: true, buttons: tutorial() ? [] : [{ label: '查看得分', act: 'result', primary: true }, { label: '再来一局', act: 'again' }] };
  if (v.pending?.type === 'opening' && v.waiting.includes(ME)) return { prompt: '开局种植：点一张手牌种下', active: true, buttons: [] };
  if (v.pending && v.waiting.includes(ME)) {
    if (forced(legal)) return { prompt: v.pending.type === 'call' ? `你没有带${ATTR[v.pending.want].zh}的牌，跳过` : v.pending.type === 'storm' ? '暴风雨：你没有手牌，只能扣分' : '你没有可用的庇护', active: false, buttons: [] };
    return { prompt: '轮到你决定', active: true, buttons: [{ label: '作出选择', act: 'decide', primary: true, disabled: can.length === 0 }] };
  }
  const others = v.waiting.filter((i) => i !== ME && i >= 0);
  const thinking = others.length ? `${playerName(v, others[0]!)}${others.length > 1 ? `等${others.length}人` : ''}正在考虑` : { reveal: '准备亮牌', event: '准备结算事件', round: '本轮结束' }[v.next ?? 'round'];
  const ability: Button[] = legal.some((a) => a.type === 'ability') ? [{ label: '专属技能', act: 'ability', disabled: !enabled((a) => a.type === 'ability') }] : [];
  if (v.phase === 'trade' && v.waiting.includes(ME)) {
    const call = legal.some((a) => a.type === 'call');
    const swap = legal.some((a) => a.type === 'exchange');
    return {
      prompt: `轮到你交易：${call && swap ? '可喊价一次，也可与苗圃交换' : call ? '可喊价一次' : swap ? '还可与苗圃交换' : '已经换完了'}`, active: true,
      buttons: [...(call ? [{ label: '喊价', act: 'call', primary: true, disabled: !enabled((a) => a.type === 'call') }] : []),
        { label: '结束交易', act: 'ask-done', primary: !call, disabled: !enabled((a) => a.type === 'trade_done') }, ...ability],
    };
  }
  if (v.phase === 'commit') {
    if (me.ready) return { prompt: v.next ? '所有人都扣好了，准备亮牌' : me.placed.length ? `已扣好，等其他人。${thinking}` : `你没有手牌，跳过。${thinking}`, active: false, buttons: legal.map((a) => button(a, '撤回')) };
    const free = morePlants(v);
    const e = v.ruleset.events[v.currentEvent]!;
    const note = remindOn && !tutorial() && eventReminder(myEffect(v), 'commit');
    return {
      active: true,
      prompt: me.placed.length === 0 ? `扣牌：点一张手牌，横放种植，竖放用技能${note ? `。${note}` : ''}` : free > 0 ? (e.effect.type === 'extra_plant' ? `今天是${e.zh}，还可以再种一棵` : `还可以再种${free}棵`) : '确认后，所有人扣好之前仍可撤回',
      buttons: [...(me.placed.length ? [{ label: '确认扣牌', act: 'ready', primary: free < 1, disabled: !enabled((a) => a.type === 'ready') }] : []),
        ...legal.flatMap((a) => (a.type === 'unplace' ? [button(a, `收回${v.ruleset.cards[a.card]!.zh}`)] : [])), ...ability],
    };
  }
  return { prompt: thinking, active: false, buttons: [] };
}

/** 点手牌或苗圃：放大查看，并列出能做的事。 */
function openCard(zone: string, id: CardId): void {
  const v = table!.view;
  const { legal } = table!;
  const p = v.ruleset.cards[id]!;
  const uses = (a: Action): boolean => tokensOf(a).includes(id);
  const allow = (f: (a: Action) => boolean): boolean => !options().some(f);
  const buttons: Button[] = [];
  let note = '';
  if (zone === 'hand' && v.pending?.type === 'opening') {
    buttons.push(...legal.filter((a) => a.type === 'open' && a.cards.length === 1 && uses(a)).map((a) => button(a, '种下', true)));
  } else if (v.pending && v.waiting.includes(ME)) {
    buttons.push({ label: '回到选择', act: 'decide', primary: true });
  } else if (v.phase === 'trade' && (zone === 'hand' || zone === 'nursery')) {
    if (legal.some((a) => a.type === 'exchange' && uses(a))) buttons.push({ label: zone === 'hand' ? '与苗圃交换' : '用手牌换这张', act: `exchange|${id}`, primary: true, disabled: allow((a) => a.type === 'exchange') });
    if (zone === 'hand' && legal.some((a) => a.type === 'call')) buttons.push({ label: '用它喊价', act: `call|${id}`, primary: true, disabled: allow((a) => a.type === 'call') });
    if (!v.waiting.includes(ME)) note = v.players[ME]!.doneTrading ? '你的交易回合已结束；别人喊价时仍可响应。' : '轮到你时，可以用手牌喊价或与苗圃交换。';
    else
    if (v.ruleset.events[v.currentEvent]!.effect.block_nursery_trade) note = '市政施工：本轮不能与苗圃交换。';
    else if (v.players[ME]!.exchanged) note = '本轮已经和苗圃换过了。';
  } else if (v.phase === 'commit' && zone === 'hand' && !v.players[ME]!.ready) {
    const me = v.players[ME]!;
    const full = freeSlots(v) < 1;
    const skillTaken = me.placed.some((x) => x.use === 'skill');
    const noTarget = p.skill === 'trapianto' && !canTransplant(v.ruleset, v.players, ME);
    // 第一张可种植或用技能，之后的只能种植；名额已满时是替换
    const second = full ? me.placed.length > 1 && !skillTaken : me.placed.length > 0;
    const canSkill = p.skill !== 'protezione' && !noTarget && !second;
    const t = tutorial();
    const locked = (use: 'plant' | 'skill'): boolean => !!t && !t.allows({ type: 'place', card: id, use });
    buttons.push({ label: USE.plant, act: `place|plant|${id}`, primary: true, disabled: locked('plant') }, { label: USE.skill, act: `place|skill|${id}`, primary: canSkill, disabled: !canSkill || locked('skill') });
    note = p.skill === 'protezione' ? '庇护不能竖放。留在手里，有人移栽你的植物时才能打出。' : noTarget ? '现在没有可以移栽的植物，不能竖放。' : !canSkill ? '第二张只能种植。想用技能，先收回已扣下的牌，再把它作为第一张。' : skillCost(v, id);
    if (full) note += ` 会替换已扣下的${v.ruleset.cards[me.placed.at(-1)!.card!]!.zh}。`;
  }
  const where = { hand: '你的手牌', nursery: '苗圃', discard: '弃牌堆', other: '对方公开的牌' }[zone] ?? '';
  openSheet({ view: () => cardSheet(v, id, where, [...buttons, { label: '关闭', act: 'close' }], note, zone === 'hand' && hintsOn) });
}

/** 竖放的代价：这张弃掉，再种一棵又要用一张手牌。 */
function skillCost(v: PlayerView, id: CardId): string {
  const { skill } = v.ruleset.cards[id]!;
  const name = skillText(v.ruleset, skill).zh;
  const left = v.hand.length - 1;
  const draw = activePerk(v.ruleset, v.players[ME]!, 'draw_after_skill') ? '也可以不种，改为抽一张牌。' : '';
  if (left < 1) return `竖放后，亮牌时发动${name}，这张牌弃掉。你没有别的手牌，不能再种一棵。${draw && skill !== 'scambio' ? '可以抽一张牌。' : ''}`;
  return `竖放后，亮牌时发动${name}，这张牌弃掉。${name}＋${skill === 'scambio' ? '' : '再'}种一棵，手牌剩${left - 1}张。${draw}`;
}

function openAbility(): void {
  const v = table!.view;
  const list = options().filter((a) => a.type === 'ability');
  const first = list[0];
  if (!first) return;
  const text = v.ruleset.parks[v.players[ME]!.park]!.ability;
  if (tokensOf(first).length > 0) return pick('专属技能', `${text}。整局一次。`, list, '发动');
  openSheet({ view: () => ({ title: '专属技能', body: `<p>${text}。</p><p>整局只能用一次，现在发动吗？</p>`, buttons: [button(table!.legal.find((a) => a.type === 'ability')!, '发动', true), { label: '先不用', act: 'close' }] }) });
}

function openCall(card = ''): void {
  const list = options().filter((a) => a.type === 'call');
  if (list.length) pick('喊价', '公开一张手牌，再选一种想要的属性。其他人各自决定要不要响应，你从中选一张，也可以全部拒绝。每轮一次。', list, '喊价', [], card ? [card] : []);
}

// ---------- 画面 ----------

function render(): void {
  if (!table) return;
  const d = dock();
  // 两项目标刚都满时，自动展开一次提示区
  if (!goalsShown && table.view.phase !== 'opening' && goalsDone(table.view)) goalsShown = hintsOpen = true;
  const main = app.querySelector('.table');
  const keep = [main?.scrollTop ?? 0, app.querySelector('.hand')?.scrollLeft ?? 0, app.querySelector('.hand')?.scrollTop ?? 0] as const;
  const focused = (document.activeElement as HTMLElement | null)?.dataset?.act;
  app.innerHTML = renderGame({ view: table.view, ...d, messages: table.messages.map((m) => m.text), speed: SPEEDS[speed]![0], tutor: sheet ? null : tip(), tutorial: !!tutorial(), remind: remindOn, hints: !hintsOn || tutorial() ? 'off' : hintsOpen ? 'open' : 'closed' });
  if (main) app.querySelector('.table')!.scrollTop = keep[0];
  const hand = app.querySelector('.hand')!;
  hand.scrollLeft = keep[1];
  hand.scrollTop = keep[2];
  if (focused && !sheet) app.querySelector<HTMLElement>(`[data-act="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  highlight();
}

/** 教程：标出当前要看或要点的地方。 */
function highlight(): void {
  const t = tutorial();
  const b = t?.beat;
  for (const el of document.querySelectorAll('.hl')) el.classList.remove('hl');
  if (!t || !b || b.kind === 'auto') return;
  const root: ParentNode = sheet ? dlg : app;
  let el = root.querySelector<HTMLElement>(b.focus);
  // 弹层里选好之后，指向确认按钮
  if (sheet && (!el || el.classList.contains('picked'))) el = dlg.querySelector<HTMLElement>('.sheet-foot .primary:enabled') ?? el;
  if (!el && !sheet) el = app.querySelector<HTMLElement>('.dock .btns .primary:enabled');
  if (!el || el.classList.contains('sheet')) return;
  el.classList.add('hl');
  const key = t.index * 2 + (sheet ? 1 : 0);
  if (tutorShown !== key || sheet) {
    tutorShown = key;
    el.scrollIntoView({ block: 'nearest', inline: 'center' });
    if (!sheet && el.closest('.table')) el.scrollIntoView({ block: 'center' });
  }
}

function openSheet(s: Sheet): void {
  clearTimeout(timer);
  sheet = s;
  drawSheet();
  if (table) render(); // 教程说明移到弹层里
}

function drawSheet(): void {
  if (!sheet) return;
  const top = dlg.open ? dlg.querySelector('.sheet-body')?.scrollTop ?? 0 : 0;
  const focused = (document.activeElement as HTMLElement | null)?.dataset?.act;
  dlg.innerHTML = sheetHtml(sheet.view(), tutorBar(tip()));
  if (!dlg.open) dlg.showModal();
  dlg.querySelector('.sheet-body')!.scrollTop = top;
  (focused ? dlg.querySelector<HTMLElement>(`[data-act="${CSS.escape(focused)}"]`) : dlg.querySelector<HTMLElement>('h2'))?.focus({ preventScroll: true });
  highlight();
}

/** 图标的一句话说明，点任意处消失。 */
function showTip(text: string): void {
  hideTip();
  const el = document.createElement('div');
  el.className = dlg.open ? 'tipbox up' : 'tipbox'; // 弹层的按钮在底部，说明放上面
  el.setAttribute('role', 'status');
  el.textContent = text;
  (dlg.open ? dlg : document.body).append(el); // 弹层打开时，外面的内容会被遮住
}
function hideTip(): boolean {
  const old = document.querySelector('.tipbox');
  old?.remove();
  return !!old;
}

function closeSheet(): void {
  sheet = null;
  if (dlg.open) dlg.close();
}

/** 关掉弹层，回到桌面继续。必须看完的弹层不能关。 */
function dismiss(): void {
  if (!sheet || sheet.view().sticky) return;
  closeSheet();
  if (table) {
    render();
    schedule();
  }
}

/** 在首页打开整页规则书；对局中用弹层，不离开牌桌。 */
function openRules(): void {
  if (!table) { location.hash = 'rules'; return showRules(); }
  openSheet({ view: () => ({ title: '规则书', body: rulebook(createRuleset()), buttons: [{ label: '打印或存为PDF', act: 'print', primary: true }, { label: '关闭', act: 'close' }], wide: true }) });
}

function showRules(): void {
  app.innerHTML = rulesPage(createRuleset());
  window.scrollTo(0, 0);
}

function fillPrint(): void { printArea.innerHTML = rulebook(createRuleset()); }

// ---------- 事件 ----------

dlg.addEventListener('cancel', (ev) => {
  ev.preventDefault();
  dismiss();
});

document.addEventListener('pointerdown', () => { pressing = true; });
// click 紧跟在 pointerup 之后，等它处理完再放开
for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => setTimeout(() => { pressing = false; }));

document.addEventListener('click', (ev) => {
  const tipped = hideTip();
  if (ev.target === dlg) return tipped ? undefined : dismiss();
  // 卡牌和对手面板里的图标：照常打开，再弹出说明；选牌时只选牌
  const mark = (ev.target as Element).closest<HTMLElement>('[data-tip]');
  if (mark && /^(card|seat|look)\|/.test(mark.closest<HTMLElement>('[data-act]')?.dataset.act ?? '')) {
    const [kind = '', id = ''] = mark.dataset.tip!.split('|');
    setTimeout(() => showTip(tipText(createRuleset(), kind, id)));
  }
  const el = (ev.target as Element).closest<HTMLElement>('[data-act]');
  if (!el || el.matches(':disabled')) return;
  const [cmd = '', a = '', b = ''] = el.dataset.act!.split('|');
  const v = table?.view;
  switch (cmd) {
    // 首页和菜单
    case 'versions': return openSheet({ view: () => ({ title: '更新记录', body: versionList(), buttons: [{ label: '关闭', act: 'close', primary: true }], wide: true }) });
    case 'about': return openSheet({ view: () => ({ ...ABOUT, body: `${ABOUT.body}<p>版本 ${CURRENT.id}，提交号 ${BUILD}</p>` }) });
    case 'rules': return openRules();
    case 'print': fillPrint(); return window.print();
    case 'toc': return document.getElementById(`rule-${a}`)?.scrollIntoView({ block: 'start' });
    case 'tip': return showTip(tipText(createRuleset(), a, b));
    case 'help': return openSheet({ view: () => helpSheet(createRuleset()) });
    case 'tutorial': {
      const at = table ? 0 : Number(load('tut') ?? 0);
      return begin(new Tutorial(at));
    }
    case 'tut-next': {
      const t = tutorial();
      if (t?.beat?.kind !== 'say') return;
      closeSheet();
      t.next();
      return update();
    }
    case 'tut-quit': return toStart();
    case 'tut-play': return begin(newSession());
    case 'resume': {
      if (resume()) return;
      renderStart();
      return openSheet({ view: () => ({ title: '无法继续', body: '<p>规则数据已更新，旧的对局不能接着玩。</p>', buttons: [{ label: '知道了', act: 'close', primary: true }] }) });
    }
    case 'again': return begin(newSession());
    case 'home': return toStart();
    case 'close': return dismiss();
    case 'menu': return openSheet({ view: () => ({
      title: '菜单', body: tutorial() ? '<p>退出后，下次可以接着看。</p>' : `<p>进度会自动保存，离开后可以继续。</p><p class="where">版本 ${CURRENT.id}（${BUILD}）</p>`,
      buttons: [{ label: '继续玩', act: 'close', primary: true }, { label: '回到首页', act: 'home' }, ...(tutorial() ? [] : [{ label: `得分提示：${hintsOn ? '开' : '关'}`, act: 'hints-set' }, { label: `操作提醒：${remindOn ? '开' : '关'}`, act: 'remind-set' }]), { label: '规则书', act: 'rules' }, { label: '关于', act: 'about' }],
    }) });
    case 'remind-set': save('remind', (remindOn = !remindOn)); return drawSheet();
    case 'hints-set': save('hints', (hintsOn = !hintsOn)); return drawSheet();
    case 'hints': hintsOpen = !hintsOpen; return render();
    case 'speed': speed = (speed + 1) % SPEEDS.length; save('speed', speed); render(); return schedule();
  }
  if (!table || !v) return;
  switch (cmd) {
    case 'log': return openSheet({ view: () => logSheet(table!.view, table!.messages, table!.result, table instanceof Session ? table.setup.seed : '') });
    case 'board': return openSheet({ view: () => boardSheet(v) });
    case 'discards': return openSheet({ view: () => listSheet('弃牌堆', v, v.discard) });
    case 'seat': {
      return openSheet({ view: () => seatSheet(v, Number(a)) });
    }
    case 'result': return showResult();
    case 'round-next':
      closeSheet();
      (table as Session).step();
      return update();
    // 牌
    case 'card': return openCard(a, b);
    case 'look': return openSheet({ view: () => cardSheet(v, a, Number(b) === ME ? '已种在你的公园' : `已种在${playerName(v, Number(b))}`, [{ label: '关闭', act: 'close', primary: true }]) });
    case 'tok': {
      if (!sheet?.sel) return;
      sheet.sel = toggle(sheet.sel, a, (t) => groupOf(v, t));
      return drawSheet();
    }
    case 'confirm': {
      const done = sheet?.sel && complete(sheet.sel);
      return done ? act(done) : undefined;
    }
    case 'do': return table.legal[Number(a)] && act(table.legal[Number(a)]!);
    case 'decide': return decide();
    case 'ability': return openAbility();
    case 'storm': {
      const list = options().filter((x) => x.type === 'storm_pay' && x.discard.length === Number(a));
      if (list.length === 1) return act(list[0]!);
      return pick('夏季暴风雨', `选${a}张手牌弃掉。`, list, '弃掉', [{ label: '换一种付法', act: 'decide' }]);
    }
    case 'call': return openCall(a);
    case 'exchange': {
      const list = options().filter((x) => x.type === 'exchange');
      const two = list.some((x) => x.give.length > 1);
      return pick('与苗圃交换', two ? `${perkText(v.ruleset, 'acqua').zh}：可换一张或两张，换出和换入的张数要相同。` : '选一张手牌，再选一张苗圃中的植物。', list, '交换', [], [a]);
    }
    case 'ask-done': return act({ type: 'trade_done' });
    case 'ready': {
      if (remindOn && a !== 'sure' && askMore(v)) {
        return openSheet({ view: () => ({ title: '还可以再种一棵', body: '<p>你还可以多种一棵，确定不种吗？</p>', buttons: [{ label: '再种一棵', act: 'close', primary: true }, { label: '不种了', act: 'ready|sure' }] }) });
      }
      return act({ type: 'ready' });
    }
    case 'close-event':
      closeSheet();
      return update();
    case 'skip-milestone': {
      skipShown = v.round;
      const skip = table.legal.find((x) => x.type === 'milestone_pass');
      return skip && openSheet({ view: () => skipMilestoneSheet(table!.view, button(skip, '这轮不占')) });
    }
    case 'place': {
      const me = v.players[ME]!;
      const place: Action = { type: 'place', card: b, use: a === 'skill' ? 'skill' : 'plant' };
      if (freeSlots(v) > 0) return act(place);
      // 名额已满：收回一张再扣。要竖放时，优先收回已竖放的那张
      const old = (a === 'skill' ? me.placed.find((x) => x.use === 'skill') : undefined) ?? me.placed.at(-1)!;
      return act({ type: 'unplace', card: old.card! }, place);
    }
  }
});

document.addEventListener('change', (ev) => {
  const form = (ev.target as Element).closest<HTMLFormElement>('#setup');
  if (form) readSetup(form);
});
document.addEventListener('submit', (ev) => {
  ev.preventDefault();
  readSetup(ev.target as HTMLFormElement);
  save('setup', { ...setup, seed: '' });
  begin(newSession(setup.seed));
  setup.seed = '';
});

// 刷新或切回来时，直接回到原来的地方
const active = load('active');
addEventListener('beforeprint', fillPrint);
addEventListener('hashchange', () => {
  if (table) return;
  if (location.hash === '#rules') showRules(); else renderStart();
});
if (location.hash === '#rules') showRules();
else if (active === 'tut') begin(new Tutorial(Number(load('tut') ?? 0)));
else if (active !== 'game' || !resume()) renderStart();
