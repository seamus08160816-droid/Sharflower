import './sync-music-protocol.js';
import { readdir, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
async function walk(path) {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const name = `${path}/${entry.name}`;
    if (entry.isDirectory()) await walk(name);
    else if (name.endsWith('.js')) {
      const check = spawnSync(process.execPath, ['--check', name], { encoding: 'utf8' });
      if (check.status) { process.stderr.write(check.stderr); process.exitCode = 1; }
    }
  }
}
for (const path of ['extension', 'server', 'preview', 'tests', 'scripts']) await walk(path);
const manifest = JSON.parse(await readFile('extension/manifest.json', 'utf8'));
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
if (manifest.version !== pkg.version) throw new Error('Package and manifest versions must match.');
for (const file of [manifest.background.service_worker, manifest.action.default_popup, manifest.options_page,
  ...manifest.content_scripts.flatMap(script => script.js), ...Object.values(manifest.icons || {})]) await readFile(`extension/${file}`);
if (!process.exitCode) console.log('JavaScript syntax and extension manifest references: OK');
