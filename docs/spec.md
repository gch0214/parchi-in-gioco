# PARCHI IN GIOCO! 米兰公园大作战：开发说明

> 本文件供AI编程助手使用，内容自足，不需要其他资料。
> 建议库名：`parchi-in-gioco`。

## 0. 先读这里

**目标：**把一款3–6人的实体卡牌桌游做成可在浏览器里玩的网页版（1名真人对战电脑），并附带批量模拟工具，用来调整数值平衡。

**规则版本：**`v0.1`是原始设计，`v0.2`是评审后的修改版。**默认实现v0.2**，同时保留v0.1的数据，便于对比。

**规则状态：**两个版本都没有经过真人试玩，数值会经常改。因此所有数值和卡牌内容必须放在数据文件里，不能写死在代码中。

**工作方式：**遇到本文没有写清的规则，不要自行发明。先查第8节；仍无答案时，选最简单的实现，并把它记入`docs/open-questions.md`。

## 1. 游戏概述

每位玩家扮演一座性格不同的米兰公园，经营植物群落，应对共同的城市事件，争夺公共价值（Valore Pubblico）积分。五轮后积分最高者获胜。

设计上有三个不能丢的要点：

1. **身份代入：**每座公园的目标和技能不同，同一张植物对不同玩家价值不同。
2. **一卡两用：**每张植物卡可以种下（长期得分），也可以弃掉发动技能（即时效果）。
3. **米兰背景：**所有公园面对同一座城市的气候、建设和社会活动。

全套72张：植物54张（18种×3）、公园身份8张、事件10张。

## 2. 六种属性

| id | 中文 | 意大利语 |
|---|---|---|
| ombra | 遮荫 | Ombra |
| bosco | 森林 | Bosco |
| acqua | 水岸 | Acqua |
| ornamento | 观赏 | Ornamento |
| pioniere | 先锋 | Pioniere |
| habitat | 生态栖息 | Habitat |

每张植物恰好有两种不同属性。一座公园的某属性数量，等于已种植的牌中带有该属性的张数。v0.2中六种属性各出现在6种植物上。

## 3. 游戏流程（v0.2）

### 准备

1. 每人随机获得一张公园身份，正面朝上，不重复。
2. 洗匀54张植物，每人发3张手牌。手牌对其他玩家保密。
3. 翻开3张植物作为公共苗圃。
4. 从10张事件中随机抽5张作为本局事件牌堆。
5. 随机决定起始玩家。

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
- 手牌没有上限。

## 4. 五种植物技能

| id | 名称 | 效果 |
|---|---|---|
| protezione | 庇护 Protezione | 弃掉此卡，抵消一次针对自己的负面事件或强制移栽。可在自己回合外使用，不占用行动 |
| propagazione | 育苗 Propagazione | 从苗圃取一张植物并立即种植，苗圃随即补牌 |
| trapianto | 移栽 Trapianto | 指定自己和另一位玩家各一张已种植的植物，强制互换。双方都至少有一张时才能发动 |
| rigenerazione | 再生 Rigenerazione | 从弃牌堆选一张植物并立即种植。不能选刚弃掉的这张 |
| scambio | 资源调配 Scambio | 用最多两张手牌与苗圃等量交换，然后种植一张手牌 |

有人对你发动移栽，或负面事件即将结算时，要给持有庇护的玩家一个响应窗口。v0.2中的负面事件只有夏季暴风雨。

## 5. 事件结算规则

| effect.type | 含义 |
|---|---|
| most | 该属性最多的公园得分；并列者都得分，但至少要有1个 |
| most_attribute_types | 拥有不同属性种类最多的公园得分，并列者都得分 |
| most_species | 不同植物种类最多的公园得分，并列者都得分（仅v0.1） |
| threshold | 该属性达到min的公园都得分（仅v0.1） |
| penalty | 拥有该属性的公园扣分，可用庇护抵消（仅v0.1） |
| discard | 每人弃掉cards张手牌，做不到则承担otherwise的后果。v0.2中，手牌不足时改为失去一张自选的已种植植物；也没有已种植植物时无事发生 |
| extra_plant | 本轮每人行动时可多种植cards张手牌 |
| pass_left_random | 所有人同时随机抽一张自己的手牌，传给左侧玩家 |
| block_nursery_trade | 本轮不能进行第3.2步的苗圃交换，植物技能和玩家交易不受影响 |

`block_nursery_trade`在v0.2中是附加字段，与`most`同时生效。

## 6. 计分（v0.2）

最终积分由以下各项相加：

- 每张已种植的植物：1分。
- 每项公园目标：对应属性有2个得1分，3个及以上得3分（不累加）。每座公园有两项目标，最多6分。
- 事件积分：游戏过程中累计，可为负数。
- 剩余手牌：每2张得1分，向下取整。

平分时，已种植植物种类多者获胜；仍平分则共享胜利。

**v0.1的差异：**目标为2个得2分，没有更高档；剩余手牌不计分。

**测试用例：**Parco Nord种有悬铃木1张、欧洲栎2张、桦树1张、欧洲槭1张，事件积分3分，无剩余手牌。森林3个，生态栖息2个。v0.2为5＋3＋1＋3＝12分，v0.1为5＋2＋2＋3＝12分。

## 7. 卡牌数据

以下JSON是卡牌内容的唯一依据，请原样存为数据文件。

### plants.json

```json
[
  {"id": "platano", "zh": "悬铃木", "it": "Platano", "copies": 3, "skill": "protezione", "attributes": {"v0.1": ["ombra", "ornamento"], "v0.2": ["ombra", "ornamento"]}},
  {"id": "ginkgo", "zh": "银杏", "it": "Ginkgo", "copies": 3, "skill": "scambio", "attributes": {"v0.1": ["ornamento", "ombra"], "v0.2": ["pioniere", "ombra"]}},
  {"id": "farnia", "zh": "欧洲栎", "it": "Farnia", "copies": 3, "skill": "propagazione", "attributes": {"v0.1": ["bosco", "habitat"], "v0.2": ["bosco", "habitat"]}},
  {"id": "acero", "zh": "欧洲槭", "it": "Acero", "copies": 3, "skill": "protezione", "attributes": {"v0.1": ["bosco", "ombra"], "v0.2": ["bosco", "ombra"]}},
  {"id": "tiglio", "zh": "椴树", "it": "Tiglio", "copies": 3, "skill": "propagazione", "attributes": {"v0.1": ["ombra", "habitat"], "v0.2": ["ombra", "habitat"]}},
  {"id": "pioppo_bianco", "zh": "白杨", "it": "Pioppo bianco", "copies": 3, "skill": "trapianto", "attributes": {"v0.1": ["acqua", "pioniere"], "v0.2": ["acqua", "pioniere"]}},
  {"id": "salice", "zh": "垂柳", "it": "Salice", "copies": 3, "skill": "scambio", "attributes": {"v0.1": ["acqua", "ombra"], "v0.2": ["acqua", "ornamento"]}},
  {"id": "ippocastano", "zh": "七叶树", "it": "Ippocastano", "copies": 3, "skill": "protezione", "attributes": {"v0.1": ["ombra", "ornamento"], "v0.2": ["ombra", "ornamento"]}},
  {"id": "carpino", "zh": "鹅耳枥", "it": "Carpino", "copies": 3, "skill": "propagazione", "attributes": {"v0.1": ["bosco", "ombra"], "v0.2": ["bosco", "acqua"]}},
  {"id": "robinia", "zh": "刺槐", "it": "Robinia", "copies": 3, "skill": "trapianto", "attributes": {"v0.1": ["pioniere", "habitat"], "v0.2": ["pioniere", "habitat"]}},
  {"id": "ontano", "zh": "赤杨", "it": "Ontano", "copies": 3, "skill": "rigenerazione", "attributes": {"v0.1": ["acqua", "pioniere"], "v0.2": ["acqua", "pioniere"]}},
  {"id": "betulla", "zh": "桦树", "it": "Betulla", "copies": 3, "skill": "trapianto", "attributes": {"v0.1": ["pioniere", "ornamento"], "v0.2": ["pioniere", "ornamento"]}},
  {"id": "ciliegio", "zh": "樱花", "it": "Ciliegio da fiore", "copies": 3, "skill": "scambio", "attributes": {"v0.1": ["ornamento", "habitat"], "v0.2": ["ornamento", "habitat"]}},
  {"id": "taxodio", "zh": "落羽杉", "it": "Taxodio", "copies": 3, "skill": "rigenerazione", "attributes": {"v0.1": ["acqua", "ornamento"], "v0.2": ["acqua", "habitat"]}},
  {"id": "olmo", "zh": "榆树", "it": "Olmo", "copies": 3, "skill": "protezione", "attributes": {"v0.1": ["bosco", "habitat"], "v0.2": ["bosco", "habitat"]}},
  {"id": "frassino", "zh": "白蜡树", "it": "Frassino", "copies": 3, "skill": "rigenerazione", "attributes": {"v0.1": ["bosco", "acqua"], "v0.2": ["bosco", "acqua"]}},
  {"id": "pino_nero", "zh": "欧洲黑松", "it": "Pino nero", "copies": 3, "skill": "rigenerazione", "attributes": {"v0.1": ["bosco", "pioniere"], "v0.2": ["bosco", "pioniere"]}},
  {"id": "cedro", "zh": "雪松", "it": "Cedro", "copies": 3, "skill": "scambio", "attributes": {"v0.1": ["ornamento", "ombra"], "v0.2": ["ornamento", "ombra"]}}
]
```

### parks.json

`ability`为v0.2的明确表述。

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
  {"id": "ondata_di_calore", "zh": "高温预警", "it": "Ondata di calore", "effect": {"v0.1": {"type": "threshold", "attribute": "ombra", "min": 2, "points": 2}, "v0.2": {"type": "most", "attribute": "ombra", "points": 2}}},
  {"id": "temporale", "zh": "夏季暴风雨", "it": "Temporale estivo", "effect": {"v0.1": {"type": "discard", "cards": 1, "otherwise_points": -1}, "v0.2": {"type": "discard", "cards": 2, "otherwise": "lose_one_planted"}}},
  {"id": "siccita", "zh": "持续干旱", "it": "Siccità", "effect": {"v0.1": {"type": "penalty", "attribute": "acqua", "points": -1}, "v0.2": {"type": "most", "attribute": "acqua", "points": 2}}},
  {"id": "migrazione", "zh": "候鸟迁徙", "it": "Migrazione", "effect": {"v0.1": {"type": "most", "attribute": "habitat", "points": 2}, "v0.2": {"type": "most", "attribute": "habitat", "points": 2}}},
  {"id": "lavori_pubblici", "zh": "市政施工", "it": "Lavori pubblici", "effect": {"v0.1": {"type": "block_nursery_trade"}, "v0.2": {"type": "most", "attribute": "pioniere", "points": 2, "block_nursery_trade": true}}},
  {"id": "fashion_week", "zh": "米兰时装周", "it": "Fashion Week", "effect": {"v0.1": {"type": "most", "attribute": "ornamento", "points": 2}, "v0.2": {"type": "most", "attribute": "ornamento", "points": 2}}},
  {"id": "forestazione", "zh": "城市造林日", "it": "Forestazione urbana", "effect": {"v0.1": {"type": "extra_plant", "cards": 1}, "v0.2": {"type": "extra_plant", "cards": 1}}},
  {"id": "topi", "zh": "鼠鼠大迁徙", "it": "Topi a Milano", "effect": {"v0.1": {"type": "pass_left_random", "cards": 1}, "v0.2": {"type": "pass_left_random", "cards": 1}}},
  {"id": "foliage", "zh": "观赏秋色", "it": "Foliage", "effect": {"v0.1": {"type": "threshold", "attribute": "ornamento", "min": 2, "points": 2}, "v0.2": {"type": "most", "attribute": "bosco", "points": 2}}},
  {"id": "verso_il_parco", "zh": "去公园来了！", "it": "Verso il Parco", "effect": {"v0.1": {"type": "most_species", "points": 2}, "v0.2": {"type": "most_attribute_types", "points": 2}}}
]
```

## 8. 尚未定案的设计

以下各项先按“默认做法”实现，并做成可配置项。

| 问题 | 默认做法 | 说明 |
|---|---|---|
| 干旱是惩罚还是机会 | 水岸最多者得2分 | v0.1是有水岸扣1分。若恢复扣分，应另加一张水岸加分事件 |
| 育苗、再生、资源调配几乎没有代价 | 剩余手牌每2张得1分 | 这些技能仍会种下一张牌，只多耗一张手牌，因此让手牌有终局价值。未经模拟 |
| 暴风雨的强度 | 弃2张，否则失去一张植物 | v0.1只弃1张，与使用庇护的代价相同，庇护没有意义。未经模拟 |
| 专属技能是否平衡 | 按第7节 | 未经模拟。Montanelli的加2分可能偏强 |
| Sempione在6人局略强 | 暂不处理 | 有3种植物同时满足它的两个目标，其他公园为1–2种 |
| 每局时长 | 标注30–45分钟 | 原稿写20–30分钟，6人局共30个回合，偏乐观 |

## 9. 开发要求

### 架构

- **规则引擎与界面完全分离。**引擎是纯逻辑：输入状态和动作，输出新状态。界面、电脑玩家和模拟器共用同一个引擎。
- 引擎提供“列出当前合法动作”的接口，界面和电脑玩家都只能从中选择。
- 所有随机都来自可设种子的随机数发生器。同一种子加同一动作序列，结果必须完全一致。
- 每局保留动作日志，用于回放和排查问题。
- 电脑玩家只能读取它应当知道的信息，不能偷看他人手牌、牌堆顺序或未公布的事件。

### 技术建议

TypeScript加Vite，构建为纯静态网站，不需要后端，可部署到Cloudflare。测试用Vitest。如有充分理由可以更换，但请先说明。

### 建议目录

```text
data/            plants.json  parks.json  events.json  rules.json
src/engine/      状态、动作、规则、计分、随机数
src/ai/          电脑玩家
src/ui/          网页界面
sim/             批量模拟命令行工具
tests/
docs/            open-questions.md  balance-log.md
```

### 开发顺序

1. **引擎和测试：**完整实现第3–6节，v0.1和v0.2均可运行。
2. **批量模拟：**命令行指定版本、人数、局数和种子，输出各公园胜率、平均分、共享胜利比例、目标完成率，以及各技能的使用次数。
3. **网页版：**1名真人对2–5名电脑玩家，能完整玩完一局。
4. **电脑玩家改进：**先用贪心策略，再加入主动交易和技能使用。

每完成一步先停下来汇报，再进入下一步。

### 界面要求

- 界面语言为中文，公园、植物和事件同时显示意大利语名称。
- 布局：中央为苗圃和本轮事件，四周为各玩家的公园，下方为自己的手牌。
- 六种属性各有固定的颜色和图标，不能只靠颜色区分。
- 随时显示自己的目标进度和各公园当前积分。
- 桌面端优先，手机上也要能正常操作。
- 第一版用简单色块和图标即可，不要花时间做精美卡面。

### 必测项

- 牌的总数始终守恒：牌堆、弃牌堆、苗圃、手牌和已种植的植物相加为54张。
- 牌堆用尽后能正确重洗，两堆皆空时不报错。
- `most`类事件并列时都得分，全员为0时无人得分。
- 庇护能抵消移栽和暴风雨，并能在他人回合使用。
- 专属技能整局只能使用一次。
- 第6节的计分用例通过。

## 10. 平衡基准

下表来自一个Python简化模拟，每格2万局。它只包含抽牌、苗圃交换、种植、事件和计分，**不含**植物技能、专属技能、玩家交易和剩余手牌计分，暴风雨按弃1张处理。电脑玩家用贪心策略，每步选择对目标和本轮事件最有利的牌。

| 公园胜率 | v0.1，4人 | v0.2，4人 | v0.1，6人 | v0.2，6人 |
|---|---|---|---|---|
| 理论平均 | 25.0% | 25.0% | 16.7% | 16.7% |
| Sempione | 45.5% | 29.3% | 33.2% | 22.2% |
| Indro Montanelli | 43.2% | 22.8% | 31.9% | 14.1% |
| Parco Nord | 23.2% | 26.4% | 16.3% | 18.1% |
| Boscoincittà | 10.3% | 23.0% | 5.6% | 14.3% |
| Parco delle Cave | 16.6% | 24.2% | 9.4% | 15.5% |
| Monte Stella | 23.9% | 23.2% | 14.8% | 15.1% |
| Parco Portello | 29.5% | 23.3% | 18.1% | 14.1% |
| Parco Forlanini | 7.8% | 27.8% | 4.0% | 19.8% |
| 共享胜利的对局 | 30.5% | 22.2% | 40.4% | 29.6% |

这些数字用来核对大方向，不必逐项吻合。完整规则实现后请重新模拟，并把结果记入`docs/balance-log.md`。

**平衡目标：**各人数下，每座公园的胜率都在理论平均值的0.8–1.2倍之间；共享胜利低于20%；五种技能都有实际使用，没有一种长期接近零。

未达标时，先提出调整建议和模拟数据，由设计者决定，不要自行修改卡牌数据。

## 11. 内容说明

- 植物属性是为游戏设定的简化标签，不代表植物的全部生态功能。
- “公共价值”是游戏指标，不是对真实公园的评价。界面的“关于”页应写明这两点。
- 不要使用公园管理机构、米兰市政府或任何品牌的标志。
