// Self-contained zero-dependency MCP + MCP Apps Server for 星图调度台 Antigravity Plugin.
// Connects strictly to the local agent-scheduler HTTP API (127.0.0.1:4517) and serves ui:// HTML views.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(HERE, '..');
const UI_DIR = join(PLUGIN_ROOT, 'ui');
const DEFAULT_PORT = Number(process.env.AGENT_SCHEDULER_PORT || 4517);

const DEFAULT_PROTOCOL_VERSION = '2025-03-26';
const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  '2024-11-05',
  '2025-03-26',
  '2025-06-18',
  '2025-11-25',
  '2026-01-26',
]);

export const UI_RESOURCES = [
  {
    uri: 'ui://xingtu-scheduler/sidebar.html',
    name: '星图调度台侧边栏',
    description: '星图调度台可视化侧边栏与全页控制台：查看 ZCode 分身额度、一键智能分发、直派任务与实时盯盘。',
    mimeType: 'text/html;profile=mcp-app',
    file: join(UI_DIR, 'sidebar.html'),
  },
  {
    uri: 'ui://xingtu-scheduler/dispatch-card.html',
    name: '星图快捷分发卡片',
    description: '聊天内嵌的星图任务分发卡片，展示任务状态、命中分身及快捷控制按钮。',
    mimeType: 'text/html;profile=mcp-app',
    file: join(UI_DIR, 'dispatch-card.html'),
  },
];

export const TOOLS = [
  {
    name: 'scheduler_console',
    description: '打开「星图调度台」右侧边栏/控制台，实时展示 ZCode 分身与剩余额度、WorkBuddy/豆包状态、一键智能分发入口及最近任务列表。',
    inputSchema: {
      type: 'object',
      properties: {
        refresh: {
          type: 'boolean',
          description: '是否强制刷新额度与模型缓存（默认 false）。',
        },
        cwd: {
          type: 'string',
          description: '可选默认工作目录，预填到侧边栏派发框中。',
        },
        draftDoc: {
          type: 'string',
          description: '可选预填的任务描述（Markdown）。',
        },
      },
      additionalProperties: false,
    },
    _meta: {
      ui: {
        resourceUri: 'ui://xingtu-scheduler/sidebar.html',
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: '星图调度台', tabKey: 'resourceUri' },
          { type: 'global', title: '星图调度台' },
        ],
      },
    },
  },
  {
    name: 'scheduler_inventory',
    description: '查询星图调度台当前可用的免费额度、订阅额度、各预设命中目标，以及脱敏后的 ZCode 多开分身、出口隔离与最近会话。',
    inputSchema: {
      type: 'object',
      properties: {
        refresh: {
          type: 'boolean',
          description: '是否强制刷新 OpenCode 模型缓存与 ZCode 额度快照（默认 false）。',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'scheduler_dispatch',
    description: '向星图调度台提交任务并自动挑选可用的免费/订阅额度立即（或定时）派发；若显式传入 agent/plan/instance 则直派，并在聊天中展示快捷分发卡片。',
    inputSchema: {
      type: 'object',
      required: ['doc'],
      properties: {
        doc: {
          type: 'string',
          description: '任务文档（Markdown，建议含标题与验收标准）。',
        },
        title: {
          type: 'string',
          description: '可选标题；留空则从任务文档提取。',
        },
        cwd: {
          type: 'string',
          description: '任务工作目录绝对路径（例如 F:\\some\\project）。',
        },
        presetId: {
          type: 'string',
          description: '预设 id 或名称：sub-first（订阅优先）、free-first（免费优先）、smart-split（智能拆活）。留空用默认预设。',
        },
        agent: {
          type: 'string',
          description: '可选：显式指定 agent（如 zcode / workbuddy / doubao）走直派模式。',
        },
        plan: {
          type: 'string',
          description: '可选：显式指定 ZCode 套餐 id 走直派模式。',
        },
        instance: {
          type: 'string',
          description: '可选：显式指定 ZCode 实例（auto / main / as:... / my:... / ck:... / ed:...）。',
        },
        effort: {
          type: 'string',
          description: '可选：思考/推理强度（如 low / medium / high / max，仅对支持的平台生效）。',
        },
        runNow: {
          type: 'boolean',
          description: '是否立即执行（默认 true）。若设 false 且提供 runAt 则定时执行。',
        },
        runAt: {
          type: 'string',
          description: '定时执行时间（本地格式 YYYY-MM-DDTHH:mm），仅 runNow=false 时使用。',
        },
        autoFallback: {
          type: 'boolean',
          description: '预设模式下当前通道失败/限流时是否自动顺延换道（默认 true）。',
        },
      },
      additionalProperties: false,
    },
    _meta: {
      ui: {
        resourceUri: 'ui://xingtu-scheduler/dispatch-card.html',
      },
    },
  },
  {
    name: 'scheduler_continue',
    description: '在同一个 ZCode 会话上继续发指令接着干活（保留 Start Plan 套餐核对、多开窗口同步与额度用完自动换号接力）。',
    inputSchema: {
      type: 'object',
      required: ['doc'],
      properties: {
        jobId: { type: 'string', description: '原调度任务 ID（与 sessionId 至少填一个）。' },
        sessionId: { type: 'string', description: '要续跑的 ZCode sessionId（与 jobId 至少填一个）。' },
        doc: { type: 'string', description: '本轮要继续执行的指令（Markdown）。' },
        title: { type: 'string', description: '可选任务标题。' },
        cwd: { type: 'string', description: '可选工作目录绝对路径。' },
        plan: { type: 'string', description: '可选 ZCode 套餐 id。' },
        instance: { type: 'string', description: '可选目标窗口。' },
        runNow: { type: 'boolean', description: '是否立即执行（默认 true）。' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'scheduler_status',
    description: '查询单个调度任务的详情和尾部日志（提供 jobId），或列出最近任务摘要列表（不提供 jobId）。',
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', description: '可选任务 ID；留空返回最近任务列表。' },
        limit: { type: 'integer', description: '列表模式最多返回条数（默认 10，上限 30）。' },
        tailChars: { type: 'integer', description: '单任务模式最多返回日志尾部字符数（默认 3000，上限 20000）。' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'scheduler_stop',
    description: '终止一个正在运行、排队或等待套餐中的调度任务。',
    inputSchema: {
      type: 'object',
      required: ['jobId'],
      properties: {
        jobId: { type: 'string', description: '要终止的任务 ID。' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'scheduler_commander',
    description: '把高层目标或任务列表交办给星图调度台内置的「总管」会话跟进（支持后台自动盯盘、失败分析与续跑）。',
    inputSchema: {
      type: 'object',
      properties: {
        goal: { type: 'string', description: '交办给总管的高层目标或跟进指令。' },
        cwd: { type: 'string', description: '可选工作目录绝对路径。' },
        threadId: { type: 'string', description: '可选已有总管会话 ID。' },
        watchJobIds: { type: 'array', items: { type: 'string' }, description: '可选挂载盯盘的任务 ID 列表。' },
        waitForReply: { type: 'boolean', description: '是否等待总管回复再返回（默认 true）。' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'scheduler_shutdown',
    description: '优雅关闭本机星图调度台后台服务（退出监听端口，不会触发 Sidecar 重启）。',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    _meta: {
      ui: { visibility: ['model', 'app'] },
    },
  },
];

const defaultSleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

export function httpRequest({
  port = DEFAULT_PORT,
  method = 'GET',
  path = '/',
  body = undefined,
  timeoutMs = 15_000,
} = {}) {
  const upper = String(method).toUpperCase();
  const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
  const headers = {
    Host: `127.0.0.1:${port}`,
    Accept: 'application/json, text/plain, */*',
  };
  if (upper !== 'GET' && upper !== 'HEAD') {
    headers['Content-Type'] = 'application/json; charset=utf-8';
  }
  if (payload !== null) {
    headers['Content-Length'] = String(payload.length);
  }
  return new Promise((ok, fail) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method: upper,
        path,
        headers,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          const ct = String(res.headers['content-type'] ?? '');
          if (text && (ct.includes('json') || text.startsWith('{') || text.startsWith('['))) {
            try { json = JSON.parse(text); } catch { json = null; }
          }
          ok({ status: res.statusCode ?? 0, headers: res.headers, text, json });
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error(`调度台请求超时（${timeoutMs}ms）：${upper} ${path}`)));
    req.on('error', fail);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

function locateSchedulerRoot(env = process.env) {
  const candidates = [
    env.AGENT_SCHEDULER_ROOT,
    env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'Programs', 'AgentScheduler') : null,
    resolve(PLUGIN_ROOT, '..', '..'),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (existsSync(join(dir, 'server.mjs'))) return dir;
  }
  return null;
}

export async function defaultStartService() {
  const root = locateSchedulerRoot();
  if (!root) {
    throw new Error('未找到星图调度台安装目录（请先启动星图调度台，或设置环境变量 AGENT_SCHEDULER_ROOT）');
  }
  const bundledNode = join(root, 'runtime', 'node.exe');
  const nodeExe = existsSync(bundledNode) ? bundledNode : process.execPath;
  const child = spawn(nodeExe, [join(root, 'server.mjs')], {
    cwd: root,
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
    env: { ...process.env, AGENT_SCHEDULER_NO_BROWSER: '1' },
  });
  child.unref();
}

export async function ensureServer({
  port = DEFAULT_PORT,
  request = httpRequest,
  startService = defaultStartService,
  sleep = defaultSleep,
} = {}) {
  const probe = () => request({ port, method: 'GET', path: '/api/settings', timeoutMs: 2_000 });
  try {
    const r = await probe();
    if (r && r.status > 0 && r.status < 500) return { started: false };
  } catch {
    // not running yet
  }
  await startService();
  let lastErr = null;
  for (let i = 0; i < 6; i++) {
    await sleep(350);
    try {
      const r = await probe();
      if (r && r.status > 0 && r.status < 500) return { started: true };
      lastErr = new Error(`调度台启动后返回 HTTP ${r?.status}`);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr ?? new Error('调度台启动后仍无法连接');
}

function toolOk(data) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data) }],
    structuredContent: data,
  };
}

function compactInventory(snap) {
  const insts = Array.isArray(snap?.zcode?.instances) ? snap.zcode.instances : [];
  const jobs = Array.isArray(snap?.recentJobs) ? snap.recentJobs : [];
  return {
    ok: true,
    zcode: insts.map((i) => ({
      id: i.id,
      ...(i.label ? { label: i.label } : {}),
      running: Boolean(i.running),
      rem: i.totalRemaining ?? 0,
      ...(i.accountName ? { acct: i.accountName } : {}),
    })),
    recentJobs: jobs.slice(0, 5).map((j) => ({
      id: j.id,
      title: j.title,
      status: j.status,
      ...(j.agent ? { agent: j.agent } : {}),
      ...(j.instance ? { instance: j.instance } : {}),
      ...(j.exitCode !== null && j.exitCode !== undefined ? { exitCode: j.exitCode } : {}),
      ...(j.review ? { review: j.review } : {}),
    })),
  };
}

function toolErr(message, extra = undefined) {
  const payload = extra === undefined ? { error: message } : { error: message, ...extra };
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

function clampInt(val, fallback, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function summarizeJob(j) {
  if (!j || typeof j !== 'object') return null;
  return {
    id: j.id,
    title: j.title,
    status: j.status,
    agent: j.agent ?? null,
    model: j.model ?? null,
    plan: j.plan ?? null,
    instance: j.instanceId ?? j.instance ?? null,
    zcodeSessionId: j.zcodeSessionId ?? j.resumeSessionId ?? null,
    cwd: j.cwd ?? j.workDir ?? null,
    presetId: j.presetId ?? j.presetDispatch?.presetId ?? null,
    createdAt: j.createdAt ?? null,
    startedAt: j.startedAt ?? null,
    finishedAt: j.finishedAt ?? null,
    exitCode: j.exitCode ?? null,
    review: j.review?.state === 'done'
      ? { verdict: j.review.verdict, reason: j.review.reason }
      : (j.review?.state ?? null),
  };
}

function buildZcodeSummary(quotaJson, instJson, sessJson) {
  const quotaRows = Array.isArray(quotaJson?.accounts) ? quotaJson.accounts : [];
  const quotaById = new Map(quotaRows.map((r) => [r.id, r]));
  const rawInstances = Array.isArray(instJson?.instances) ? instJson.instances : [];
  const instances = rawInstances
    .filter((i) => i && (i.id === 'main' || i.managed === true))
    .map((i) => {
      const q = quotaById.get(i.id);
      return {
        id: i.id,
        label: i.label ?? i.id,
        source: i.source ?? null,
        running: Boolean(i.running),
        debugReady: Boolean(i.debugReady),
        egress: i.egress ?? null,
        accountName: q?.accountName ?? q?.account?.name ?? i.account?.name ?? null,
        login: q?.login ?? null,
        totalRemaining: q?.totalRemaining ?? 0,
        families: (q?.families ?? []).map((f) => ({
          family: f.family,
          remaining: f.remaining ?? null,
          models: Array.isArray(f.models) ? f.models : null,
        })),
      };
    });
  const recentSessions = (Array.isArray(sessJson?.sessions) ? sessJson.sessions : [])
    .slice(0, 5)
    .map((s) => ({
      sessionId: s.sessionId,
      title: s.title,
      cwd: s.cwd,
      status: s.status ?? null,
      active: Boolean(s.active),
    }));
  return {
    quotaAt: quotaJson?.at ?? null,
    totals: quotaJson?.totals ?? null,
    concurrency: {
      maxRunning: instJson?.maxRunning ?? null,
      zcodePlan: instJson?.concurrency?.zcodePlan ?? null,
    },
    instances,
    recentSessions,
  };
}

export function createBridgeHandler({
  port = DEFAULT_PORT,
  request = httpRequest,
  startService = defaultStartService,
  sleep = defaultSleep,
  readFile = (p) => readFileSync(p, 'utf8'),
} = {}) {
  const callApi = async (method, path, body, timeoutMs = 30_000) => {
    await ensureServer({ port, request, startService, sleep });
    return request({ port, method, path, body, timeoutMs });
  };

  const safeGetJson = async (path, timeoutMs = 15_000) => {
    try {
      const r = await request({ port, method: 'GET', path, timeoutMs });
      return r.status === 200 ? r.json : null;
    } catch {
      return null;
    }
  };

  const fetchInventorySnapshot = async (refresh = false) => {
    const qs = refresh ? '?refresh=1' : '';
    const r = await callApi('GET', `/api/presets${qs}`);
    if (r.status !== 200 || !r.json) {
      return { error: `查询库存失败（HTTP ${r.status}）`, detail: r.json?.error ?? r.text.slice(0, 500) };
    }
    const [quotaJson, instJson, sessJson, jobsJson] = await Promise.all([
      safeGetJson(`/api/zcode/quota${qs}`, 20_000),
      safeGetJson('/api/instances', 10_000),
      safeGetJson('/api/zcode/sessions', 10_000),
      safeGetJson('/api/jobs', 10_000),
    ]);
    const list = Array.isArray(jobsJson?.jobs) ? [...jobsJson.jobs] : [];
    list.sort((a, b) => String(b?.createdAt ?? '').localeCompare(String(a?.createdAt ?? '')));
    return {
      connected: true,
      port,
      activePreset: r.json.activePreset ?? null,
      dispatch: r.json.dispatch ?? null,
      inventory: r.json.inventory ?? null,
      summaries: r.json.summaries ?? [],
      zcode: buildZcodeSummary(quotaJson, instJson, sessJson),
      recentJobs: list.slice(0, 8).map(summarizeJob),
    };
  };

  const runTool = async (name, rawArgs) => {
    const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {};

    if (name === 'scheduler_console' || name === 'scheduler_inventory') {
      const snap = await fetchInventorySnapshot(args.refresh === true);
      if (snap.error) return toolErr(snap.error, { detail: snap.detail });
      if (name === 'scheduler_console') {
        if (typeof args.cwd === 'string' && args.cwd.trim()) snap.defaultCwd = args.cwd.trim();
        if (typeof args.draftDoc === 'string' && args.draftDoc.trim()) snap.draftDoc = args.draftDoc.trim();
        return toolOk(snap);
      }
      return toolOk(args.full === true ? snap : compactInventory(snap));
    }

    if (name === 'scheduler_dispatch') {
      const doc = typeof args.doc === 'string' ? args.doc : '';
      if (!doc.trim()) return toolErr('参数 doc（任务文档）不能为空');

      const explicitAgent = typeof args.agent === 'string' && args.agent.trim() ? args.agent.trim() : null;
      const explicitPlan = typeof args.plan === 'string' && args.plan.trim() ? args.plan.trim() : null;
      const explicitInstance = typeof args.instance === 'string' && args.instance.trim() ? args.instance.trim() : null;
      const useDirect = Boolean(explicitAgent || explicitPlan || explicitInstance);

      if (useDirect) {
        const targetAgent = explicitAgent || 'zcode';
        const draftBody = { doc, source: 'antigravity/plugin', autoDispatch: false };
        if (typeof args.title === 'string' && args.title.trim()) draftBody.title = args.title.trim();
        if (typeof args.cwd === 'string' && args.cwd.trim()) draftBody.cwd = args.cwd.trim();
        const dr = await callApi('POST', '/api/jobs', draftBody, 20_000);
        if (dr.status !== 201 || !dr.json?.id) {
          return toolErr(dr.json?.error ?? `创建任务草稿失败（HTTP ${dr.status}）`);
        }
        const dispatchBody = { agent: targetAgent, runNow: args.runNow !== false };
        if (explicitPlan) {
          dispatchBody.plan = explicitPlan;
          dispatchBody.model = explicitPlan;
        }
        if (targetAgent === 'zcode') dispatchBody.instance = explicitInstance || 'auto';
        if (typeof args.effort === 'string' && args.effort.trim()) dispatchBody.effort = args.effort.trim();
        if (typeof args.cwd === 'string' && args.cwd.trim()) dispatchBody.cwd = args.cwd.trim();
        if (typeof args.runAt === 'string' && args.runAt.trim()) dispatchBody.runAt = args.runAt.trim();
        const rr = await request({
          port,
          method: 'POST',
          path: `/api/jobs/${encodeURIComponent(dr.json.id)}/dispatch`,
          body: dispatchBody,
          timeoutMs: 30_000,
        });
        if (rr.status !== 200 || !rr.json) {
          return toolErr(rr.json?.error ?? `直派失败（HTTP ${rr.status}）`, { draftId: dr.json.id });
        }
        return toolOk({
          id: rr.json.id ?? dr.json.id,
          title: rr.json.title ?? draftBody.title ?? doc.split(/\r?\n/)[0].slice(0, 40),
          cwd: rr.json.cwd ?? draftBody.cwd ?? null,
          status: rr.json.status ?? 'scheduled',
          agent: rr.json.agent ?? targetAgent,
          model: rr.json.model ?? explicitPlan ?? null,
          plan: rr.json.plan ?? explicitPlan ?? null,
          instance: rr.json.instanceId ?? rr.json.instance ?? dispatchBody.instance ?? null,
          mode: 'direct',
        });
      }

      const body = {
        doc,
        source: 'antigravity/plugin',
        runNow: args.runNow !== false,
        autoFallback: args.autoFallback !== false,
      };
      if (typeof args.title === 'string' && args.title.trim()) body.title = args.title.trim();
      if (typeof args.cwd === 'string' && args.cwd.trim()) body.cwd = args.cwd.trim();
      if (typeof args.presetId === 'string' && args.presetId.trim()) body.presetId = args.presetId.trim();
      if (typeof args.effort === 'string' && args.effort.trim()) body.effort = args.effort.trim();
      if (typeof args.runAt === 'string' && args.runAt.trim()) body.runAt = args.runAt.trim();

      const r = await callApi('POST', '/api/jobs/auto-dispatch', body, 45_000);
      if (r.status === 201 && r.json) {
        const job = r.json.job ?? {};
        return toolOk({
          id: job.id ?? null,
          title: job.title ?? body.title ?? doc.split(/\r?\n/)[0].slice(0, 40),
          cwd: job.cwd ?? body.cwd ?? null,
          status: job.status ?? 'scheduled',
          agent: job.agent ?? r.json.candidate?.agent ?? null,
          model: job.model ?? r.json.candidate?.model ?? null,
          instance: job.instanceId ?? job.instance ?? r.json.candidate?.instance ?? null,
          mode: r.json.mode ?? 'auto',
          candidate: r.json.candidate ?? null,
          trace: r.json.trace ?? [],
        });
      }
      if (r.status === 409 && r.json) {
        return toolErr(r.json.error || '当前没有可用的免费或订阅通道', {
          status: 409,
          draftId: r.json.draft?.id ?? r.json.job?.id ?? null,
          trace: r.json.trace ?? [],
        });
      }
      return toolErr(`派发失败（HTTP ${r.status}）`, { detail: r.json?.error ?? r.text.slice(0, 500) });
    }

    if (name === 'scheduler_continue') {
      const doc = typeof args.doc === 'string' ? args.doc : '';
      const jobId = typeof args.jobId === 'string' ? args.jobId.trim() : '';
      const sessionId = typeof args.sessionId === 'string' ? args.sessionId.trim() : '';
      if (!doc.trim()) return toolErr('参数 doc（继续执行的指令）不能为空');
      if (!jobId && !sessionId) return toolErr('必须提供 jobId 或 sessionId 之一');
      const body = { doc, source: 'antigravity/plugin', runNow: args.runNow !== false };
      if (jobId) body.jobId = jobId;
      if (sessionId) body.sessionId = sessionId;
      if (typeof args.title === 'string' && args.title.trim()) body.title = args.title.trim();
      if (typeof args.cwd === 'string' && args.cwd.trim()) body.cwd = args.cwd.trim();
      if (typeof args.plan === 'string' && args.plan.trim()) body.plan = args.plan.trim();
      if (typeof args.instance === 'string' && args.instance.trim()) body.instance = args.instance.trim();
      const r = await callApi('POST', '/api/jobs/continue', body, 45_000);
      if (r.status === 201 && r.json) {
        const job = r.json.job ?? {};
        return toolOk({
          id: job.id ?? null,
          status: job.status ?? null,
          resumeSessionId: r.json.resumeSessionId ?? job.resumeSessionId ?? null,
          plan: job.plan ?? null,
          instance: job.instanceId ?? job.instance ?? null,
          cwd: job.cwd ?? null,
        });
      }
      return toolErr(r.json?.error ?? `续跑失败（HTTP ${r.status}）`, { status: r.status });
    }

    if (name === 'scheduler_status') {
      const jobId = typeof args.jobId === 'string' ? args.jobId.trim() : '';
      if (jobId) {
        const tailChars = clampInt(args.tailChars, 800, 200, 20_000);
        const r = await callApi('GET', `/api/jobs/${encodeURIComponent(jobId)}`);
        if (r.status !== 200 || !r.json) {
          return toolErr(r.json?.error ?? `查询任务失败（HTTP ${r.status}）`, { jobId });
        }
        let logTail = '';
        let logAvailable = false;
        const lr = await request({ port, method: 'GET', path: `/api/jobs/${encodeURIComponent(jobId)}/log`, timeoutMs: 10_000 });
        if (lr.status === 200) {
          logAvailable = true;
          logTail = lr.text.length > tailChars ? lr.text.slice(-tailChars) : lr.text;
        }
        return toolOk({ job: summarizeJob(r.json.job ?? r.json), logAvailable, logTail });
      }
      const limit = clampInt(args.limit, 5, 1, 30);
      const r = await callApi('GET', '/api/jobs');
      if (r.status !== 200 || !r.json) {
        return toolErr(`获取任务列表失败（HTTP ${r.status}）`, { detail: r.json?.error ?? r.text.slice(0, 500) });
      }
      const list = Array.isArray(r.json.jobs) ? [...r.json.jobs] : [];
      list.sort((a, b) => String(b?.createdAt ?? '').localeCompare(String(a?.createdAt ?? '')));
      return toolOk({ total: list.length, jobs: list.slice(0, limit).map(summarizeJob) });
    }

    if (name === 'scheduler_stop') {
      const jobId = typeof args.jobId === 'string' ? args.jobId.trim() : '';
      if (!jobId) return toolErr('参数 jobId 不能为空');
      const r = await callApi('POST', `/api/jobs/${encodeURIComponent(jobId)}/stop`, {});
      if (r.status !== 200 || !r.json) {
        return toolErr(r.json?.error ?? `终止任务失败（HTTP ${r.status}）`, { jobId });
      }
      return toolOk({ job: summarizeJob(r.json.job ?? r.json) });
    }

    if (name === 'scheduler_commander') {
      const goal = typeof args.goal === 'string' ? args.goal.trim() : '';
      const watchJobIds = Array.isArray(args.watchJobIds)
        ? args.watchJobIds.map((x) => String(x ?? '').trim()).filter(Boolean)
        : [];
      if (!goal && !watchJobIds.length) return toolErr('至少需要提供 goal 或 watchJobIds');
      const waitForReply = args.waitForReply !== false;
      const body = { waitForReply };
      if (goal) body.goal = goal;
      if (typeof args.cwd === 'string' && args.cwd.trim()) body.cwd = args.cwd.trim();
      if (typeof args.threadId === 'string' && args.threadId.trim()) body.threadId = args.threadId.trim();
      if (watchJobIds.length) body.watchJobIds = watchJobIds;
      const r = await callApi('POST', '/api/commander/delegate', body, waitForReply ? 100_000 : 20_000);
      if (r.status !== 200 || !r.json) {
        return toolErr(r.json?.error ?? `交办总管失败（HTTP ${r.status}）`, { status: r.status });
      }
      return toolOk(r.json);
    }

    if (name === 'scheduler_shutdown') {
      try {
        const r = await request({ port, method: 'POST', path: '/api/shutdown', body: {}, timeoutMs: 5_000 });
        if (r.status === 200) return toolOk({ ok: true, message: '星图调度台后台服务已关闭' });
        return toolErr(`关闭服务返回 HTTP ${r.status}`);
      } catch {
        return toolOk({ ok: true, message: '星图调度台后台服务未运行（已处于关闭状态）' });
      }
    }

    return toolErr(`未知工具：${name}`);
  };

  return async function handleMessage(msg) {
    if (!msg || typeof msg !== 'object') {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
    }
    const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined;
    const method = msg.method;
    if (!hasId) return null;

    if (method === 'initialize') {
      const requested = typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion.trim() : '';
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requested) ? requested : DEFAULT_PROTOCOL_VERSION;
      return {
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          protocolVersion,
          capabilities: {
            tools: {},
            resources: {},
          },
          serverInfo: { name: 'xingtu-scheduler', version: '1.0.0' },
        },
      };
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id: msg.id, result: {} };
    }

    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id: msg.id, result: { tools: TOOLS } };
    }

    if (method === 'resources/list') {
      return {
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          resources: UI_RESOURCES.map(({ uri, name, description, mimeType }) => ({
            uri,
            name,
            description,
            mimeType,
          })),
        },
      };
    }

    if (method === 'resources/read') {
      const uri = typeof msg.params?.uri === 'string' ? msg.params.uri.trim() : '';
      const found = UI_RESOURCES.find((r) => r.uri === uri);
      if (!found) {
        return {
          jsonrpc: '2.0',
          id: msg.id,
          error: { code: -32002, message: `Resource not found: ${uri}` },
        };
      }
      const html = readFile(found.file);
      return {
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          contents: [
            {
              uri: found.uri,
              mimeType: found.mimeType,
              text: html,
              _meta: {
                ui: {
                  csp: {},
                },
              },
            },
          ],
        },
      };
    }

    if (method === 'tools/call') {
      const name = typeof msg.params?.name === 'string' ? msg.params.name.trim() : '';
      try {
        const result = await runTool(name, msg.params?.arguments);
        return { jsonrpc: '2.0', id: msg.id, result };
      } catch (e) {
        return { jsonrpc: '2.0', id: msg.id, result: toolErr(e?.message ?? String(e)) };
      }
    }

    return {
      jsonrpc: '2.0',
      id: msg.id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  };
}

export function createStdioTransport(input, output, onMessage, { logError = (m) => process.stderr.write(`${m}\n`) } = {}) {
  let buffer = Buffer.alloc(0);
  let framing = null;

  const writeResponse = (obj) => {
    const body = Buffer.from(JSON.stringify(obj), 'utf8');
    if (framing === 'content-length') {
      output.write(`Content-Length: ${body.length}\r\n\r\n`);
      output.write(body);
    } else {
      output.write(body);
      output.write('\n');
    }
  };

  const dispatchParsed = (rawText) => {
    let msg;
    try {
      msg = JSON.parse(rawText);
    } catch {
      writeResponse({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }
    Promise.resolve()
      .then(() => onMessage(msg))
      .then((res) => {
        if (res !== null && res !== undefined) writeResponse(res);
      })
      .catch((e) => {
        logError(`[xingtu-mcp] ${e?.stack ?? e}`);
        if (msg && typeof msg === 'object' && Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined) {
          writeResponse({ jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: e?.message ?? 'Internal error' } });
        }
      });
  };

  const drain = () => {
    for (;;) {
      if (!buffer.length) return;
      if (buffer[0] === 0x0d || buffer[0] === 0x0a) {
        buffer = buffer.subarray(1);
        continue;
      }
      const headPreview = buffer.subarray(0, Math.min(buffer.length, 32)).toString('ascii');
      if (/^Content-Length:/i.test(headPreview)) {
        const crlfEnd = buffer.indexOf('\r\n\r\n');
        const lfEnd = buffer.indexOf('\n\n');
        let sepIdx = -1;
        let sepLen = 0;
        if (crlfEnd >= 0 && (lfEnd < 0 || crlfEnd < lfEnd)) {
          sepIdx = crlfEnd;
          sepLen = 4;
        } else if (lfEnd >= 0) {
          sepIdx = lfEnd;
          sepLen = 2;
        }
        if (sepIdx < 0) return;
        const headerText = buffer.subarray(0, sepIdx).toString('ascii');
        const match = /Content-Length:\s*(\d+)/i.exec(headerText);
        if (!match) {
          buffer = buffer.subarray(sepIdx + sepLen);
          framing = 'content-length';
          writeResponse({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Content-Length header' } });
          continue;
        }
        const length = Number(match[1]);
        const msgStart = sepIdx + sepLen;
        if (buffer.length < msgStart + length) return;
        framing = 'content-length';
        const raw = buffer.subarray(msgStart, msgStart + length).toString('utf8');
        buffer = buffer.subarray(msgStart + length);
        dispatchParsed(raw);
        continue;
      }
      const nlIdx = buffer.indexOf(0x0a);
      if (nlIdx < 0) return;
      const line = buffer.subarray(0, nlIdx).toString('utf8').replace(/\r$/, '').trim();
      buffer = buffer.subarray(nlIdx + 1);
      if (!line) continue;
      framing = 'ndjson';
      dispatchParsed(line);
    }
  };

  const onData = (chunk) => {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    buffer = buffer.length ? Buffer.concat([buffer, buf]) : buf;
    drain();
  };

  input.on('data', onData);
  return { stop() { input.off('data', onData); } };
}

const isMain = Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const handle = createBridgeHandler();
  createStdioTransport(process.stdin, process.stdout, handle);
  process.stdout.on('error', (err) => {
    if (err?.code === 'EPIPE') process.exit(0);
  });
  process.stdin.resume();
}
