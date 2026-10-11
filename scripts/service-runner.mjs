/** A guardian tied to its supervisor by IPC, including on forced window close. */
import { spawn, spawnSync } from 'node:child_process';

const install = process.argv[2] === '--install';
const command = install ? (process.platform === 'win32' ? 'cmd.exe' : 'pnpm') : process.execPath;
const args = install ? (process.platform === 'win32' ? ['/d', '/c', 'pnpm install'] : ['install']) : process.argv.slice(2);
const child = spawn(command, args, {
  stdio: ['ignore', 'inherit', 'inherit', ...(install ? [] : ['ipc'])],
  windowsHide: true,
  detached: process.platform !== 'win32',
});
let stopping = false;
let timer;
function forceStop() {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    const result = spawnSync('taskkill.exe', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 5000 });
    if (result.status !== 0) child.kill();
  } else {
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* exited */ }
  }
}
function stop() {
  if (stopping) return;
  stopping = true;
  if (child.connected) child.send({ command: 'shutdown' }, () => {});
  if (process.platform !== 'win32') child.kill('SIGTERM');
  timer = setTimeout(forceStop, 4000);
}
child.on('error', (error) => { console.error(error.message); process.exit(1); });
child.on('exit', (code) => { clearTimeout(timer); process.exit(stopping ? 0 : (code ?? 1)); });
process.on('message', (message) => { if (message?.command === 'stop') stop(); });
process.on('disconnect', stop);
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
