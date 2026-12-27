# 星图调度台（Antigravity 原生插件）

通过 Antigravity 官方插件规范（`plugin.json` + MCP Apps + Sidecar）把「星图调度台」原生接入 Antigravity，不修改宿主客户端、不碰 CDP 注入。

## 功能概览
- **右侧常驻侧边栏（`aux_pane`）与全页视图（`global`）**：在 Antigravity App 中直接查看 ZCode 分身与剩余额度，顶部一键「智能分发」，或点击任意分身/执行器直接派活，底部实时盯盘任务列表。
- **聊天内嵌快捷分发卡片**：调用 `scheduler_dispatch` 后直接在对话流里展示任务卡片，支持刷新进度、停止任务或一键再派。
- **Sidecar 自动托管后台服务**：在 Antigravity App 中启用全局插件后，自动检测并拉起本机 `server.mjs`（默认端口 `4517`）。
- **全端兜底**：在 Antigravity IDE / CLI 中自动以标准 MCP 工具、`/xingtu` 技能和 `xingtu-auto` 主 Agent 运行。

## 安装方式

### 方式一：CLI 校验并本地安装（推荐）
```bash
agy plugin validate --strict ./antigravity-plugin/xingtu-scheduler
agy plugin install ./antigravity-plugin/xingtu-scheduler
```

### 方式二：手动复制到全局插件目录
将 `xingtu-scheduler` 文件夹复制到 `~/.gemini/config/plugins/xingtu-scheduler/`，重启或刷新 Antigravity 即可在 **Plugins > Installed** 中看到「星图调度台」。

> 如果你的星图调度台源码或安装版不在默认位置，可设置环境变量 `AGENT_SCHEDULER_ROOT` 指向包含 `server.mjs` 的目录。
