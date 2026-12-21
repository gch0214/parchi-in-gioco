# Parchi in gioco! 米兰公园大作战

3–6人卡牌桌游的网页版（1名真人对2–5名电脑）与平衡模拟工具。规则版本 v0.3。

- 完整说明：[docs/spec.md](docs/spec.md)
- 说明没写清、暂按最简单做法处理的规则：[docs/open-questions.md](docs/open-questions.md)
- 模拟结果和调整建议：[docs/balance-log.md](docs/balance-log.md)

## 使用

需要 Node 22.18 以上。

```bash
npm install
npm run dev        # 本地试玩
npm test           # 测试
npm run build      # 生成静态网站到 dist/，可直接部署到 Cloudflare Pages
npm run sim -- --players 4 --games 2000      # 批量模拟；--help 看全部选项
npm run sim -- --set milestone_points=1      # 临时改数值做对比，不动数据文件
```

## 改数值

| 文件 | 内容 |
|---|---|
| `data/config.json` | 轮数、手牌、目标分、里程碑分数等 |
| `data/plants.json` `parks.json` `events.json` | 卡牌内容 |
| `data/abilities.json` | 里程碑能力、公园专属技能、植物技能的参数和开关 |
| `src/ai/tuning.json` | 电脑玩家对六项能力的估值；规则改动后用 `--random-milestones` 重测 |

## 结构

`src/engine` 是纯逻辑：`newGame`、`legalActions`、`applyAction`（返回新状态和过程事件）、`viewFor`（某玩家应当看到的信息）、`gameResult`、`replay`。`src/ai`、`src/ui`、`sim` 都只通过它运行；电脑玩家只拿到 `viewFor` 的结果。

v0.1 和 v0.2 的规则与数据保留在 git 历史中（提交“v0.2 存档”）。
