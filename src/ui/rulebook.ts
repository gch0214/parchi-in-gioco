// 完整规则书。网页内阅读与打印同用这一份；数值和卡牌内容都取自数据文件，不会与实际规则脱节。
import { ATTRIBUTES, goalPoints, goalTop, type Attribute, type Ruleset, type SkillId } from '../engine/index.ts';
import { CURRENT } from './versions.ts';
import { icon } from './icons.ts';
import { ATTR, effectText, perkText, skillText } from './text.ts';

/** 可以点的属性标签：弹出这种属性对应能力的一句话说明。 */
export function tipChip(a: Attribute, extra = '', goal = false): string {
  return `<button type="button" class="chip a-${a}${goal ? ' goal' : ''}" data-act="tip|attr|${a}">${icon(a)}${ATTR[a].zh}${extra}</button>`;
}

export const SKILLS: readonly SkillId[] = ['protezione', 'propagazione', 'trapianto', 'rigenerazione', 'scambio'];

/** 卡牌里的属性标签：点它照常打开这张牌，并弹出说明。 */
export function cardChip(a: Attribute, goal = false): string {
  return `<span class="chip a-${a}${goal ? ' goal' : ''}" data-tip="attr|${a}">${icon(a)}${ATTR[a].zh}</span>`;
}

export function chip(a: Attribute, extra = '', goal = false): string {
  return `<span class="chip a-${a}${goal ? ' goal' : ''}">${icon(a)}${ATTR[a].zh}${extra}</span>`;
}

const table = (head: string[], rows: string[][]): string =>
  `<div class="scroll"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${c}</th>` : `<td>${c}</td>`)).join('')}</tr>`).join('')}</tbody></table></div>`;

export function goalText(rs: Ruleset): string {
  return Object.entries(rs.config.goal_points).map(([k, n]) => `${k}个${Number(k) === goalTop(rs) ? '及以上' : ''}得${n}分`).join('，');
}

export function slotText(rs: Ruleset): string {
  const by = new Map<number, string[]>();
  for (const [n, k] of Object.entries(rs.config.milestone_slots)) by.set(k, [...(by.get(k) ?? []), n]);
  return [...by].map(([k, ns]) => `${ns.length > 1 ? `${ns[0]}–${ns.at(-1)}` : ns[0]}人局${k}个`).join('，');
}

/** 如“每种3张，欧洲栎、银杏、垂柳各4张”。 */
function copiesText(plants: Ruleset['plants'][string][]): string {
  const usual = Math.min(...plants.map((p) => p.copies));
  const more = plants.filter((p) => p.copies > usual);
  if (more.length === 0) return `每种${usual}张`;
  return `${more.map((p) => p.zh).join('、')}各${more[0]!.copies}张，其余每种${usual}张`;
}

export function rulebook(rs: Ruleset): string {
  const c = rs.config;
  const [min = 3, max = 6] = c.players;
  const plants = Object.values(rs.plants);
  const parks = Object.values(rs.parks);
  const events = Object.values(rs.events);
  const slots = Math.max(...Object.values(c.milestone_slots));
  const total = Object.keys(rs.cards).length;
  const storm = events.find((e) => e.effect.type === 'storm')?.effect;
  const costs = storm?.type === 'storm' ? storm.costs : 0;
  const gain = rs.abilities.skills.protezione.gainCard === true;
  const cave = parks.find((p) => rs.abilities.parks[p.id]?.type === 'block')?.name ?? '';
  const maxSwap = rs.abilities.skills.scambio.maxCards ?? 0;
  const attrs = (xs: readonly Attribute[]): string => `<span class="chips">${xs.map((a) => chip(a)).join('')}</span>`;

  const sections: [string, string, string][] = [
    ['intro', '游戏简介', `<p>每位玩家经营一座米兰公园：种植植物，应对全城共同的事件，争夺“公共价值”（Valore Pubblico）积分。${c.rounds}轮之后，积分最高者获胜。</p>
      <p>${min}–${max}人，每局约${rs.abilities.durationMinutes.join('–')}分钟。</p>
      <p>三件事最要紧：</p>
      <ul><li><b>一牌两用。</b>同一张植物，可以种下，也可以弃掉来发动技能。</li><li><b>目标不同。</b>每座公园看重的属性不一样，对你没用的牌可能是别人急需的，所以要交易。</li><li><b>名额有限。</b>里程碑先到先得：早占拿能力，等久一点拿分，但可能被人抢走。</li></ul>`],

    ['parts', '配件', `<ul><li>植物牌${total}张：${plants.length}种。${copiesText(plants)}</li><li>公园身份牌${parks.length}张</li><li>城市事件牌${events.length}张（以上三种共${total + parks.length + events.length}张）</li><li>里程碑板1块：六种属性各${slots}格</li><li>每人${ATTRIBUTES.length}枚本色标记，用来占里程碑</li><li>起始玩家标记1个，计分用纸笔</li></ul>
      <p>没有里程碑板时，在纸上画六行，写上属性名，占领时写下公园名和“分”或“能”即可。</p>`],

    ['card', '看懂一张植物牌', `<p>每张植物牌上有三样东西：名称、<b>两种属性</b>、<b>一种技能</b>。</p>
      <p>种下后，它的两种属性各为你的公园加1个。发动技能时，它进入弃牌堆，属性不算。</p>
      <p>六种属性是：</p>${attrs(ATTRIBUTES)}<p>某种属性的数量，等于你已种植的植物中带有它的张数。每种属性出现在${plants.filter((p) => p.attributes.includes('ombra')).length}种植物上。</p>`],

    ['setup', '准备', `<ol><li>每人随机拿一张公园身份牌，正面朝上放在面前。</li>
      <li>洗匀植物牌，每人发${c.starting_hand}张。手牌不给别人看。</li>
      <li>每人从手牌中选${c.starting_planted}张，面朝下放好。所有人选好后同时翻开，这就是你最先种下的植物。开局种植后不占里程碑。</li>
      <li>翻开${c.nursery}张植物，排在桌面中央，作为公共<b>苗圃</b>。其余植物牌面朝下作为牌堆。</li>
      <li>洗匀事件牌，随机抽${c.rounds}张，面朝下叠成本局的事件牌堆。其余收回盒中，不看。</li>
      <li>随机决定起始玩家，拿起始玩家标记。</li>
      <li>摆好里程碑板。每种属性可用的名额：${slotText(rs)}。人少时盖住多余的格子。</li></ol>`],

    ['round', '每轮流程', `<p>共${c.rounds}轮。每轮依次是六个阶段。</p>
      <h4>1. 公布事件，全员抽牌</h4><p>翻开一张事件，所有人可见；大多数事件到本轮最后才结算。然后每人抽一张植物。有“${perkText(rs, 'bosco').zh}”能力的玩家此时多抽一张，再弃掉一张手牌。</p>
      <h4>2. 公开喊价交易</h4><p>从起始玩家开始，按座位顺序，每人进行一个交易回合。在自己的回合里可以喊价一次，也可以跳过：</p>
      <ol><li><b>喊价：</b>选一张手牌向全场公开，并说出一种想要的属性。</li>
      <li><b>响应：</b>其他玩家可以各选一张带有该属性的手牌，面朝下推给喊价者，也可以不响应。只有喊价者能看这些牌。</li>
      <li><b>选择：</b>喊价者选其中一张成交，或全部拒绝。</li>
      <li><b>交换：</b>成交的两张牌立即交换，本轮就能用。没成交的牌各自收回。</li></ol>
      <ul><li>每人每轮最多成交${c.trades_per_round}次，自己喊价和响应别人合并计算。已达上限的玩家不能再喊价或响应。</li>
      <li>喊价没有成交，不占成交次数，但本轮不能重新喊价。</li>
      <li>全场只知道喊价者换出的牌、想要的属性和成交双方。换来的是哪张牌，不公开。</li>
      <li>口头承诺没有约束力，可以反悔。</li>
      <li><b>苗圃交换：</b>在自己的回合里，喊价之前或之后，可以用${rs.abilities.nurseryExchangeCards}张手牌换苗圃中的${rs.abilities.nurseryExchangeCards}张，每轮一次。</li></ul>
      <p>所有人的回合都结束后，进入下一阶段。开始扣牌后不能再交易。</p>
      <h4>3. 秘密扣牌</h4><p>每人选一张手牌，面朝下放在自己的公园前。<b>牌的方向表示用途：</b></p>
      <div class="ways"><figure><i class="back h"></i><figcaption><b>横放：种植</b></figcaption></figure><figure><i class="back v"></i><figcaption><b>竖放：使用技能</b></figcaption></figure></div>
      <ul><li>方向是公开的，牌面保密。所有人扣好之前可以改；都扣好之后不能再改。</li><li>有手牌就必须扣一张；没有手牌则跳过。</li><li>庇护不能竖放。因事件或专属技能多扣的牌都必须横放，所以每人每轮至多竖放一张。</li></ul>
      <h4>4. 同时亮牌</h4><ol><li>所有人同时翻开。横放的植物<b>全部先种下</b>。</li><li>然后从起始玩家开始，按座位顺序逐个结算竖放的技能。技能的目标在轮到自己时才选。</li>
      <li>用完育苗、再生或移栽后，可以<b>再从手里种一棵</b>，也可以不种。然后才轮到下一位结算技能。</li></ol>
      <h4>5. 占领里程碑</h4><p>从起始玩家开始，按座位顺序，每人可占领最多${c.milestones_per_round}个里程碑，也可以不占。见“里程碑”一节。</p>
      <h4>6. 结算事件</h4><p>按事件牌结算。然后起始玩家标记交给左侧下一位，开始新的一轮。</p>`],

    ['skills', '五种植物技能', `<p>竖放扣下的牌，亮牌后发动技能，结算后进入弃牌堆。庇护是例外：它只能从手牌打出。</p>
      ${table(['技能', '效果'], SKILLS.map((k) => [`${skillText(rs, k).zh}<br><small>${skillText(rs, k).it}</small>`, skillText(rs, k).text]))}
      <ul><li><b>技能后再种一棵：</b>育苗、再生、移栽结算后，可以再选一张手牌种下，也可以不种；没有手牌就跳过。手牌用掉不补。资源调配本来就包含种一张手牌，不再另外多种。庇护是响应，也不能多种。</li>
      <li><b>没有目标：</b>轮到你时没有可选的目标（例如弃牌堆是空的），这张牌直接弃掉；育苗、再生、移栽此时仍可再种一棵。主动放弃技能的，牌同样弃掉，但不能再种，也不能抽牌。</li>
      <li><b>移栽：</b>双方都至少要有一张已种植的植物。宣布要换的两张牌后，先问对方是否抵消。用庇护抵消时，庇护进弃牌堆，${gain ? '对方获得这张移栽牌，加入手牌' : `移栽牌也进弃牌堆${rs.abilities.skills.protezione.drawCards ? `，打出庇护的人抽${rs.abilities.skills.protezione.drawCards}张牌` : ''}`}，植物不动。用${cave}的专属技能抵消时，移栽牌照常进弃牌堆。无论怎样被抵消，发动移栽的人仍可再种一棵。</li>
      ${gain ? '<li><b>得到的移栽牌：</b>从下一轮起才能扣下，本轮也不能用资源调配种下。但它已是手牌，可以用来付暴风雨的代价，也可能被随机传走。</li>' : ''}
      <li><b>没有目标不能竖放移栽：</b>扣牌时，如果所有对手都没有可选的植物，移栽牌只能横放。扣下后才失去所有目标的，直接弃掉，没有效果。</li>
      <li><b>资源调配：</b>可以换0–${maxSwap}张，但之后必须种下一张手牌。发动后手里没有牌的话，不能使用。</li></ul>`],

    ['milestones', '里程碑：抢名额', `<p>每种属性有固定名额：${slotText(rs)}。拿能力和拿分共用名额，用完为止。</p>
      ${table(['选择', '条件', '所得'], [['拿能力', `该属性至少${c.milestone_ability_threshold}个`, '获得这种属性的长期能力，立即生效，包括本轮的事件结算'], ['拿分', `该属性至少${c.milestone_points_threshold}个`, `立即得${c.milestone_points}分，永久保留`]])}
      <ul><li>每人对同一种属性只能占领一次，选定后不能更改。</li><li>名额占了就不再空出，即使之后属性减少。</li><li>达到条件但没有占领，不会替你保留名额。</li><li>能力在该属性少于${c.milestone_ability_threshold}个时暂停，恢复后自动生效。</li></ul>
      <h4>六种长期能力</h4>${table(['属性', '能力'], ATTRIBUTES.map((a) => [chip(a), `<b>${perkText(rs, a).zh}</b>：${perkText(rs, a).text}`]))}`],

    ['abilities', '公园与专属技能', `<p>每座公园有两个目标属性和一项专属技能。专属技能<b>整局只能用一次</b>，用过后把身份牌横过来。</p>
      ${table(['公园', '目标', '专属技能', '何时使用'], parks.map((p) => [`${p.name}<br><small>${p.role}</small>`, attrs(p.goals), p.ability, p.when]))}`],

    ['events', '城市事件', `${table(['事件', '效果'], events.map((e) => [`${e.zh}<br><small>${e.it}</small>`, effectText(e.effect)]))}
      <ul><li><b>“最多”类：</b>实际数量至少要有1个才能得分。并列时，并列的人都得全部分数。</li>
      <li><b>${events.find((e) => e.effect.type === 'storm')?.zh ?? ''}：</b>每人要付${costs}份代价，每份任选：弃1张手牌，或扣1分事件积分。所以付法有三种：弃2张；弃1张并扣1分；扣2分。手牌不够时，不足的部分只能扣分。事件积分可以扣成负数，计入总分。</li>
      <li><b>暴风雨怎么同时选：</b>每人把要弃的手牌面朝下放在面前，不弃就空着，所有人一起翻开，再各自扣分。只有${cave}的专属技能可以免除全部代价，也在这时一起公开；庇护和“${perkText(rs, 'ombra').zh}”都不行。</li>
      <li><b>${events.find((e) => e.effect.type === 'pass_left_random')?.zh ?? ''}：</b>先由每人左侧的玩家从你的手牌中随机抽一张，所有人都抽好后再一起收入手中。没有手牌的人不传，但仍会收到。</li>
      <li><b>市政施工：</b>只禁止普通的苗圃交换，不影响植物技能、专属技能和玩家之间的交易。</li></ul>`],

    ['score', '计分', `<p>${c.rounds}轮结束后，把以下各项相加：</p>
      <ul><li>每张已种植的植物：${c.points_per_plant}分</li><li>两项公园目标，各看对应属性的数量：${goalText(rs)}（取达到的最高一档，不累加；两项最多共${2 * goalPoints(rs, goalTop(rs))}分）</li><li>里程碑：每次拿分得${c.milestone_points}分</li><li>事件积分：游戏中随时记下</li>${c.hand_cards_per_point ? `<li>剩余手牌：每${c.hand_cards_per_point}张1分，零头不计</li>` : ''}</ul>
      <p><b>平分：</b>已种植的植物种类多者获胜；仍然相同，则共享胜利。</p>
      <h4>计分示例</h4><p>Parco Nord（目标：森林、栖息）种有悬铃木1张、欧洲栎2张、桦树1张、欧洲槭1张；占领森林里程碑并选择拿分；事件积分3分；没有剩余手牌。</p>
      <p>森林有3个，栖息有2个。总分：植物5＋森林目标2＋栖息目标1＋里程碑3＋事件3＝<b>14分</b>。</p>`],

    ['faq', '细则与常见问题', `<dl>
      <dt>苗圃和牌堆用完怎么办？</dt><dd>苗圃少于${c.nursery}张时立即补足。牌堆用完时，把弃牌堆洗匀作为新牌堆；仍然不够时，从起始玩家开始依次抽，抽不到的玩家跳过。</dd>
      <dt>手牌有上限吗？</dt><dd>没有。</dd>
      <dt>自己的回合过了，还能交易吗？</dt><dd>可以响应别人的喊价，但不能再喊价或与苗圃交换。</dd>
      <dt>喊价者可以多选几张吗？</dt><dd>不能，一次喊价最多成交一张。</dd>
      <dt>有“${perkText(rs, 'ornamento').zh}”的玩家可以喊价两次吗？</dt><dd>不能。仍只能喊价一次，另一次成交要靠响应别人。</dd>
      <dt>已经扣下的庇护，能抵消移栽吗？</dt><dd>不能。只有手里的庇护可以。</dd>
      <dt>打出庇护，会占用本轮的扣牌或里程碑机会吗？</dt><dd>都不会。</dd>
      <dt>误把庇护竖放了怎么办？</dt><dd>亮牌时直接弃掉，没有效果。</dd>
      <dt>移栽让别人的属性达到条件，会打断结算吗？</dt><dd>不会。都等到里程碑阶段再占。</dd>
      <dt>有“${perkText(rs, 'ombra').zh}”的玩家，自己能发动移栽吗？</dt><dd>能。只是别人不能动他的植物。遮荫少于${c.milestone_ability_threshold}个时能力暂停，这时可以被移栽。</dd>
      <dt>“${perkText(rs, 'pioniere').zh}”怎么用？</dt><dd>用完育苗、再生或移栽后，在“再种一棵”和“不种，抽一张牌”之间二选一，不能都要；没有手牌时也能抽。用资源调配时，可以不种手牌，改为抽一张。技能被抵消或失去目标时同样可以；打出庇护、主动放弃技能时不能。</dd>
      <dt>“${perkText(rs, 'habitat').zh}”会影响公园目标吗？</dt><dd>不会，也不能让实际为0的属性得分。它只在事件比较数量时有用。</dd>
      <dt>Parco Nord 的专属技能怎么用？</dt><dd>扣牌时弃一张手牌，然后多扣一张横放的牌。弃牌之后，剩下的手牌必须够扣满。</dd>
      <dt>Boscoincittà 的专属技能要等多久？</dt><dd>喊价或响应成交都算。在自己的回合内使用；如果回合已过、因响应而成交，就在成交后立即决定。</dd>
      <dt>Montanelli 的加分要提前宣布吗？</dt><dd>不用。确实得到事件积分时再决定。</dd></dl>`],

    ['plants', '附录：植物一览', table(['植物', '属性', '技能'], plants.map((p) => [`${p.zh}<br><small>${p.it} ×${p.copies}</small>`, attrs(p.attributes), skillText(rs, p.skill).zh]))],

    ['quick', '一页速查', `<ol class="quick"><li><b>事件＋抽牌：</b>翻事件，每人抽1张</li><li><b>交易：</b>按座位轮流，可喊价1次，可与苗圃换1次；别人喊价时可响应</li><li><b>扣牌：</b>横放种植，竖放技能</li><li><b>亮牌：</b>先全部种下，再按座位结算技能</li><li><b>里程碑：</b>每人至多占${c.milestones_per_round}个。${c.milestone_ability_threshold}个可拿能力，${c.milestone_points_threshold}个可拿${c.milestone_points}分</li><li><b>结算事件，</b>起始玩家左移</li></ol>
      <p><b>计分：</b>植物每张${c.points_per_plant}分；目标${goalText(rs)}；里程碑；事件；${c.hand_cards_per_point ? `手牌每${c.hand_cards_per_point}张1分。` : ''}</p>`],
  ];

  return `<article class="book"><header><p>Parchi in gioco!</p><h2>公园大作战</h2><p>规则书 · 作者 Zimu · 规则版本 ${CURRENT.id}</p></header>
    <nav class="toc" aria-label="目录">${sections.map(([id, t], i) => `<button type="button" data-act="toc|${id}">${i + 1}. ${t}</button>`).join('')}</nav>
    ${sections.map(([id, t, html], i) => `<section id="rule-${id}"><h3>${i + 1}. ${t}</h3>${html}</section>`).join('')}
    <footer><p>植物的属性是为游戏设定的简化标签，不代表植物的全部生态功能。“公共价值”是游戏指标，不是对真实公园的评价。本游戏与公园管理机构、米兰市政府及任何品牌无关。</p></footer></article>`;
}
