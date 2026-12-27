# 星图调度台插件（Antigravity + Codex）

把本机 **星图调度台（Agent Scheduler）** 接入 **Antigravity** 和 **Codex** 的独立插件仓库。

核心定位：**让主 AI 当主管，只做思考方向、架构决策、拆活与验收；具体编码与执行交给本机 ZCode 多开分身 / WorkBuddy / 豆包 / OpenCode。**

## 主要特性
- **Antigravity 原生插件**：
  - `plugin.json` + MCP Apps 侧边栏（`aux_pane`）与聊天内嵌快捷分发卡片。
  - **浅色 / 深色手动切换**（记住到 `localStorage`，未手动选择时跟随宿主主题）。
  - **多平台思考强度选择（`effort`）**：侧边栏与 `scheduler_dispatch` 支持 `low` / `medium` / `high` / `max` 透传。
  - **Sidecar 自动托管**本机 `server.mjs`（默认端口 `4517`）。
- **省额度设计**：
  - `toolOk` 紧凑 JSON 输出（去掉缩进换行，砍掉 ~30%–50% 无效 Token）。
  - `scheduler_inventory` 默认返回精简摘要（`full: true` 可取完整快照）。
  - `scheduler_status` 默认 `tailChars=800`、`limit=5`，减少对主管上下文的污染。
- **主管模式五条铁律**（见 [agents/xingtu-auto.md](agents/xingtu-auto.md) 与 [skills/xingtu/SKILL.md](skills/xingtu/SKILL.md)）：
  1. **派发阈值**：单文件、已知位置、≤ 10 行且无需试错 → 直接秒改；≥ 2 个文件、需测试/调试/构建或可并行 → **必派星图**。
  2. **轻侦察、薄任务书**：只看目录/轮廓/签名，不贴大段源码原文；任务书只写「目标 + 文件路径 + 红线 + 验收命令」。
  3. **按复杂度选 `effort`**：小改 `low`，常规 `medium`，架构/疑难排查 `high`/`max`。
  4. **禁空转轮询**：派完交 `scheduler_commander` 后台盯盘，不连续调 `scheduler_status`。
  5. **一次验收、集中打回**：不合格一次性列出所有问题用 `scheduler_continue` 打回续跑。

## 安装方式

### Antigravity
方式一（CLI，推荐）：
```bash
agy plugin validate --strict .
agy plugin install .
```
方式二（手动）：
将本仓库目录复制到 `~/.gemini/config/plugins/xingtu-scheduler/`，重启或刷新 Antigravity 即可在 **Plugins > Installed** 中看到「星图调度台」。

> 如你的星图调度台源码/安装版不在默认位置，请设置环境变量 `AGENT_SCHEDULER_ROOT` 指向包含 `server.mjs` 的目录。

### Codex
1. 将 [codex/config.example.toml](codex/config.example.toml) 中的段落合并进 `~/.codex/config.toml`，并把 `<AGENT_SCHEDULER_ROOT>` 改为本机 `agent-scheduler` 所在路径。
2. 将 [codex/skills/xingtu/SKILL.md](codex/skills/xingtu/SKILL.md) 复制到 `~/.codex/skills/xingtu/SKILL.md`。
3. 重启 Codex 即可使用。

## 测试
```bash
npm test
```

## License
MIT © 2026 8TonyT
