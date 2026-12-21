# PARCHI IN GIOCO! 米兰公园大作战：开发说明（v0.3）

> 本文件供AI编程助手使用，内容自足，不需要其他资料。
> 本版取代此前的开发说明。建议库名：`parchi-in-gioco`。

## 0. 先读这里

**目标：**把一款3–6人的实体卡牌桌游做成可在浏览器里玩的网页版（1名真人对战电脑），先让设计者亲手试玩，再用批量模拟调整数值。

**v0.3的核心新增：里程碑（第5节）。**玩家凑够2个同种属性时，要在“马上拿分”和“激活长期能力”之间二选一。这是本版最需要验证的机制，请优先保证它完整、清楚、好用。

**规则状态：**尚未经过真人试玩，数值会经常改。所有数值和卡牌内容必须放在数据文件里，不能写死在代码中。

**工作方式：**遇到本文没有写清的规则，不要自行发明复杂机制。先查第10节；仍无答案时，选最简单的实现，并记入`docs/open-questions.md`。

## 1. 游戏概述

每位玩家扮演一座性格不同的米兰公园，经营植物群落，应对共同的城市事件，争夺公共价值（Valore Pubblico）积分。五轮后积分最高者获胜。

设计上有四个不能丢的要点：

1. **身份代入：**每座公园的目标和技能不同，同一张植物对不同玩家价值不同。
2. **一卡两用：**每张植物卡可以种下，也可以弃掉发动技能。
3. **积累感：**公园会越来越强。先发展能力还是先拿分，是贯穿全局的选择。
4. **米兰背景：**所有公园面对同一座城市的气候、建设和社会活动。

全套72张：植物54张（18种×3）、公园身份8张、事件10张。里程碑不使用卡牌，实体版每人一张提示卡加标记物即可。

## 2. 六种属性

| id | 中文 | 意大利语 |
|---|---|---|
| ombra | 遮荫 | Ombra |
| bosco | 森林 | Bosco |
| acqua | 水岸 | Acqua |
| ornamento | 观赏 | Ornamento |
| pioniere | 先锋 | Pioniere |
| habitat | 生态栖息 | Habitat |

每张植物恰好有两种不同属性。一座公园的某属性数量，等于已种植的牌中带有该属性的张数。六种属性各出现在6种植物上。

## 3. 游戏流程

### 准备

1. 每人随机获得一张公园身份，正面朝上，不重复。
2. 洗匀54张植物，每人发3张手牌。手牌对其他玩家保密。
3. 每人从手牌中选1张种下，所有人选好后同时亮出。此时每人剩2张手牌。
4. 翻开3张植物作为公共苗圃。
5. 从10张事件中随机抽5张作为本局事件牌堆。
6. 随机决定起始玩家。

### 每轮

1. **公布事件：**翻开一张事件，所有人可见。
2. **玩家交易：**每人本轮最多完成一次交易，一张手牌换一张手牌，双方同意才成立。实体版限时一分钟。
3. **轮流行动：**从起始玩家开始，每人依次执行：
   1. 从牌堆抽一张植物。
   2. 可选：用一张手牌与苗圃中的一张植物交换。
   3. 二选一：种植一张手牌，或弃掉一张手牌发动其技能。
   4. 符合条件时，可发动公园专属技能（整局一次）。它不占用上一步的行动。
4. **结算事件：**所有人行动结束后统一结算。
5. **轮换：**起始玩家改为左侧下一位。

五轮后计分。

### 通用规则

- 苗圃少于3张时立即从牌堆补足。
- 牌堆用尽时，将弃牌堆洗匀作为新牌堆。两者都空时，跳过该次抽牌或补牌。
- 发动技能的植物进入弃牌堆；被抵消的移栽牌同样进入弃牌堆。
- “左侧玩家”指座位顺序中的下一位。
- 手牌没有上限。没有手牌时，跳过需要手牌的步骤。

## 4. 五种植物技能

| id | 名称 | 效果 |
|---|---|---|
| protezione | 庇护 Protezione | 弃掉此卡，抵消一次针对自己的负面事件或强制移栽。可在自己回合外使用，不占用行动 |
| propagazione | 育苗 Propagazione | 从苗圃取一张植物并立即种植，苗圃随即补牌 |
| trapianto | 移栽 Trapianto | 指定自己和另一位玩家各一张已种植的植物，强制互换。双方都至少有一张时才能发动 |
| rigenerazione | 再生 Rigenerazione | 从弃牌堆选一张植物并立即种植。不能选刚弃掉的这张 |
| scambio | 资源调配 Scambio | 用最多两张手牌与苗圃等量交换，然后种植一张手牌 |

有人对你发动移栽，或负面事件即将结算时，要给持有庇护的玩家一个响应窗口。负面事件只有夏季暴风雨。

## 5. 里程碑：拿分还是拿能力

### 规则

当你的公园中某种属性**首次达到2个**时，立即二选一，选定后不能更改：

- **拿分：**立即获得2分。
- **拿能力：**激活该属性对应的长期能力。

| 属性 | 能力名称 | 效果 |
|---|---|---|
| bosco 森林 | 林下更新 | 自己回合抽牌时多抽一张，然后弃掉一张手牌 |
| acqua 水岸 | 水系连通 | 自己回合与苗圃交换时，最多可换两张 |
| ombra 遮荫 | 浓荫庇护 | 别人不能移栽你的植物；你不受夏季暴风雨影响 |
| ornamento 观赏 | 城市名片 | 玩家交易阶段，本轮可完成两次交易 |
| pioniere 先锋 | 快速恢复 | 每次发动植物技能并结算后，抽一张牌 |
| habitat 生态栖息 | 生物走廊 | 结算`most`或`most_attribute_types`事件时，自己的数量加1 |

### 细则

- 每种属性整局只有一次里程碑机会，每人最多可触发六次。
- 一张植物可能同时让两种属性达到2个，此时分别选择，顺序由该玩家决定。
- 任何方式造成的变化都算，包括种植、育苗、再生和移栽。被别人移栽而意外达标的玩家，也要立即选择。
- 选了拿分：分数永久保留，之后属性减少也不收回。
- 选了能力：该属性少于2个时能力暂停，恢复到2个时自动恢复，不需要重新选择。
- 能力激活后立即可用。但本回合的抽牌步骤已过，森林能力从下次抽牌开始生效。
- 观赏能力只提高自己的交易次数上限，交易对象仍受自己的上限限制。
- 先锋能力对庇护同样有效；技能被对方抵消时也能抽牌。
- 生态栖息能力只加在比较数量上，不改变实际属性数，也不影响公园目标。实际数量为0时不能因此得分。

### 设计意图

前期拿能力更划算，后期拿分更划算，第三轮左右最难选。能力只提供便利，不直接给分，以免领先者越滚越大。

## 6. 事件结算规则

| effect.type | 含义 |
|---|---|
| most | 该属性最多的公园得分；并列者都得分，但实际至少要有1个 |
| most_attribute_types | 拥有不同属性种类最多的公园得分，并列者都得分 |
| storm | 每人自选一项：弃掉discard张手牌，或将or_lose_planted张已种植的植物放入弃牌堆。只能选自己做得到的一项；两项都做不到则无事发生。可用庇护或遮荫能力免除 |
| extra_plant | 本轮每人行动时可多种植cards张手牌 |
| pass_left_random | 所有人同时随机抽一张自己的手牌，传给左侧玩家。没有手牌的人不传，但仍可收到 |

`block_nursery_trade`是附加字段，表示本轮不能进行第3.2步的苗圃交换。植物技能、公园专属技能和玩家交易不受影响。

## 7. 计分

最终积分由以下各项相加：

- 每张已种植的植物：1分。
- 每项公园目标：对应属性有2个得1分，3个及以上得3分（不累加）。每座公园有两项目标，最多6分。
- 里程碑积分：每次选择拿分得2分。
- 事件积分：游戏过程中累计。
- 剩余手牌：每2张得1分，向下取整。

平分时，已种植植物种类多者获胜；仍平分则共享胜利。

**测试用例：**Parco Nord种有悬铃木1张、欧洲栎2张、桦树1张、欧洲槭1张，事件积分3分，无剩余手牌。此时森林3个，遮荫、观赏、生态栖息各2个，先锋1个，共触发四次里程碑。假设森林选择拿分，其余三项选择能力，则总分为：植物5＋森林目标3＋生态栖息目标1＋里程碑2＋事件3＝**14分**。

## 8. 卡牌数据

以下JSON是卡牌内容和数值的唯一依据，请原样存为数据文件。

### config.json

```json
{
  "players": [
    3,
    6
  ],
  "rounds": 5,
  "starting_hand": 3,
  "starting_planted": 1,
  "nursery": 3,
  "trades_per_round": 1,
  "points_per_plant": 1,
  "goal_points": {
    "2": 1,
    "3": 3
  },
  "milestone_enabled": true,
  "milestone_threshold": 2,
  "milestone_points": 2,
  "hand_cards_per_point": 2
}
```

### plants.json

```json
[
  {"id": "platano", "zh": "悬铃木", "it": "Platano", "copies": 3, "skill": "protezione", "attributes": ["ombra", "ornamento"]},
  {"id": "ginkgo", "zh": "银杏", "it": "Ginkgo", "copies": 3, "skill": "scambio", "attributes": ["pioniere", "ombra"]},
  {"id": "farnia", "zh": "欧洲栎", "it": "Farnia", "copies": 3, "skill": "propagazione", "attributes": ["bosco", "habitat"]},
  {"id": "acero", "zh": "欧洲槭", "it": "Acero", "copies": 3, "skill": "protezione", "attributes": ["bosco", "ombra"]},
  {"id": "tiglio", "zh": "椴树", "it": "Tiglio", "copies": 3, "skill": "propagazione", "attributes": ["ombra", "habitat"]},
  {"id": "pioppo_bianco", "zh": "白杨", "it": "Pioppo bianco", "copies": 3, "skill": "trapianto", "attributes": ["acqua", "pioniere"]},
  {"id": "salice", "zh": "垂柳", "it": "Salice", "copies": 3, "skill": "scambio", "attributes": ["acqua", "ornamento"]},
  {"id": "ippocastano", "zh": "七叶树", "it": "Ippocastano", "copies": 3, "skill": "protezione", "attributes": ["ombra", "ornamento"]},
  {"id": "carpino", "zh": "鹅耳枥", "it": "Carpino", "copies": 3, "skill": "propagazione", "attributes": ["bosco", "acqua"]},
  {"id": "robinia", "zh": "刺槐", "it": "Robinia", "copies": 3, "skill": "trapianto", "attributes": ["pioniere", "habitat"]},
  {"id": "ontano", "zh": "赤杨", "it": "Ontano", "copies": 3, "skill": "rigenerazione", "attributes": ["acqua", "pioniere"]},
  {"id": "betulla", "zh": "桦树", "it": "Betulla", "copies": 3, "skill": "trapianto", "attributes": ["pioniere", "ornamento"]},
  {"id": "ciliegio", "zh": "樱花", "it": "Ciliegio da fiore", "copies": 3, "skill": "scambio", "attributes": ["ornamento", "habitat"]},
  {"id": "taxodio", "zh": "落羽杉", "it": "Taxodio", "copies": 3, "skill": "rigenerazione", "attributes": ["acqua", "habitat"]},
  {"id": "olmo", "zh": "榆树", "it": "Olmo", "copies": 3, "skill": "protezione", "attributes": ["bosco", "habitat"]},
  {"id": "frassino", "zh": "白蜡树", "it": "Frassino", "copies": 3, "skill": "rigenerazione", "attributes": ["bosco", "acqua"]},
  {"id": "pino_nero", "zh": "欧洲黑松", "it": "Pino nero", "copies": 3, "skill": "rigenerazione", "attributes": ["bosco", "pioniere"]},
  {"id": "cedro", "zh": "雪松", "it": "Cedro", "copies": 3, "skill": "scambio", "attributes": ["ornamento", "ombra"]}
]
```

### parks.json

```json
[
  {"id": "sempione", "name": "Parco Sempione", "role": "历史名园", "goals": ["ombra", "ornamento"], "ability": "从苗圃拿一张植物到手牌，苗圃随即补牌"},
  {"id": "montanelli", "name": "Giardini Indro Montanelli", "role": "城市花园", "goals": ["ornamento", "habitat"], "ability": "本轮获得事件积分时，额外加2分"},
  {"id": "nord", "name": "Parco Nord", "role": "城市森林", "goals": ["bosco", "habitat"], "ability": "本回合额外种植一张手牌"},
  {"id": "boscoincitta", "name": "Boscoincittà", "role": "社区造林", "goals": ["bosco", "pioniere"], "ability": "完成一次玩家交易后，从苗圃拿一张植物到手牌，苗圃随即补牌"},
  {"id": "cave", "name": "Parco delle Cave", "role": "生态再生", "goals": ["acqua", "habitat"], "ability": "抵消一次针对自己的负面事件或强制移栽"},
  {"id": "stella", "name": "Monte Stella", "role": "战后重建", "goals": ["pioniere", "ombra"], "ability": "从弃牌堆拿一张植物到手牌"},
  {"id": "portello", "name": "Parco Portello", "role": "后工业景观", "goals": ["pioniere", "ornamento"], "ability": "查看接下来两张事件牌并决定顺序（剩余不足两张时不能发动）"},
  {"id": "forlanini", "name": "Parco Forlanini", "role": "乡野景观", "goals": ["acqua", "bosco"], "ability": "用最多三张手牌与苗圃等量交换"}
]
```

### events.json

```json
[
  {"id": "ondata_di_calore", "zh": "高温预警", "it": "Ondata di calore", "effect": {"type": "most", "attribute": "ombra", "points": 2}},
  {"id": "temporale", "zh": "夏季暴风雨", "it": "Temporale estivo", "effect": {"type": "storm", "discard": 2, "or_lose_planted": 1}},
  {"id": "siccita", "zh": "持续干旱", "it": "Siccità", "effect": {"type": "most", "attribute": "acqua", "points": 2}},
  {"id": "migrazione", "zh": "候鸟迁徙", "it": "Migrazione", "effect": {"type": "most", "attribute": "habitat", "points": 2}},
  {"id": "lavori_pubblici", "zh": "市政施工", "it": "Lavori pubblici", "effect": {"type": "most", "attribute": "pioniere", "points": 2, "block_nursery_trade": true}},
  {"id": "fashion_week", "zh": "米兰时装周", "it": "Fashion Week", "effect": {"type": "most", "attribute": "ornamento", "points": 2}},
  {"id": "forestazione", "zh": "城市造林日", "it": "Forestazione urbana", "effect": {"type": "extra_plant", "cards": 1}},
  {"id": "topi", "zh": "鼠鼠大迁徙", "it": "Topi a Milano", "effect": {"type": "pass_left_random", "cards": 1}},
  {"id": "foliage", "zh": "观赏秋色", "it": "Foliage", "effect": {"type": "most", "attribute": "bosco", "points": 2}},
  {"id": "verso_il_parco", "zh": "去公园来了！", "it": "Verso il Parco", "effect": {"type": "most_attribute_types", "points": 2}}
]
```

## 9. 开发要求

### 架构

- **规则引擎与界面完全分离。**引擎是纯逻辑：输入状态和动作，输出新状态。界面、电脑玩家和模拟器共用同一个引擎。
- 引擎提供“列出当前合法动作”的接口，界面和电脑玩家都只能从中选择。
- 引擎要支持“等待某位玩家作决定”的中间状态。里程碑选择、庇护响应和暴风雨选择，都可能发生在别人的回合。
- 所有随机都来自可设种子的随机数发生器。同一种子加同一动作序列，结果必须完全一致。
- 每局保留动作日志，用于回放和排查问题。
- 电脑玩家只能读取它应当知道的信息，不能偷看他人手牌、牌堆顺序或未公布的事件。

### 技术建议

TypeScript加Vite，构建为纯静态网站，不需要后端。测试用Vitest。如有充分理由可以更换，但请先说明。

### 建议目录

```text
data/            config.json  plants.json  parks.json  events.json
src/engine/      状态、动作、规则、计分、随机数
src/ai/          电脑玩家
src/ui/          网页界面
sim/             批量模拟命令行工具
tests/
docs/            open-questions.md  balance-log.md
```

### 开发顺序

1. **引擎和测试：**完整实现第3–7节，用随机合法动作跑完1000局且不报错。
2. **可试玩的网页版：**1名真人对2–5名电脑玩家，能完整玩完一局。电脑先用贪心策略。
3. **批量模拟：**命令行指定人数、局数、种子和配置项，输出第11节列出的指标。
4. **电脑玩家改进：**更合理地使用交易、技能和里程碑。

每完成一步先停下来汇报，再进入下一步。**第2步完成后，等设计者试玩并反馈。**

### 电脑玩家的基本要求

- 选里程碑时要考虑剩余轮数，不能固定只选一种。
- 会使用全部五种植物技能和自己的公园专属技能。
- 会接受对自己有利的交易，也会主动提出交易。

### 界面要求

- 界面语言为中文，公园、植物和事件同时显示意大利语名称。
- 布局：中央为苗圃和本轮事件，四周为各玩家的公园，下方为自己的手牌。
- 六种属性各有固定的颜色和图标，不能只靠颜色区分。
- **每座公园旁常驻显示六种属性的数量，以及各自状态：未达标、已拿分、能力生效中、能力暂停。**
- 里程碑选择用弹窗，并列显示两个选项，写明能力效果和剩余轮数。
- 能力生效时给出简短提示，例如“林下更新：多抽一张”，让玩家感到公园在变强。
- 随时显示自己的目标进度和各公园当前积分，终局显示分项得分。
- 提供一页简明规则说明。
- 桌面端优先，手机上也要能正常操作。
- 第一版用简单色块和图标即可，不要花时间做精美卡面。

### 必测项

- 牌的总数始终守恒：牌堆、弃牌堆、苗圃、手牌和已种植的植物相加为54张。
- 牌堆用尽后能正确重洗，两堆皆空时不报错。
- 一张植物同时触发两个里程碑时，两次选择都会出现。
- 每种属性的里程碑只触发一次；能力会随属性数量正确暂停和恢复。
- 移栽使对方达标时，对方能在他人回合作出选择。
- `most`类事件并列时都得分，实际数量为0时不得分。
- 庇护能抵消移栽和暴风雨，并能在他人回合使用。
- 专属技能整局只能使用一次。
- 第7节的计分用例通过。

## 10. 尚未定案的设计

以下各项先按“默认做法”实现，数值做成可配置项。**里程碑、开局种植、暴风雨、手牌计分和专属技能均未经过模拟。**

| 问题 | 默认做法 | 说明 |
|---|---|---|
| 里程碑给多少分 | 2分 | 过高没人选能力，过低没人选分 |
| 六项能力是否平衡 | 按第5节 | 如某项明显过强或无人选择，提出调整建议 |
| 起始手牌数 | 3张，种下1张 | 如选择太少，3–5人局可试4张；6人局牌量不足，不建议增加 |
| 暴风雨的强度 | 弃2张手牌或失去一张植物 | 手牌通常只有2张左右，可能偏重 |
| 持续干旱 | 水岸最多者得2分 | 原设计是有水岸扣1分。若恢复扣分，应另加一张水岸加分事件 |
| 专属技能是否平衡 | 按第8节 | Montanelli的加2分可能偏强 |
| 每局时长 | 标注30–45分钟 | 6人局共30个回合，里程碑还会增加思考时间 |

**本版不做：**秘密目标、新的卡牌类型、联网对战。

## 11. 平衡目标与基准

### 模拟要输出的指标

各公园胜率和平均分、共享胜利比例、各植物技能使用次数、交易次数，以及**每一轮中里程碑选择拿分和拿能力的比例、每项能力的选择率、选择后的胜率**。

### 目标

- 各人数下，每座公园的胜率都在理论平均值的0.8–1.2倍之间。
- 共享胜利低于20%。
- 五种技能都有实际使用，没有一种长期接近零。
- 前两轮多数里程碑选择能力，最后两轮多数选择拿分。
- 每项能力都有人选，没有哪项的胜率明显高于其他。

未达标时，先提出调整建议和模拟数据，由设计者决定，不要自行修改卡牌数据。结果记入`docs/balance-log.md`。

### 基础规则的参考数据

下表来自一个Python简化模拟，每格2万局。它使用本文的植物和计分目标，但**不含**里程碑、开局种植、植物技能、专属技能、玩家交易和剩余手牌计分，暴风雨按弃1张处理。它只说明基础卡牌大致平衡，不代表v0.3的结果。

| 公园胜率 | 4人 | 6人 |
|---|---|---|
| 理论平均 | 25.0% | 16.7% |
| Sempione | 29.3% | 22.2% |
| Indro Montanelli | 22.8% | 14.1% |
| Parco Nord | 26.4% | 18.1% |
| Boscoincittà | 23.0% | 14.3% |
| Parco delle Cave | 24.2% | 15.5% |
| Monte Stella | 23.2% | 15.1% |
| Parco Portello | 23.3% | 14.1% |
| Parco Forlanini | 27.8% | 19.8% |
| 共享胜利的对局 | 22.2% | 29.6% |

## 12. 内容说明

- 植物属性是为游戏设定的简化标签，不代表植物的全部生态功能。
- “公共价值”是游戏指标，不是对真实公园的评价。界面的“关于”页应写明这两点。
- 不要使用公园管理机构、米兰市政府或任何品牌的标志。
