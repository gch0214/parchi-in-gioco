import './style.css';
import { ATTRIBUTES, createRuleset, type Action, type Attribute, type CardId } from '../engine/index.ts';
import { SCENE } from './icons.ts';
import { chip, renderGame, renderMilestone, renderResult, type Button, type Screen } from './render.ts';
import { complete, startsWith, toggle, tokensOf, type Selection } from './select.ts';
import { Session, type GameSetup, type Saved } from './session.ts';
import { ATTR, effectText, perkText, playerName, skillText } from './text.ts';

const app = document.getElementById('app')!;
const toasts = document.getElementById('toasts')!;
const dlg = document.getElementById('dlg') as HTMLDialogElement;
const SPEEDS = [['慢', 1500], ['正常', 750], ['快', 120]] as const;
const KEY = 'parchi:v3';

let session: Session | null = null;
let selection: Selection | null = null;
let focus: CardId | null = null;
let timer = 0;
let resultShown = false;
let quiet = false;
let speed = Number(load('speed') ?? 1);
if (!SPEEDS[speed]) speed = 1;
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

// ---------- 开始页 ----------

function renderStart(): void {
  const rs = createRuleset();
  const saved = load('game') as Saved | null;
  const radio = (name: keyof GameSetup, value: string, label: string): string =>
    `<label class="opt"><input type="radio" name="${name}" value="${value}" ${String(setup[name]) === value ? 'checked' : ''}><span>${label}</span></label>`;
  app.innerHTML = `<div class="start">${SCENE}<div class="inner">
    <h1>米兰公园大作战</h1><p class="sub">Parchi in gioco! 经营一座米兰公园，五轮后公共价值最高者获胜。</p>
    ${saved ? '<button class="btn primary" data-act="resume">继续上一局</button>' : ''}
    <form id="setup">
      <fieldset><legend>电脑对手</legend>${[3, 4, 5, 6].map((n) => radio('playerCount', String(n), `${n - 1}名`)).join('')}</fieldset>
      <fieldset><legend>电脑水平</legend>${radio('style', 'greedy', '入门：只种植和换牌')}${radio('style', 'full', '标准：会交易和用技能')}</fieldset>
      <fieldset class="parks"><legend>你的公园</legend>${radio('park', '', '<b>随机</b>')}${Object.values(rs.parks).map((p) =>
        radio('park', p.id, `<b>${p.name}</b> ${p.role}<span class="chips">${p.goals.map((g) => chip(g)).join('')}</span><small>${p.ability}</small>`)).join('')}</fieldset>
      <label class="seed" for="seed">种子（留空则随机；同一种子牌序相同）<input id="seed" name="seed" value="" autocomplete="off" maxlength="40"></label>
      <div class="btns"><button class="btn primary" type="submit">开始</button><button class="btn" type="button" data-act="help">规则</button><button class="btn" type="button" data-act="about">关于</button></div>
    </form></div></div>`;
}

function readSetup(form: HTMLFormElement): void {
  const f = new FormData(form);
  setup = {
    playerCount: Number(f.get('playerCount')),
    style: f.get('style') === 'greedy' ? 'greedy' : 'full',
    park: String(f.get('park') ?? ''),
    seed: String(f.get('seed') ?? '').trim(),
  };
}

function begin(s: Session): void {
  session = s;
  selection = null;
  focus = null;
  resultShown = false;
  scrollTo(0, 0);
  advance();
}

// ---------- 流程 ----------

/** 每次状态变化后调用：重画，并在需要时安排下一步。 */
function advance(): void {
  clearTimeout(timer);
  if (!session) return;
  save('game', session.over ? null : session.saved);
  const legal = session.legal;
  selection = legal.length ? autoSelection(legal) : null;
  render();
  notify();
  if (legal[0]?.type === 'milestone') return open(renderMilestone(session.view, legal));
  if (session.over) {
    if (!resultShown) {
      resultShown = true;
      timer = window.setTimeout(() => session?.result && open(renderResult(session.view, session.result)), 600);
    }
  } else if (legal.length === 1 && legal[0]!.type === 'respond') {
    timer = window.setTimeout(() => act(legal[0]!), SPEEDS[speed]![1]); // 没有可用的响应，自动跳过
  } else if (!legal.length) {
    timer = window.setTimeout(() => {
      const before = session!.messages.length;
      session!.stepAi();
      quiet = session!.messages.length === before; // 没有可看的变化（如跳过交易），不必停顿
      advance();
    }, quiet ? 60 : SPEEDS[speed]![1]);
  }
}

/** 能力生效的短暂提示。 */
function notify(): void {
  for (const text of session!.notices.splice(0)) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    toasts.append(el);
    setTimeout(() => el.remove(), 3200);
  }
}

function act(a: Action): void {
  if (!session) return;
  if (dlg.open) dlg.close();
  selection = null;
  focus = null;
  session.apply(a);
  advance();
}

/** 必须立即作出的选择，直接进入选牌状态。 */
function autoSelection(legal: Action[]): Selection | null {
  const v = session!.view;
  if (v.milestones.length) return null;
  const make = (prompt: string, options: Action[], confirm = true): Selection => ({ prompt, options, fixed: [], picks: [], confirm });
  switch (v.pending?.type) {
    case 'must_plant': return make('资源调配：选一张手牌种下', legal, false);
    case 'trade_answer': return make(`${playerName(v, v.pending.from)}出示${v.ruleset.cards[v.pending.give]!.zh}（${v.ruleset.cards[v.pending.give]!.attributes.map((a) => ATTR[a].zh).join('、')}），想和你换一张。选一张手牌回换，或拒绝`, legal.filter((a) => a.type === 'trade_answer' && a.give !== null));
    case 'opening': return make(`开局种植：选${v.ruleset.config.starting_planted}张手牌种下，所有人同时亮出`, legal);
    case 'draw_discard': return make(`${perkText(v.ruleset, 'bosco').zh}：多抽了${v.pending.cards}张，现在选${v.pending.cards}张手牌弃掉`, legal);
    case 'storm': {
      const e = v.ruleset.events[v.currentEvent]!.effect;
      if (e.type !== 'storm') return null;
      const can = (t: Action['type']): boolean => legal.some((a) => a.type === t);
      const ways = [can('discard') ? `选${e.discard}张手牌弃掉` : '', can('lose_planted') ? `选自己公园里的${e.or_lose_planted}张植物失去` : ''].filter(Boolean);
      return make(`暴风雨：${ways.join('，或')}`, legal.filter((a) => a.type === 'discard' || a.type === 'lose_planted'));
    }
    default: return null;
  }
}

function abilitySelection(options: Action[]): Selection {
  const multi = options.some((a) => a.type === 'ability' && a.ability === 'exchange');
  return {
    prompt: multi ? '选手牌和等量的苗圃植物，然后确认' : '选一张要拿的植物', options, fixed: [], picks: [], confirm: multi,
  };
}

const PICK_PROMPT: Record<string, [string, boolean]> = {
  exchange: ['选苗圃中要换来的植物', false],
  trade_propose: ['选要交易的公园', false],
  propagazione: ['选苗圃中要种下的植物', false],
  rigenerazione: ['选弃牌堆中要种下的植物', false],
  trapianto: ['选自己的一张植物，再选对方的一张，然后确认', true],
  scambio: ['选手牌和等量的苗圃植物，然后确认；之后再种一张', true],
};
const kindOf = (a: Action): string => (a.type === 'skill' ? a.skill : a.type);

function screen(): Screen {
  const s = session!;
  const v = s.view;
  const { legal } = s;
  const buttons: Button[] = [];
  let prompt = '';
  const index = (a: Action): string => `do:${legal.indexOf(a)}`;

  if (s.over) {
    prompt = '对局结束';
    buttons.push({ label: '查看结果', act: 'result', primary: true }, { label: '再来一局', act: 'again' });
  } else if (!legal.length) {
    prompt = v.actor === null ? '' : `${playerName(v, v.actor)}正在考虑`;
  } else if (v.milestones.length) {
    prompt = '里程碑：拿分还是拿能力？';
    buttons.push({ label: '作出选择', act: 'milestone', primary: true });
  } else if (selection) {
    prompt = selection.prompt;
  } else if (v.pending) {
    const p = v.pending;
    if (p.type === 'trapianto') prompt = `${playerName(v, p.from)}要用${v.ruleset.cards[p.own]!.zh}换走你的${v.ruleset.cards[p.theirs]!.zh}`;
    else if (p.type === 'event_bonus') prompt = '你获得了事件积分，是否发动专属技能额外得分？';
    else if (p.type === 'order_events') prompt = '决定接下来两张事件的顺序';
    else if (p.type === 'trade_confirm') prompt = `${playerName(v, p.to)}愿意用${v.ruleset.cards[p.get]!.zh}换你的${v.ruleset.cards[p.give]!.zh}`;
    else prompt = '负面事件即将结算';
  } else if (v.phase === 'trade') {
    prompt = focus ? '要把这张牌拿去交易吗？' : '交易时间：选一张手牌向别人提议交换，或跳过';
  } else {
    const t = v.turn!;
    prompt = focus ? '这张牌怎么用？'
      : t.actionLeft || t.extraPlants ? `轮到你：选一张手牌，种下或发动技能${t.exchangeOpen ? '。种植前可先与苗圃换一张' : ''}` : '可以发动专属技能，或结束回合';
  }

  for (const a of legal) {
    if (v.milestones.length) break;
    if (selection && !(selection.fixed.length === 0 && v.pending)) break;
    if (a.type === 'respond') {
      buttons.push({
        act: index(a), primary: a.with !== 'pass',
        label: a.with === 'pass' ? '不抵消' : a.with === 'ability' ? '用专属技能抵消' : `弃${v.ruleset.cards[a.card]!.zh}，用庇护抵消`,
      });
    } else if (a.type === 'trade_answer' && a.give === null) buttons.push({ act: index(a), label: '拒绝' });
    else if (a.type === 'trade_confirm') buttons.push({ act: index(a), label: a.accept ? '成交' : '不换了', primary: a.accept });
    else if (a.type === 'event_bonus') buttons.push({ act: index(a), label: a.use ? '发动' : '留到以后', primary: a.use });
    else if (a.type === 'order_events') buttons.push({ act: index(a), label: `先${a.order.map((x) => v.ruleset.events[x]!.zh).join('，再')}` });
  }

  if (!v.pending && !v.milestones.length && legal.length) {
    if (selection) buttons.push({ act: 'cancel', label: '返回' });
    else {
      if (focus) for (const k of new Set(legal.filter((a) => startsWith(a, focus!)).map(kindOf))) {
        const label = k === 'plant' ? '种下' : k === 'exchange' ? '与苗圃交换' : k === 'trade_propose' ? '提议交易' : `发动${skillText(v.ruleset, v.ruleset.cards[focus]!.skill).zh}`;
        buttons.push({ act: `use:${k}`, label, primary: k === 'plant' || k === 'trade_propose' });
      }
      if (legal.some((a) => a.type === 'ability')) buttons.push({ act: 'ability', label: '发动专属技能' });
      for (const a of legal) {
        if (a.type === 'trade_pass') buttons.push({ act: index(a), label: '跳过交易' });
        if (a.type === 'end_turn') buttons.push({ act: index(a), label: '结束回合', primary: !v.turn?.actionLeft && !v.turn?.extraPlants });
      }
    }
  }
  return { view: v, legal, selection, focus, prompt, buttons, messages: s.messages, result: s.result };
}

function render(): void {
  // 整页重画；保留键盘焦点和手牌滚动位置
  const active = (document.activeElement as HTMLElement | null)?.dataset?.act;
  const scroll = app.querySelector('.hand')?.scrollLeft ?? 0;
  app.innerHTML = renderGame(screen());
  document.getElementById('speed')!.textContent = `速度：${SPEEDS[speed]![0]}`;
  const hand = app.querySelector('.hand');
  if (hand) hand.scrollLeft = scroll;
  if (active) app.querySelector<HTMLElement>(`[data-act="${CSS.escape(active)}"]`)?.focus({ preventScroll: true });
}

function onCard(token: string): void {
  if (!session) return;
  if (!selection) {
    focus = focus === token ? null : token;
    return render();
  }
  selection = toggle(selection, token);
  const a = complete(selection);
  if (a && !selection.confirm) return act(a);
  render();
}

function open(html: string): void {
  dlg.innerHTML = html;
  if (!dlg.open) dlg.showModal();
}

document.addEventListener('click', (ev) => {
  if (ev.target === dlg) return dlg.close();
  const el = (ev.target as Element).closest<HTMLElement>('[data-act]');
  if (!el) return;
  const [cmd, ...rest] = el.dataset.act!.split(':');
  const arg = rest.join(':');
  const legal = session?.legal ?? [];
  switch (cmd) {
    case 'card': return onCard(arg);
    case 'do': return legal[Number(arg)] && act(legal[Number(arg)]!);
    case 'use': {
      const options = legal.filter((a) => kindOf(a) === arg && startsWith(a, focus!));
      if (arg === 'plant') return act(options[0]!);
      let [prompt, confirm] = PICK_PROMPT[arg]!;
      if (arg === 'exchange' && options.some((a) => tokensOf(a).length > 2)) {
        [prompt, confirm] = ['选苗圃中要换来的植物；也可再选一张手牌，一共换两张，然后确认', true];
      }
      selection = { prompt, confirm, options, fixed: [focus!], picks: [] };
      return render();
    }
    case 'ability': {
      const options = legal.filter((a) => a.type === 'ability');
      if (options.length === 1 && tokensOf(options[0]!).length === 0) return act(options[0]!);
      focus = null;
      selection = abilitySelection(options);
      return render();
    }
    case 'confirm': {
      const a = selection && complete(selection);
      return a ? act(a) : undefined;
    }
    case 'cancel': selection = null; return render();
    case 'speed': speed = (speed + 1) % SPEEDS.length; save('speed', speed); return render();
    case 'milestone': return open(renderMilestone(session!.view, legal));
    case 'help': return open(helpHtml());
    case 'about': return open(ABOUT);
    case 'close': return dlg.close();
    case 'quit':
      if (session?.over) return toStart();
      return open('<h2>离开这一局？</h2><p>进度已保存，可以在开始页继续。</p><div class="btns"><button class="btn primary" data-act="start">离开</button><button class="btn" data-act="close">继续玩</button></div>');
    case 'start': case 'again': return toStart();
    case 'result': return session?.result ? open(renderResult(session.view, session.result)) : undefined;
    case 'copylog': {
      navigator.clipboard?.writeText(JSON.stringify(session?.saved)).then(() => (el.textContent = '已复制'), () => (el.textContent = '无法复制'));
      return;
    }
    case 'resume': {
      const s = load('game') as Saved | null;
      try { if (s) return begin(new Session(s.setup, s.log)); } catch { /* 规则数据已更新，旧档不能重放 */ }
      save('game', null);
      renderStart();
      return open('<h2>无法继续</h2><p>规则数据已更新，旧的对局不能接着玩。</p><div class="btns"><button class="btn primary" data-act="close">知道了</button></div>');
    }
  }
});

function toStart(): void {
  clearTimeout(timer);
  session = null;
  if (dlg.open) dlg.close();
  renderStart();
}

document.addEventListener('change', (ev) => {
  const form = (ev.target as Element).closest<HTMLFormElement>('#setup');
  if (form) readSetup(form);
});
document.addEventListener('submit', (ev) => {
  ev.preventDefault();
  readSetup(ev.target as HTMLFormElement);
  save('setup', { ...setup, seed: '' });
  begin(new Session({ ...setup, seed: setup.seed || Math.random().toString(36).slice(2, 10) }));
});

// ---------- 说明 ----------

const ABOUT = `<h2>关于</h2>
<p>《Parchi in gioco! 米兰公园大作战》是一款3–6人卡牌桌游的网页试玩版，规则仍在调整。</p>
<p>植物的属性是为游戏设定的简化标签，不代表植物的全部生态功能。</p>
<p>“公共价值”是游戏指标，不是对真实公园的评价。</p>
<p>本游戏与公园管理机构、米兰市政府及任何品牌无关。</p>
<div class="btns"><button class="btn primary" data-act="close">关闭</button></div>`;

function helpHtml(): string {
  const rs = createRuleset();
  const c = rs.config;
  const skills = ['protezione', 'propagazione', 'trapianto', 'rigenerazione', 'scambio'] as const;
  return `<h2>规则</h2>
  <p>开局每人发${c.starting_hand}张手牌，选${c.starting_planted}张种下。共${c.rounds}轮，实体版每局约${rs.abilities.durationMinutes.join('–')}分钟。每轮：</p>
  <ol><li>公布一张城市事件。</li><li>每人可与别人交换一张手牌。</li><li>轮流行动：抽一张牌；可用一张手牌换苗圃的一张；然后种下一张手牌，或弃掉一张手牌发动它的技能。</li><li>所有人行动后结算事件。</li></ol>
  <h3>里程碑</h3><p>某种属性首次达到${c.milestone_threshold}个时，立即二选一：拿${c.milestone_points}分，或激活长期能力。每种属性整局一次。能力在属性不足${c.milestone_threshold}个时暂停，恢复后自动生效。</p>
  <ul>${ATTRIBUTES.map((a) => `<li>${chip(a)} <b>${perkText(rs, a).zh}</b>：${perkText(rs, a).text}</li>`).join('')}</ul>
  <h3>计分</h3><ul><li>每张已种植的植物${c.points_per_plant}分。</li><li>两项公园目标，各按属性数量计分：${Object.entries(c.goal_points).map(([k, n]) => `${k}个${n}分`).join('，')}，取最高一档。</li><li>里程碑积分和事件积分。</li>${c.hand_cards_per_point ? `<li>剩余手牌每${c.hand_cards_per_point}张1分。</li>` : ''}</ul>
  <h3>属性</h3><p class="chips">${(Object.keys(ATTR) as Attribute[]).map((a) => `${chip(a)} ${ATTR[a].it}`).join(' ')}</p>
  <h3>植物技能</h3><ul>${skills.map((k) => `<li><b>${skillText(rs, k).zh} ${skillText(rs, k).it}</b>：${skillText(rs, k).text}</li>`).join('')}</ul>
  <h3>事件</h3><ul>${Object.values(rs.events).map((e) => `<li><b>${e.zh} ${e.it}</b>：${effectText(e.effect)}</li>`).join('')}</ul>
  <div class="btns"><button class="btn primary" data-act="close">关闭</button></div>`;
}

renderStart();
