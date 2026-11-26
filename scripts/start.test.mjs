import { spawn, spawnSync } from 'node:child_process';
import { createServer, createConnection } from 'node:net';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..');
const SCRIPT = join(ROOT, 'scripts/start.mjs');
const temp = mkdtempSync(join(tmpdir(), 'h3-launcher-test-'));
const runtimeDir = join(temp, 'runtime');
mkdirSync(runtimeDir);
const runtimeFile = join(runtimeDir, 'dev-runtime.json');
const env = { ...process.env, H3_RUNTIME_DIR: runtimeDir, DATA_DIR: join(temp, 'data'), MINIMAX_API_KEY: '', MINIMAX_BASE_URL: 'http://127.0.0.1:1' };
const output = [];
const launchers = [];
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
function cli(...args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ROOT, env, encoding: 'utf8', timeout: 20_000, windowsHide: true });
}
function launch(...args) {
  const child = spawn(process.execPath, [SCRIPT, '--no-open', '--no-install', '--mock', ...args],
    { cwd: ROOT, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => output.push(data.toString()));
  launchers.push(child);
  return child;
}
function snapshot() { try { return JSON.parse(readFileSync(runtimeFile, 'utf8')); } catch { return {}; } }
async function until(predicate, timeout = 20_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (await predicate()) return; await delay(100); }
  throw new Error(`Timed out\n${output.join('')}`);
}
async function available(port) {
  return new Promise((r) => {
    const server = createServer();
    server.on('error', () => r(false));
    server.listen(port, '127.0.0.1', () => server.close(() => r(true)));
  });
}
async function randomPort() {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  await new Promise((r) => server.close(r));
  return port;
}

afterAll(async () => {
  cli('--stop');
  for (const child of launchers) if (child.exitCode === null && child.signalCode === null) child.kill();
  await delay(4500);
  // Delete only the exact temporary test directory created above.
  if (resolve(temp).startsWith(resolve(tmpdir()) + '\\h3-launcher-test-') ||
      resolve(temp).startsWith(resolve(tmpdir()) + '/h3-launcher-test-')) rmSync(temp, { recursive: true, force: true });
});

describe('入口与安全停止', () => {
  it('帮助包含控制窗口及命令行选项', () => {
    const result = cli('--help');
    expect(result.status).toBe(0);
    for (const word of ['启动.vbs', '--stop', '--status', '--mock', '--no-open']) expect(result.stdout).toContain(word);
  });
  it('过期端口/PID 记录不会结束不属于启动器的服务', async () => {
    const unrelated = createServer();
    await new Promise((r) => unrelated.listen(0, '127.0.0.1', r));
    try {
      const port = unrelated.address().port;
      writeFileSync(runtimeFile, JSON.stringify({ pid: process.pid, apiPort: port, webPort: port }));
      const result = cli('--stop');
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('旧记录不会用于结束其他程序');
      expect(await available(port)).toBe(false);
    } finally { await new Promise((r) => unrelated.close(r)); }
  });
  it('非法端口在创建服务前报错', () => {
    const result = cli('--no-open', '--api-port', 'nope');
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('1024–65535');
    expect(snapshot().state).toBe('failed');
  });
});

describe('完整生命周期', () => {
  let launcher;
  let state;
  beforeAll(async () => {
    const apiPort = await randomPort();
    const webPort = await randomPort();
    launcher = launch('--fresh', '--api-port', String(apiPort), '--web-port', String(webPort));
    await until(() => snapshot().state === 'ready', 60_000);
    state = snapshot();
  });
  it('界面、后端、代理全部就绪后才标记 ready', async () => {
    const [web, api, proxy, frontend] = await Promise.all([
      fetch(state.url), fetch(`http://127.0.0.1:${state.apiPort}/api/health`), fetch(`${state.url}/api/health`),
      fetch(`${state.url}/__h3/frontend-ready`),
    ]);
    expect(await web.text()).toContain('<div id="root">');
    expect(frontend.status).toBe(204);
    expect((await api.json()).ok).toBe(true);
    expect(await proxy.json()).toMatchObject({ ok: true, mock: true });
    expect(state.pid).toBe(launcher.pid);
  });
  it('重复启动复用服务，不能覆盖运行记录或切换模式', () => {
    const result = cli('--no-open');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('复用现有进程');
    expect(snapshot().pid).toBe(state.pid);
    expect(snapshot().token).toBe(state.token);
    expect(JSON.parse(cli('--status', '--json').stdout)).toMatchObject({ state: 'ready', mock: true });
    expect(cli('--status', '--json').stdout).not.toContain(state.token);
  });
  it('控制命令必须携带本次启动令牌', async () => {
    const key = createHash('sha256').update(ROOT.toLowerCase() + runtimeDir.toLowerCase()).digest('hex').slice(0, 24);
    const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\minimax-h3-${key}` : join(tmpdir(), `minimax-h3-${key}.sock`);
    const response = await new Promise((r, reject) => {
      const socket = createConnection(pipe);
      socket.on('error', reject);
      socket.on('connect', () => socket.write('{"command":"stop","token":"wrong"}\n'));
      socket.on('data', (data) => { socket.destroy(); r(JSON.parse(data.toString())); });
    });
    expect(response.ok).toBe(false);
    expect(snapshot().state).toBe('ready');
  });
  it('停止命令等待前后端退出，并允许重复停止', async () => {
    const result = cli('--stop');
    expect(result.status, result.stdout + result.stderr).toBe(0);
    await until(() => launcher.exitCode !== null);
    expect(snapshot().state).toBe('stopped');
    expect(await available(state.webPort)).toBe(true);
    expect(await available(state.apiPort)).toBe(true);
    expect(cli('--stop').status).toBe(0);
  });
  it('重启保留数据与上次端口，模拟模式不修改保存的设置', async () => {
    const restarted = launch();
    await until(() => snapshot().state === 'ready');
    expect(snapshot()).toMatchObject({ apiPort: state.apiPort, webPort: state.webPort });
    expect(snapshot().pid).toBe(restarted.pid);
    const settings = await (await fetch(`${state.url}/api/settings`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mock: false }),
    })).json();
    expect(settings.mock).toBe(true); // --mock overrides the saved false value only for this run.
    cli('--stop');
    const normal = spawn(process.execPath, [SCRIPT, '--no-open', '--no-install'], { cwd: ROOT, env, stdio: 'ignore', windowsHide: true });
    launchers.push(normal);
    await until(() => snapshot().state === 'ready');
    try {
      expect((await (await fetch(`${state.url}/api/health`)).json()).mock).toBe(false);
      expect((await (await fetch(`${state.url}/api/projects`)).json()).items.length).toBeGreaterThan(0);
    } finally { cli('--stop'); }
  });
  it('只强制结束启动器，守护进程也会释放前后端端口', async () => {
    const killed = launch();
    await until(() => snapshot().state === 'ready' && snapshot().pid === killed.pid);
    killed.kill('SIGKILL'); // Deliberately NOT taskkill /T: guardians must detect the broken IPC.
    await until(async () => await available(state.apiPort) && await available(state.webPort), 15_000);
    expect(JSON.parse(cli('--status', '--json').stdout).state).toBe('stopped');
  });
  it('控制窗口被强制关闭时，服务跟随退出', async () => {
    const owner = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
    launchers.push(owner);
    try {
      const supervised = launch('--parent-pid', String(owner.pid));
      await until(() => snapshot().state === 'ready' && snapshot().pid === supervised.pid);
      owner.kill();
      await until(() => snapshot().state === 'stopped', 15_000);
      expect(await available(snapshot().apiPort)).toBe(true);
      expect(await available(snapshot().webPort)).toBe(true);
    } finally { owner.kill(); cli('--stop'); }
  });
  it('端口被占用时另选端口，同一端口参数不会造成冲突', async () => {
    const unrelated = createServer();
    await new Promise((r) => unrelated.listen(0, '127.0.0.1', r));
    const occupied = unrelated.address().port;
    try {
      launch('--api-port', String(occupied), '--web-port', String(occupied));
      await until(() => snapshot().state === 'ready' && snapshot().apiPort !== state.apiPort);
      const running = snapshot();
      expect(running.apiPort).not.toBe(occupied);
      expect(running.webPort).not.toBe(occupied);
      expect(running.apiPort).not.toBe(running.webPort);
      expect(cli('--stop').status).toBe(0);
      expect(await available(occupied)).toBe(false);
    } finally { await new Promise((r) => unrelated.close(r)); }
  });
});
