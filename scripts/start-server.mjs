// Antigravity Sidecar daemon for 星图调度台:
// Keeps the local agent-scheduler HTTP server (127.0.0.1:4517) running while the plugin is enabled.
// Zero external dependencies; never touches host binaries, databases, or CDP.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import http from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.AGENT_SCHEDULER_PORT || 4517);
const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(HERE, '..');

function probeServer(port = PORT, timeoutMs = 2000) {
  return new Promise((ok) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method: 'GET',
        path: '/api/settings',
        headers: { Host: `127.0.0.1:${port}` },
        timeout: timeoutMs,
      },
      (res) => {
        res.resume();
        ok(res.statusCode > 0 && res.statusCode < 500);
      },
    );
    req.on('timeout', () => {
      req.destroy();
      ok(false);
    });
    req.on('error', () => ok(false));
    req.end();
  });
}

export function locateSchedulerRoot(env = process.env) {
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

function resolveNodeFor(root) {
  const bundled = join(root, 'runtime', 'node.exe');
  return existsSync(bundled) ? bundled : process.execPath;
}

async function main() {
  let child = null;

  const ensureRunning = async () => {
    if (await probeServer()) return;
    if (child && !child.killed) return;
    const root = locateSchedulerRoot();
    if (!root) {
      process.stderr.write('[xingtu-sidecar] server.mjs not found; set AGENT_SCHEDULER_ROOT or install 星图调度台.\n');
      return;
    }
    const nodeExe = resolveNodeFor(root);
    child = spawn(nodeExe, [join(root, 'server.mjs')], {
      cwd: root,
      windowsHide: true,
      stdio: 'ignore',
      env: { ...process.env, AGENT_SCHEDULER_NO_BROWSER: '1' },
    });
    child.on('exit', () => {
      child = null;
    });
  };

  await ensureRunning();
  const timer = setInterval(() => {
    ensureRunning().catch(() => {});
  }, 30_000);

  const shutdown = () => {
    clearInterval(timer);
    if (child && !child.killed) {
      try { child.kill(); } catch { /* ignore */ }
    }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const isMain = Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    process.stderr.write(`[xingtu-sidecar] ${err?.stack ?? err}\n`);
    process.exit(1);
  });
}
