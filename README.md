# Parchi in gioco! 公园大作战

作者：Zimu

3–6人卡牌桌游的网页版（1名真人对2–5名电脑）与平衡模拟工具。规则版本 v0.8，各版更新内容见 `src/ui/versions.ts`（首页“更新记录”显示同一份）。

- 规则书（线上线下都用这一份）：网页首页点“打开规则书”，或直接打开网址末尾加 `#rules` 的页面；打印用 [public/rulebook.pdf](public/rulebook.pdf)
- 开发说明：[docs/spec.md](docs/spec.md)，v0.4 的补充：[docs/spec-v0.4.md](docs/spec-v0.4.md)，v0.5 规则更新：[docs/spec-v0.5.md](docs/spec-v0.5.md)，v0.6：[docs/spec-v0.6.md](docs/spec-v0.6.md)，v0.8：[docs/spec-v0.8.md](docs/spec-v0.8.md)（冲突时以后面的为准）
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
npm run sim -- --set milestone_points=3      # 临时改数值做对比，不动数据文件
npm run sim -- --players 4 --ability-test    # 逐座公园对比有无专属技能
npm run sim -- --measure-abilities           # 测量六项能力各值多少分
```

## 改数值

| 文件 | 内容 |
|---|---|
| `data/config.json` | 轮数、手牌、目标分、里程碑名额和分数等 |
| `data/plants.json` `parks.json` `events.json` | 卡牌内容 |
| `data/abilities.json` | 里程碑能力、公园专属技能、植物技能的参数和开关 |
| `src/ai/tuning.json` | 电脑玩家对六项能力的估值；规则改动后用 `--measure-abilities` 重测 |

规则书里的数值和卡表取自这些文件。改了数据后，先运行 `npm run build` 和 `npx vite preview --port 4179`，再运行 `node scripts/rulebook-pdf.cjs`（需要 Playwright），就会更新 `public/rulebook.pdf`；也可以在网页的规则书里点“打印”，另存为 PDF。新手教程是固定剧本，改动卡牌后要运行测试，确认它仍能走通。

## 结构

- `src/engine`：纯逻辑。`newGame`、`legalActions`、`applyAction`（返回新状态和过程事件）、`viewFor`（某玩家应当看到的信息）、`gameResult`、`replay`
- `src/ai`：电脑玩家，只拿到 `viewFor` 的结果。难度分“普通”和“轻松”
- `src/ui`：网页、新手教程（`tutorial.ts`）和规则书（`rulebook.ts`）
- `sim`：批量模拟

旧版规则和数据保留在 git 历史中。
