// 新手教程：固定牌序的真实对局，用同一个规则引擎。这里只有剧本，没有规则。
import { createRuleset, sameAction, SYSTEM, type Action, type NewGameOptions, type PlayerId } from '../engine/index.ts';
import { Table } from './session.ts';

interface Talk { step: number; title: string; text: string; /** 高亮的位置（CSS 选择器）。 */ focus: string }
export type Beat =
  /** 看完点“下一步”。 */
  | ({ kind: 'say' } & Talk)
  /** 真人必须亲手完成的动作。 */
  | ({ kind: 'do'; action: Action } & Talk)
  /** 对手或系统的固定动作。 */
  | { kind: 'auto'; player: PlayerId; action: Action };

const [NORD, PORTELLO, SEMPIONE] = [0, 1, 2];
export const TUTORIAL_STEPS = 13;

export function tutorialOptions(): NewGameOptions {
  return {
    playerCount: 3, seed: 'tutorial', parks: ['nord', 'portello', 'sempione'],
    ruleset: createRuleset({ config: { rounds: 2 } }),
    stacked: {
      startPlayer: PORTELLO, events: ['migrazione', 'foliage'],
      deck: [
        // 起始手牌：每人轮流一张
        'farnia#1', 'betulla#1', 'platano#2', 'platano#1', 'olmo#1', 'frassino#2', 'pioppo_bianco#1', 'frassino#1', 'acero#2',
        'acero#1', 'carpino#1', 'taxodio#1', // 苗圃
        'cedro#1', 'salice#1', 'ippocastano#1', // 第一轮抽牌，从 Portello 开始
        'ginkgo#1', 'tiglio#1', 'carpino#2', // 第二轮，从 Sempione 开始
        'pino_nero#1', 'frassino#3', // 补苗圃，庇护后抽牌
      ],
    },
  };
}

const auto = (player: PlayerId, ...actions: Action[]): Beat[] => actions.map((action) => ({ kind: 'auto', player, action }));
const advance = auto(SYSTEM, { type: 'advance' });

export const SCRIPT: readonly Beat[] = [
  { kind: 'say', step: 1, title: '认识公园', focus: '.own', text: '你扮演 Parco Nord，目标是森林和生态栖息（简称“栖息”）。每个目标有2个得1分，有3个得3分。' },
  { kind: 'do', step: 2, title: '开局种植', focus: '[data-card="farnia#1"]', action: { type: 'open', cards: ['farnia#1'] },
    text: '每张植物有两种属性，欧洲栎正好是你要的森林和栖息。点它，再点“种下”。' },
  ...auto(PORTELLO, { type: 'open', cards: ['betulla#1'] }),
  ...auto(SEMPIONE, { type: 'open', cards: ['platano#2'] }),

  { kind: 'say', step: 3, title: '第一轮事件', focus: '.event', text: '候鸟迁徙：这一轮结束时，栖息最多的公园得2分。每轮开始人人抽一张，你抽到了七叶树。' },
  ...auto(PORTELLO, { type: 'call', give: 'olmo#1', want: 'acqua' }),
  ...auto(SEMPIONE, { type: 'call_answer', give: null }),
  { kind: 'do', step: 4, title: '公开喊价', focus: '[data-card="pioppo_bianco#1"]', action: { type: 'call_answer', give: 'pioppo_bianco#1' },
    text: 'Portello 公开榆树，喊价想要水岸；榆树正好有你要的森林和栖息。你的白杨带水岸，选它，再点“响应”。' },
  ...auto(PORTELLO, { type: 'call_choose', player: NORD }, { type: 'trade_done' }),
  ...auto(SEMPIONE, { type: 'trade_done' }),
  { kind: 'do', step: 4, title: '轮到你', focus: '[data-act="ask-done"]', action: { type: 'trade_done' },
    text: '成交，榆树当轮就能用；你自己每轮也可以喊价一次：公开一张手牌，说出想要的属性。每轮只能成交一次，所以现在点“结束交易”。' },

  { kind: 'do', step: 5, title: '扣牌：横放是种植', focus: '[data-card="olmo#1"]', action: { type: 'place', card: 'olmo#1', use: 'plant' },
    text: '每轮扣下一张牌：横放表示种植，竖放表示用技能，别人只看得到方向。点榆树，选“横放·种植”。' },
  ...auto(PORTELLO, { type: 'place', card: 'frassino#1', use: 'plant' }, { type: 'ready' }),
  ...auto(SEMPIONE, { type: 'place', card: 'frassino#2', use: 'plant' }, { type: 'ready' }),
  { kind: 'do', step: 5, title: '亮牌', focus: '[data-act="ready"]', action: { type: 'ready' },
    text: '确认之前可以收回重选。点“确认扣牌”，大家一起亮牌。' },
  ...advance,

  ...advance,
  { kind: 'say', step: 6, title: '结算事件', focus: '.own .score', text: '你有2个栖息，是最多的，得2分。结算之前本来可以占里程碑，但要有3个同样的属性，现在还没有人够。' },
  ...advance,

  { kind: 'say', step: 7, title: '第二轮：观赏秋色', focus: '.event', text: '这轮比森林：你有2个，Sempione 有1个。你抽到了椴树。' },
  ...auto(SEMPIONE, { type: 'trade_done' }),
  { kind: 'say', step: 8, title: '苗圃', focus: '.nursery', text: '轮到你交易时，还可以用一张手牌换苗圃里的一张，每轮一次。这次先不换，也不喊价。' },
  { kind: 'do', step: 8, title: '苗圃', focus: '[data-act="ask-done"]', action: { type: 'trade_done' }, text: '点“结束交易”，进入扣牌。' },
  ...auto(PORTELLO, { type: 'trade_done' }),

  { kind: 'do', step: 9, title: '使用技能：竖放', focus: '[data-card="tiglio#1"]', action: { type: 'place', card: 'tiglio#1', use: 'skill' },
    text: '椴树的技能是育苗：从苗圃取一张直接种下。点椴树，选“竖放·技能”。' },
  ...auto(PORTELLO, { type: 'place', card: 'pioppo_bianco#1', use: 'skill' }, { type: 'ready' }),
  ...auto(SEMPIONE, { type: 'place', card: 'acero#2', use: 'plant' }, { type: 'ready' }),
  { kind: 'do', step: 9, title: '使用技能：竖放', focus: '[data-act="ready"]', action: { type: 'ready' }, text: 'Portello 也竖放了一张，说明它要用技能。点“确认扣牌”。' },
  ...advance,
  { kind: 'do', step: 9, title: '育苗', focus: '[data-card="taxodio#1"]', action: { type: 'skill', skill: 'propagazione', take: 'taxodio#1' },
    text: '选落羽杉种下，你的栖息就有3个了，目标从1分升到3分。' },
  { kind: 'do', step: 9, title: '还可以再种一棵', focus: '.sheet-foot [data-act^="do|"]', action: { type: 'skip_plant' },
    text: '用完技能，还可以从手里再种一棵。但手牌用掉不会补，七叶树马上有用，这次点“不种了”。' },
  ...auto(PORTELLO, { type: 'skill', skill: 'trapianto', own: 'betulla#1', target: NORD, theirs: 'farnia#1' }),
  { kind: 'do', step: 10, title: '庇护', focus: '.sheet-foot .primary:enabled', action: { type: 'respond', with: 'protezione', card: 'ippocastano#1' },
    text: 'Portello 用刚换走的白杨发动移栽，要拿桦树换你的欧洲栎。打出七叶树抵消，再抽一张牌。' },
  ...auto(PORTELLO, { type: 'skip_plant' }),
  { kind: 'do', step: 11, title: '占领里程碑', focus: '[data-act="tok|m:habitat:ability"]', action: { type: 'milestone', attribute: 'habitat', choice: 'ability' },
    text: '栖息有3个，可以占里程碑拿能力；等到4个可以改拿2分，但名额有限，可能被抢走。这次拿能力：事件比较时多算1个，马上就能用。' },
  ...advance,
  { kind: 'say', step: 11, title: '比较数量', focus: '.own .score', text: '你和 Sempione 都有2个森林，但栖息能力让你多算1个，所以你单独得2分。如果并列最多，并列的人都得2分。' },
  ...advance,
  { kind: 'say', step: 12, title: '计分', focus: '.sheet', text: '正式游戏共六轮，剩余手牌每2张得1分。教程只玩两轮，来看看你的得分。' },
];

/** 按剧本推进的一局。index 指向当前这一拍；重放前面的动作即可恢复进度。 */
export class Tutorial extends Table {
  index = 0;

  constructor(index = 0) {
    super(tutorialOptions());
    while (this.index < Math.min(index, SCRIPT.length)) this.next();
    this.notices = [];
  }

  get beat(): Beat | null { return SCRIPT[this.index] ?? null; }
  get finished(): boolean { return this.index >= SCRIPT.length; }

  /** 当前这一步允许真人做的动作。 */
  allows(a: Action): boolean { return this.beat?.kind === 'do' && sameAction(a, this.beat.action); }

  /** 完成当前这一拍：说明翻页、执行规定动作。 */
  next(): void {
    const b = this.beat;
    if (!b) return;
    if (b.kind === 'auto') this.apply(b.action, b.player);
    if (b.kind === 'do') this.apply(b.action);
    this.index++;
  }
}
