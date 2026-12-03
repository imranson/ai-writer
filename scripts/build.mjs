import { build, context } from 'esbuild';
import { cp, mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';

const watch = process.argv.includes('--watch');
await mkdir('build/web', { recursive: true });
await cp('public', 'build/web', { recursive: true });
const common = { bundle: true, logLevel: 'info', minify: !watch };
const client = { ...common, entryPoints: ['src/web/main.tsx'], outfile: 'build/web/app.js', jsx: 'automatic', define: { 'process.env.NODE_ENV': JSON.stringify(watch ? 'development' : 'production') } };
const server = { ...common, entryPoints: ['src/server/main.ts'], outfile: 'build/server.mjs', platform: 'node', format: 'esm', packages: 'external', target: 'node22' };
if (watch) {
  const builds = await Promise.all([context(client), context(server)]);
  await Promise.all(builds.map(b => b.rebuild()));
  await Promise.all(builds.map(b => b.watch()));
  const child = spawn(process.execPath, ['--watch', '--env-file-if-exists=.env', 'build/server.mjs'], { stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill(signal));
  child.on('exit', async code => { await Promise.all(builds.map(b => b.dispose())); process.exit(code ?? 0); });
} else {
  await Promise.all([build(client), build(server)]);
}
