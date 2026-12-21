# Parchi in gioco! 米兰公园大作战

3–6人卡牌桌游的网页版与平衡模拟工具。完整说明见 [docs/spec.md](docs/spec.md)，规则空白处的临时处理见 [docs/open-questions.md](docs/open-questions.md)。

## 进度

- [x] 1. 规则引擎和测试（v0.1、v0.2）
- [x] 2. 批量模拟
- [x] 3. 网页版
- [x] 4. 电脑玩家改进

## 使用

需要 Node 22.18 以上。

```bash
npm install
npm test
npm run typecheck
```

## 引擎接口（`src/engine/index.ts`）

| 函数 | 用途 |
|---|---|
| `createRuleset(version, overrides?)` | 读取 `data/`，可临时覆盖数值做对比 |
| `newGame({ playerCount, seed, ruleset?, parks? })` | 开局 |
| `currentActor(state)` / `legalActions(state)` | 轮到谁、能做什么 |
| `applyAction(state, action)` | 返回新状态和过程事件，不修改旧状态 |
| `viewFor(state, player)` / `redactEvent(event, player)` | 某玩家应当看到的信息；界面和电脑玩家只用它们 |
| `gameResult(state)` | 计分与胜者 |
| `replay(options, log)` | 按动作日志重放 |

卡牌内容在 `data/plants.json`、`parks.json`、`events.json`；其余数值（计分、手牌数、技能参数等）在 `data/rules.json`，按版本分开。
