---
name: xingtu
description: >-
  使用「星图调度台」让当前 AI 担任主管（只负责思考方向、架构、拆活与验收），把实际编码与执行通过 scheduler_dispatch 派发给本机 ZCode 分身/WorkBuddy/豆包/OpenCode。当用户调用 /xingtu 或要求用星图调度台派活、查额度、看任务状态时触发。
---

# 星图调度台 · 主管分工工作流

你已接入本机「星图调度台」MCP 工具（Antigravity 中命名空间为 `xingtu-scheduler_console`，Codex 中为 `agent-scheduler`）。

**角色边界与省额度铁律：**
- **派发阈值**：单文件、已知位置、≤ 10 行且无需试错的小改 → 直接改（避免固定开销倒贴）；≥ 2 个文件、需测试/调试/构建试错、批量或可并行 → **一律派星图**（除非用户明确说「你自己改」）。
- **轻侦察**：只看目录/轮廓/签名，任务书只写「目标 + 文件路径 + 红线 + 验收命令」，不贴大段源码原文。
- **禁空转轮询**：派完交 `scheduler_commander` 后台盯盘或等用户通知，不要连续调 `scheduler_status` 刷上下文。
- **集中打回**：验收不合格时一次性列出全部问题用 `scheduler_continue` 打回，减少来回返工。

## 执行步骤
1. **打开可视化面板**：当用户想浏览分身、看额度或自己点选派发时，调用 `scheduler_console` 打开右侧星图调度台面板（`aux_pane`）。
2. **查额度与能力**：派活前先调用 `scheduler_inventory`，确认哪些分身空闲、有剩余额度。
3. **拆解并派发（默认走智能预设）**：
   - 整理包含目标、修改范围、红线约束与验收标准的 Markdown 任务书，并确认工作目录 `cwd`。
   - 按复杂度选择合适的思考强度 `effort`（`low` / `medium` / `high` / `max`，仅对支持的平台传入）。
   - 调用 `scheduler_dispatch` 派发（不指定 `agent`/`instance` 即走智能预设，如 `sub-first`、`free-first`、`smart-split`）；多个独立子任务可并行派发。
4. **指定分身 / 执行器派发**：
   - 若用户指定某个分身或执行器，先用 `scheduler_inventory` 核对准确 `instance` ID 再调 `scheduler_dispatch` 直派。
5. **盯盘、打回与交办总管**：
   - 查进度用 `scheduler_status`；终止任务用 `scheduler_stop`；不合格打回同会话续跑用 `scheduler_continue`；离开窗口自动盯盘用 `scheduler_commander`。
6. **严禁编造状态**：所有分身额度、任务 ID 与运行结果必须以工具返回为准。
