#!/usr/bin/env node
/** Local supervisor shared by the Windows control window and command line. */
import { spawn } from 'node:child_process';
import { createServer, createConnection } from 'node:net';
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Separate runtime files keep tests and different workspaces from stopping each other.
const RUNTIME_DIR = resolve(process.env.H3_RUNTIME_DIR || join(ROOT, 'data'));
const RUNTIME_FILE = join(RUNTIME_DIR, 'dev-runtime.json');
const key = createHash('sha256').update(ROOT.toLowerCase() + RUNTIME_DIR.toLowerCase()).digest('hex').slice(0, 24);
const PIPE = process.platform === 'win32' ? `\\\\.\\pipe\\minimax-h3-${key}` : join(tmpdir(), `minimax-h3-${key}.sock`);
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const valueOf = (flag) => args[args.indexOf(flag) + 1];
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const children = [];
let control;
let runtime;
let shuttingDown = false;
let shutdownPromise;

function log(message = '') {
  const line = `${message}\n`;
  if (has('--log-file')) appendFileSync(resolve(valueOf('--log-file')), line);
  else process.stdout.write(line);
}
function readRuntime() {
  try { return JSON.parse(readFileSync(RUNTIME_FILE, 'utf8')); } catch { return null; }
}
function updateRuntime(update) {
  runtime = { ...runtime, ...update };
  const temp = `${RUNTIME_FILE}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(runtime, null, 2), { mode: 0o600 });
  renameSync(temp, RUNTIME_FILE);
}
function publicState() {
  const { token, ...state } = runtime;
  return state;
}

/** Never discover/kill a process by its port or a stale PID. */
async function request(command) {
  const saved = readRuntime();
  return new Promise((resolveRequest) => {
    const socket = createConnection(PIPE);
    let buffer = '';
    const done = (value) => { socket.destroy(); resolveRequest(value); };
    socket.setTimeout(2000, () => done(null));
    socket.on('error', () => done(null));
    socket.on('connect', () => socket.write(JSON.stringify({ command, token: saved?.token }) + '\n'));
    socket.on('data', (chunk) => {
      buffer += chunk;
      if (buffer.includes('\n')) {
        try { done(JSON.parse(buffer.split('\n')[0])); } catch { done(null); }
      }
    });
    socket.on('end', () => done(null));
  });
}
async function stopPrevious() {
  log('MiniMax H3 Agent · 停止服务');
  let result = await request('stop');
  // The control window can be closed immediately after creating its supervisor.
  const startingPid = has('--wait-pid') ? Number(valueOf('--wait-pid')) : 0;
  for (let i = 0; !result?.ok && startingPid > 0 && i < 100; i++) {
    try { process.kill(startingPid, 0); } catch { break; }
    await delay(100);
    result = await request('stop');
    if (i === 99 && !result?.ok) throw new Error('启动进程尚未响应停止命令，请稍后重试。');
  }
  if (!result?.ok) {
    log('没有找到运行中的启动器。旧记录不会用于结束其他程序。');
    return;
  }
  for (let i = 0; i < 100; i++) {
    await delay(150);
    if (!(await request('status'))?.ok) { log('✓ 已停止前端和后端'); return; }
  }
  throw new Error('停止服务超时，请查看启动日志。');
}
async function claimControl() {
  mkdirSync(RUNTIME_DIR, { recursive: true });
  control = createServer((socket) => {
    socket.setTimeout(2000, () => socket.destroy());
    let buffer = '';
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      buffer += chunk;
      if (buffer.length > 4096) { socket.destroy(); return; }
      if (!buffer.includes('\n')) return;
      try {
        const message = JSON.parse(buffer.split('\n')[0]);
        if (message.token !== runtime?.token) { socket.end('{"ok":false}\n'); return; }
        socket.end(JSON.stringify({ ok: true, ...publicState() }) + '\n');
        if (message.command === 'stop') void shutdown(0);
      } catch { socket.destroy(); }
    });
  });
  const listen = () => new Promise((resolveListen, reject) => {
    control.once('error', reject);
    control.listen(PIPE, () => { control.removeListener('error', reject); resolveListen(); });
  });
  try { await listen(); } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    for (let i = 0; i < 10; i++) {
      const active = await request('status');
      if (active?.ok) return active;
      await delay(150);
    }
    if (process.platform === 'win32') throw new Error('启动器正在启动或关闭，请稍后再试。');
    // Only remove a Unix socket after the OS has refused a connection.
    await new Promise((resolveProbe, reject) => {
      const socket = createConnection(PIPE);
      socket.on('connect', () => { socket.destroy(); reject(new Error('启动器暂时无法响应。')); });
      socket.on('error', (e) => e.code === 'ECONNREFUSED' ? resolveProbe() : reject(e));
    });
    rmSync(PIPE, { force: true });
    await listen();
  }
  runtime = { version: 2, pid: process.pid, token: randomUUID(), state: 'starting', startedAt: Date.now(), mock: has('--mock') };
  updateRuntime({});
  return null;
}
async function isPortFree(port) {
  return new Promise((resolveFree) => {
    const server = createServer();
    server.once('error', () => resolveFree(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolveFree(true)));
  });
}
async function freePort(preferred, excluded) {
  for (let port = preferred; port <= Math.min(preferred + 39, 65535); port++) {
    if (port !== excluded && await isPortFree(port)) return port;
  }
  throw new Error(`从 ${preferred} 起没有可用端口，请指定 --api-port 或 --web-port。`);
}
function portOption(name, fallback) {
  const value = has(name) ? Number(valueOf(name)) : fallback;
  if (!Number.isInteger(value) || value < 1024 || value > 65535) throw new Error(`${name} 必须是 1024–65535 之间的整数。`);
  return value;
}
function openBrowser(url) {
  const [command, browserArgs] = process.platform === 'win32'
    ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  const child = spawn(command, browserArgs, { stdio: 'ignore', detached: true, windowsHide: true });
  child.on('error', () => log(`请在浏览器打开 ${url}`));
  child.unref();
}
function startService(name, entry, entryArgs, env, cwd = ROOT) {
  // IPC disconnect lets the guardian clean up even when the supervisor is killed.
  const child = spawn(process.execPath, [join(ROOT, 'scripts/service-runner.mjs'), entry, ...entryArgs], {
    cwd, env: { ...process.env, ...env, FORCE_COLOR: '0' },
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => log(`[${name}] ${chunk.trimEnd()}`));
  }
  child.on('error', (error) => { log(`${name} 启动失败：${error.message}`); void shutdown(1); });
  child.on('exit', (code) => {
    if (!shuttingDown) { log(`${name} 意外退出（${code}），正在关闭其他服务。`); void shutdown(1); }
  });
  children.push(child);
}
async function shutdown(code = 0) {
  if (shutdownPromise) return shutdownPromise;
  shuttingDown = true;
  shutdownPromise = (async () => {
    if (runtime) updateRuntime({ state: 'stopping' });
    log('正在停止服务…');
    await Promise.all(children.map((child) => new Promise((resolveExit) => {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null) { resolveExit(); return; }
      child.once('close', resolveExit);
      if (child.connected) child.send({ command: 'stop' }, () => {});
      else child.kill();
    })));
    if (runtime) updateRuntime({ state: code === 0 ? 'stopped' : 'failed', stoppedAt: Date.now() });
    if (control?.listening) await new Promise((r) => control.close(r));
    log(code === 0 ? '✓ 服务已关闭' : '启动失败，请检查日志后重试。');
    process.exit(code);
  })();
  return shutdownPromise;
}
async function main() {
  if (has('--help') || has('-h')) {
    log(`MiniMax H3 Agent · 一键启动
双击 启动.vbs 打开控制窗口，在窗口内启动、停止或重启服务。
  --mock              模拟模式（仅本次运行，不改变已保存的模式）
  --stop              安全停止当前项目服务
  --status [--json]   查看启动状态
  --no-open           不打开浏览器
  --no-install        缺依赖时不自动安装
  --fresh             忽略上次端口，重新探测
  --api-port <n>      后端端口（默认 8787）
  --web-port <n>      前端端口（默认 5173）
  --log-file <path>   将输出写入日志文件`);
    return;
  }
  if (has('--stop')) { await stopPrevious(); return; }
  if (has('--status')) {
    const state = await request('status');
    log(has('--json') ? JSON.stringify(state?.ok ? state : { state: 'stopped' }) : (state?.ok ? `状态：${state.state} ${state.url || ''}` : '服务未运行'));
    return;
  }
  const previous = readRuntime();
  const active = await claimControl();
  if (active) {
    log(`服务已经运行，复用现有进程（${active.state}）。${active.url || ''}`);
    if (active.mock !== has('--mock')) log('当前模式保持不变；切换模式请先停止，再启动。');
    if (active.state === 'ready' && !has('--no-open')) openBrowser(active.url);
    return;
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => void shutdown(0));
  process.on('uncaughtException', (error) => { log(error.message); void shutdown(1); });
  if (has('--parent-pid')) {
    const parentPid = Number(valueOf('--parent-pid'));
    if (!Number.isInteger(parentPid) || parentPid < 1) throw new Error('无效的控制窗口进程。');
    setInterval(() => {
      try { process.kill(parentPid, 0); } catch { void shutdown(0); }
    }, 1500).unref();
  }
  log(`MiniMax H3 Agent · Node v${process.versions.node}`);
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 18)) throw new Error('需要 Node.js 22.18+，推荐 Node.js 24。');
  const vite = join(ROOT, 'apps/web/node_modules/vite/bin/vite.js');
  if (!existsSync(vite) || !existsSync(join(ROOT, 'apps/server/node_modules/express'))) {
    if (has('--no-install')) throw new Error('依赖尚未安装，请先运行 pnpm install。');
    log('首次启动：正在安装依赖…');
    // Run installation through the same guardian, so cancelling also stops pnpm.
    await new Promise((resolveInstall, reject) => {
      const install = spawn(process.execPath, [join(ROOT, 'scripts/service-runner.mjs'), '--install'],
        { cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { ...process.env, CI: 'true' } });
      children.push(install);
      for (const stream of [install.stdout, install.stderr]) stream.on('data', (data) => log(data.toString().trimEnd()));
      install.once('error', reject);
      install.once('exit', (code) => code === 0 ? resolveInstall() : reject(new Error('依赖安装失败，请检查网络及 pnpm。')));
    });
  }
  if (shuttingDown) return;
  const envFile = join(ROOT, '.env');
  if (!existsSync(envFile)) writeFileSync(envFile, readFileSync(join(ROOT, '.env.example')));
  const remembered = !has('--fresh') && previous?.version === 2 ? previous : {};
  const apiPort = await freePort(portOption('--api-port', remembered.apiPort || 8787));
  const webPort = await freePort(portOption('--web-port', remembered.webPort || 5173), apiPort);
  const url = `http://127.0.0.1:${webPort}`;
  updateRuntime({ apiPort, webPort, url });
  startService('api', join(ROOT, 'apps/server/src/bin.ts'), [], {
    PORT: String(apiPort), HOST: '127.0.0.1',
    ...(has('--mock') ? { H3_FORCE_MOCK: '1', POLL_INTERVAL_MS: '1000' } : {}),
  });
  startService('web', vite, ['--host', '127.0.0.1', '--port', String(webPort), '--strictPort'],
    { H3_API_PORT: String(apiPort) }, join(ROOT, 'apps/web'));
  log('等待界面和本地服务就绪…');
  const deadline = Date.now() + 45_000;
  let frontendError = '';
  while (!shuttingDown && Date.now() < deadline) {
    try {
      const [web, api, frontend] = await Promise.all([
        fetch(url, { signal: AbortSignal.timeout(1500) }),
        fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1500) }),
        fetch(`${url}/__h3/frontend-ready`, { signal: AbortSignal.timeout(10_000) }),
      ]);
      const html = await web.text();
      const health = await api.json();
      frontendError = await frontend.text();
      if (!shuttingDown && web.ok && html.includes('id="root"') && api.ok && health.ok && frontend.status === 204) {
        updateRuntime({ state: 'ready', mock: health.mock });
        log(`✓ 服务就绪（${health.mock ? '模拟模式' : '真实接口'}）\nWebUI ${url}\n停止：控制窗口「停止」 / node scripts/start.mjs --stop / Ctrl+C`);
        if (!has('--no-open')) openBrowser(url);
        return;
      }
    } catch { /* services are still starting */ }
    await delay(300);
  }
  if (!shuttingDown) throw new Error(`启动超时，已停止本次服务。${frontendError || '请查看日志并重试。'}`);
}

main().catch(async (error) => {
  log(`✗ ${error.message}`);
  if (runtime) await shutdown(1);
  else { if (control?.listening) control.close(); process.exitCode = 1; }
});
