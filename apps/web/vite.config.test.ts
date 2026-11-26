import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, type ViteDevServer } from 'vite';
import { expect, it } from 'vitest';

it('页面能打开但间接依赖编译失败时，启动器不会收到就绪响应', async () => {
  const tempDir = resolve(tmpdir());
  const root = await mkdtemp(join(tempDir, 'h3-web-ready-'));
  let server: ViteDevServer | undefined;
  try {
    await mkdir(join(root, 'src'));
    await writeFile(join(root, 'index.html'), '<div id="root"></div><script type="module" src="/src/main.tsx"></script>');
    await writeFile(join(root, 'src/main.tsx'), "import './workspace.ts'");
    await writeFile(join(root, 'src/workspace.ts'), "import './child.ts'");
    const child = join(root, 'src/child.ts');
    await writeFile(child, 'export const broken = ;');
    server = await createServer({
      configFile: fileURLToPath(new URL('./vite.config.ts', import.meta.url)), root,
      logLevel: 'silent', server: { port: 0, hmr: false },
    });
    await server.listen();
    const url = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}`;
    expect((await fetch(url)).status).toBe(200);
    const probe = () => fetch(`${url}/__h3/frontend-ready`);
    const failed = await probe();
    expect(failed.status).toBe(503);
    expect(await failed.text()).toContain('child.ts');

    await writeFile(child, 'export const fixed = true;');
    await expect.poll(async () => (await probe()).status).toBe(204);
  } finally {
    await server?.close();
    if (dirname(root) === tempDir) await rm(root, { recursive: true, force: true });
  }
});
