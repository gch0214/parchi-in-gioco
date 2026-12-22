// 版本号和更新记录，显示在首页。改规则或界面时在最前面加一条。
declare const __BUILD__: string | undefined;

/** 提交号，构建时写入；开发和测试时没有。 */
export const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : '开发中';

export interface Version { id: string; date: string; title: string; rules: string[]; app: string[] }

export const VERSIONS: readonly Version[] = [
  {
    id: 'v0.7', date: '2026-12-22', title: '移栽定案，60张植物',
    rules: [
      '庇护抵消移栽后，移栽牌进弃牌堆，打出庇护的人抽一张牌，不再获得对方的牌。',
      '欧洲槭的技能由庇护改为移栽。',
      '刺槐、悬铃木和白蜡树各加1张，植物牌共60张。',
    ],
    app: ['电脑按新规则重新估算里程碑能力的价值。'],
  },
  {
    id: 'v0.6', date: '2026-12-21', title: '技能后可再种一棵',
    rules: [
      '用完育苗、再生或移栽后，可以再从手里种一棵，也可以不种。',
      '先锋能力改为：用完技能后，可以不再种树，改为抽一张牌。打出庇护不再触发。',
      '夏季暴风雨可以把事件积分扣成负数，总分也可以是负数。',
    ],
    app: [
      '每轮开始用大卡片介绍事件；影响到某一步时，在旁边再提醒一次。',
      '城市造林日显示两个空位，少种时会先问一声。',
      '里程碑名额占满后变灰；最后一轮拿能力、跳过占领时会提醒。',
      '手牌、对手面板和里程碑窗口里的图标都能点开看说明。',
      '首页写明版本，并加上这份更新记录。',
    ],
  },
  {
    id: 'v0.5', date: '2026-12-21', title: '暴风雨、庇护和目标计分',
    rules: [
      '夏季暴风雨改为付两份代价：每份弃1张手牌，或扣1分。大家同时秘密选择。',
      '庇护只能抵消移栽，抵消后获得对方的移栽牌；不能再抵消暴风雨。',
      '遮荫能力改为整座公园的植物都不能被移栽，不再免除暴风雨。',
      '公园目标改为2个得1分，3个得2分，4个得4分。',
      'Parco delle Cave 的专属技能：免除暴风雨，或抵消一次移栽。',
    ],
    app: ['增加得分提示和图标说明。'],
  },
  {
    id: 'v0.4', date: '2026-12-21', title: '抢里程碑和公开喊价',
    rules: [
      '里程碑每种属性的名额有限，先到先得。',
      '交易改为公开喊价：公开一张手牌，说出想要的属性，再从响应中选一张。',
      '牌的方向表示用途：横放种植，竖放用技能，大家同时亮牌。',
      '每局改为6轮，植物牌增加到57张。',
    ],
    app: ['改为一名真人对电脑，增加新手教程和完整规则书，适配手机和平板。'],
  },
  {
    id: 'v0.3', date: '2026-12-21', title: '里程碑和开局种植',
    rules: ['增加里程碑：达到数量后，选择拿分或拿长期能力。', '开局每人先种下一棵植物。', '调整夏季暴风雨。'],
    app: [],
  },
  { id: 'v0.2', date: '2026-12-21', title: '第一个可玩的版本', rules: ['基本规则：种植、技能、交易和城市事件。'], app: ['可以在网页上和电脑对战。'] },
];

export const CURRENT = VERSIONS[0]!;

export function versionList(): string {
  const list = (title: string, xs: string[]): string => (xs.length ? `<h4>${title}</h4><ul>${xs.map((x) => `<li>${x}</li>`).join('')}</ul>` : '');
  return `<p>当前版本 <b>${CURRENT.id}</b>，提交号 <b>${BUILD}</b></p>${VERSIONS.map((v, i) =>
    `<section class="version"><h3>${v.id}　${v.title}${i === 0 ? ' <span class="tag now">当前</span>' : ''}</h3><p class="where">${v.date}</p>${list('规则', v.rules)}${list('界面', v.app)}</section>`).join('')}`;
}
