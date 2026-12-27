#!/usr/bin/env node
// 一键关闭星图调度台后台服务并从 Antigravity 全局插件目录卸载本插件。
import { existsSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';

const PORT = Number(process.env.AGENT_SCHEDULER_PORT || 4517);
const PLUGIN_DIR = join(homedir(), '.gemini', 'config', 'plugins', 'xingtu-scheduler');

function shutdownServer() {
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: PORT,
        method: 'POST',
        path: '/api/shutdown',
        headers: { Host: `127.0.0.1:${PORT}`, 'Content-Type': 'application/json', 'Content-Length': '2' },
        timeout: 3000,
      },
      (res) => { res.resume(); res.on('end', () => resolve(true)); },
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.write('{}');
    req.end();
  });
}

const stopped = await shutdownServer();
console.log(stopped ? `[xingtu] 已通知端口 ${PORT} 的调度台后台服务退出` : '[xingtu] 后台服务未运行或已退出');

if (existsSync(PLUGIN_DIR)) {
  rmSync(PLUGIN_DIR, { recursive: true, force: true });
  console.log(`[xingtu] 已卸载插件目录：${PLUGIN_DIR}`);
} else {
  console.log(`[xingtu] 未找到插件目录：${PLUGIN_DIR}`);
}
console.log('[xingtu] 完成。重启或刷新 Antigravity 即可生效。');
