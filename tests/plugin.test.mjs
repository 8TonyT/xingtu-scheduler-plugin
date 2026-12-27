import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  TOOLS,
  UI_RESOURCES,
  createBridgeHandler,
  ensureServer,
} from '../scripts/bridge-mcp.mjs';
import { locateSchedulerRoot } from '../scripts/start-server.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');
const PLUGIN_ROOT = REPO_ROOT;

const ALLOWED_MANIFEST_KEYS = new Set([
  '$schema',
  'name',
  'displayName',
  'version',
  'description',
  'logo',
  'suggestedPrompts',
  'author',
  'license',
  'keywords',
  'homepage',
  'repository',
]);

test('plugin.json 符合 Antigravity 官方插件清单规范', () => {
  const manifestPath = join(PLUGIN_ROOT, 'plugin.json');
  assert.equal(existsSync(manifestPath), true);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.$schema, 'https://antigravity.google/schemas/v1/plugin.json');
  assert.match(manifest.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.equal(typeof manifest.displayName, 'string');
  assert.ok(manifest.displayName.length > 0);
  assert.doesNotMatch(manifest.displayName, /(Plugin|MCP)$/i);
  assert.doesNotMatch(manifest.displayName, /^(Antigravity|Gemini|Claude|Cursor)/i);
  assert.match(manifest.version, /^\d+\.\d+\.\d+/);
  assert.ok(Array.isArray(manifest.suggestedPrompts));
  assert.ok(manifest.suggestedPrompts.length >= 1 && manifest.suggestedPrompts.length <= 3);
  assert.equal(existsSync(join(PLUGIN_ROOT, manifest.logo)), true);

  for (const key of Object.keys(manifest)) {
    assert.ok(ALLOWED_MANIFEST_KEYS.has(key), `意外的 manifest 字段: ${key}`);
  }
});

test('mcp_config.json、sidecar.json、Skill 与 Agent 定义路径及元数据完整', () => {
  const mcpCfg = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'mcp_config.json'), 'utf8'));
  const srv = mcpCfg.mcpServers?.console;
  assert.ok(srv);
  assert.equal(srv.command, 'node');
  assert.deepEqual(srv.args, ['${PLUGIN_ROOT}/scripts/bridge-mcp.mjs']);
  assert.equal(existsSync(join(PLUGIN_ROOT, 'scripts', 'bridge-mcp.mjs')), true);

  const sidecarDir = join(PLUGIN_ROOT, 'sidecars', 'scheduler-daemon');
  const sidecar = JSON.parse(readFileSync(join(sidecarDir, 'sidecar.json'), 'utf8'));
  assert.equal(sidecar.command, 'node');
  assert.ok(sidecar.display_name);
  assert.ok(Array.isArray(sidecar.args) && sidecar.args.length > 0);
  assert.equal(existsSync(resolve(sidecarDir, sidecar.args[0])), true);

  const skillMd = readFileSync(join(PLUGIN_ROOT, 'skills', 'xingtu', 'SKILL.md'), 'utf8');
  assert.match(skillMd, /^---\r?\n[\s\S]*?\bname:\s*xingtu\b[\s\S]*?\r?\n---/);

  const agentMd = readFileSync(join(PLUGIN_ROOT, 'agents', 'xingtu-auto.md'), 'utf8');
  assert.match(agentMd, /^---\r?\n[\s\S]*?\bname:\s*xingtu-auto\b[\s\S]*?\r?\n---/);
  assert.match(agentMd, /\bmainAgent:\s*true\b/);
  assert.match(agentMd, /\binheritMcp:\s*true\b/);
});

test('MCP Apps 握手、工具入口声明与 ui:// HTML 资源读取正常', async () => {
  const handler = createBridgeHandler();

  const initRes = await handler({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2026-01-26' },
  });
  assert.equal(initRes.result.protocolVersion, '2026-01-26');
  assert.ok(initRes.result.capabilities.tools);
  assert.ok(initRes.result.capabilities.resources);

  const toolsRes = await handler({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const tools = toolsRes.result.tools;
  assert.equal(tools.length, TOOLS.length);

  const consoleTool = tools.find((t) => t.name === 'scheduler_console');
  assert.equal(consoleTool._meta.ui.resourceUri, 'ui://xingtu-scheduler/sidebar.html');
  const entryTypes = consoleTool._meta['com.google.antigravity/ui'].entrypoints.map((e) => e.type);
  assert.deepEqual(entryTypes, ['aux_pane', 'global']);

  const dispatchTool = tools.find((t) => t.name === 'scheduler_dispatch');
  assert.equal(dispatchTool._meta.ui.resourceUri, 'ui://xingtu-scheduler/dispatch-card.html');
  assert.equal(dispatchTool._meta['com.google.antigravity/ui'], undefined);

  const resList = await handler({ jsonrpc: '2.0', id: 3, method: 'resources/list' });
  assert.equal(resList.result.resources.length, UI_RESOURCES.length);

  for (const resMeta of UI_RESOURCES) {
    const readRes = await handler({
      jsonrpc: '2.0',
      id: `read-${resMeta.uri}`,
      method: 'resources/read',
      params: { uri: resMeta.uri },
    });
    const item = readRes.result.contents[0];
    assert.equal(item.uri, resMeta.uri);
    assert.equal(item.mimeType, 'text/html;profile=mcp-app');
    assert.deepEqual(item._meta, { ui: { csp: {} } });
    assert.match(item.text, /ui\/initialize/);
    assert.match(item.text, /ui\/notifications\/initialized/);
    assert.match(item.text, /2026-01-26/);
  }

  const missingRes = await handler({
    jsonrpc: '2.0',
    id: 4,
    method: 'resources/read',
    params: { uri: 'ui://xingtu-scheduler/nope.html' },
  });
  assert.equal(missingRes.error.code, -32002);
});

test('scheduler_console 与 scheduler_dispatch（智能预设 + 直派）均返回 content 与 structuredContent', async () => {
  const calls = [];
  const mockRequest = async ({ method, path, body }) => {
    calls.push({ method, path, body });
    if (method === 'GET' && path === '/api/settings') return { status: 200, text: '{}', json: {} };
    if (method === 'GET' && path.startsWith('/api/presets')) {
      return {
        status: 200,
        text: '{}',
        json: {
          activePreset: 'sub-first',
          summaries: [{ id: 'sub-first', name: '订阅优先' }],
        },
      };
    }
    if (method === 'GET' && path.startsWith('/api/zcode/quota')) {
      return {
        status: 200,
        text: '{}',
        json: {
          at: '2026-12-26T10:00:00Z',
          accounts: [{ id: 'main', accountName: '主号', totalRemaining: 120, families: [] }],
        },
      };
    }
    if (method === 'GET' && path === '/api/instances') {
      return {
        status: 200,
        text: '{}',
        json: {
          maxRunning: 3,
          instances: [{ id: 'main', label: '主窗口', running: true, debugReady: true }],
        },
      };
    }
    if (method === 'GET' && path === '/api/zcode/sessions') {
      return { status: 200, text: '{}', json: { sessions: [] } };
    }
    if (method === 'GET' && path === '/api/jobs') {
      return {
        status: 200,
        text: '{}',
        json: {
          jobs: [{ id: 'job-1', title: '测试任务', status: 'done', agent: 'zcode', createdAt: '2026-12-26T09:00:00Z' }],
        },
      };
    }
    if (method === 'POST' && path === '/api/jobs/auto-dispatch') {
      return {
        status: 201,
        text: '{}',
        json: {
          mode: 'auto',
          job: { id: 'job-auto-1', title: '自动派发任务', status: 'running', agent: 'zcode', instanceId: 'main' },
          candidate: { agent: 'zcode', model: 'glm-5', instance: 'main' },
        },
      };
    }
    if (method === 'POST' && path === '/api/jobs') {
      return { status: 201, text: '{}', json: { id: 'job-direct-1' } };
    }
    if (method === 'POST' && path === '/api/jobs/job-direct-1/dispatch') {
      return {
        status: 200,
        text: '{}',
        json: { id: 'job-direct-1', title: '直派任务', status: 'running', agent: 'workbuddy' },
      };
    }
    return { status: 404, text: 'not found', json: { error: 'not found' } };
  };

  const handler = createBridgeHandler({ request: mockRequest });

  const consoleCall = await handler({
    jsonrpc: '2.0',
    id: 10,
    method: 'tools/call',
    params: { name: 'scheduler_console', arguments: { cwd: 'F:\\demo', draftDoc: '实现登录页' } },
  });
  assert.equal(consoleCall.result.isError, undefined);
  assert.equal(consoleCall.result.structuredContent.connected, true);
  assert.equal(consoleCall.result.structuredContent.defaultCwd, 'F:\\demo');
  assert.equal(consoleCall.result.structuredContent.zcode.instances[0].totalRemaining, 120);
  assert.equal(JSON.parse(consoleCall.result.content[0].text).activePreset, 'sub-first');

  const autoDispatch = await handler({
    jsonrpc: '2.0',
    id: 11,
    method: 'tools/call',
    params: { name: 'scheduler_dispatch', arguments: { doc: '# 任务\n写单元测试', presetId: 'sub-first' } },
  });
  assert.equal(autoDispatch.result.structuredContent.id, 'job-auto-1');
  assert.equal(autoDispatch.result.structuredContent.mode, 'auto');

  const directDispatch = await handler({
    jsonrpc: '2.0',
    id: 12,
    method: 'tools/call',
    params: { name: 'scheduler_dispatch', arguments: { doc: '直派给 WorkBuddy', agent: 'workbuddy' } },
  });
  assert.equal(directDispatch.result.structuredContent.id, 'job-direct-1');
  assert.equal(directDispatch.result.structuredContent.mode, 'direct');
  assert.equal(directDispatch.result.structuredContent.agent, 'workbuddy');

  const emptyDoc = await handler({
    jsonrpc: '2.0',
    id: 13,
    method: 'tools/call',
    params: { name: 'scheduler_dispatch', arguments: { doc: '   ' } },
  });
  assert.equal(emptyDoc.result.isError, true);
});

test('scheduler_status、scheduler_stop 与 ensureServer 自启动重连正常', async () => {
  let probeCount = 0;
  let startedCount = 0;
  const res = await ensureServer({
    request: async () => {
      probeCount += 1;
      if (probeCount === 1) throw new Error('ECONNREFUSED');
      return { status: 200, text: '{}', json: {} };
    },
    startService: async () => {
      startedCount += 1;
    },
    sleep: async () => {},
  });
  assert.deepEqual(res, { started: true });
  assert.equal(startedCount, 1);

  const handler = createBridgeHandler({
    request: async ({ method, path }) => {
      if (method === 'GET' && path === '/api/settings') return { status: 200, text: '{}', json: {} };
      if (method === 'GET' && path === '/api/jobs/job-9') {
        return { status: 200, text: '{}', json: { job: { id: 'job-9', title: '构建', status: 'running' } } };
      }
      if (method === 'GET' && path === '/api/jobs/job-9/log') {
        return { status: 200, text: 'line1\nline2\ndone', json: null };
      }
      if (method === 'POST' && path === '/api/jobs/job-9/stop') {
        return { status: 200, text: '{}', json: { job: { id: 'job-9', title: '构建', status: 'stopped' } } };
      }
      return { status: 404, text: '', json: null };
    },
  });

  const statusRes = await handler({
    jsonrpc: '2.0',
    id: 20,
    method: 'tools/call',
    params: { name: 'scheduler_status', arguments: { jobId: 'job-9' } },
  });
  assert.equal(statusRes.result.structuredContent.job.id, 'job-9');
  assert.equal(statusRes.result.structuredContent.logAvailable, true);
  assert.match(statusRes.result.structuredContent.logTail, /done/);

  const stopRes = await handler({
    jsonrpc: '2.0',
    id: 21,
    method: 'tools/call',
    params: { name: 'scheduler_stop', arguments: { jobId: 'job-9' } },
  });
  assert.equal(stopRes.result.structuredContent.job.status, 'stopped');
});

test('start-server.mjs locateSchedulerRoot 导出正常', () => {
  assert.equal(typeof locateSchedulerRoot, 'function');
});
