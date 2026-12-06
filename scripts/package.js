import './sync-music-protocol.js';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const root = resolve('extension');
const manifest = JSON.parse(await readFile(`${root}/manifest.json`, 'utf8'));
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
if (manifest.version !== pkg.version) throw new Error('package.json과 확장 프로그램 버전이 다릅니다.');
const files = [];
async function collect(directory = '') {
  for (const entry of await readdir(resolve(root, directory), { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const file = directory ? `${directory}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) throw new Error(`패키지에 심볼릭 링크를 포함할 수 없습니다: ${file}`);
    if (entry.isDirectory()) await collect(file);
    else if (/\.(js|json|html|css|svg|png)$/.test(file)) files.push(file);
  }
}
await collect(); files.sort();
const referenced = [manifest.background.service_worker, manifest.action.default_popup, manifest.options_page,
  ...manifest.content_scripts.flatMap(script => script.js), ...Object.values(manifest.icons || {})];
for (const file of referenced) if (!files.includes(file)) throw new Error(`필수 파일이 없습니다: ${file}`);
await mkdir('dist', { recursive: true });
const archive = resolve(`dist/sharflower-${manifest.version}.zip`);
await rm(archive, { force: true });
const result = spawnSync('zip', ['-q', archive, ...files], { cwd: root, encoding: 'utf8' });
if (result.error) throw new Error('zip 명령이 필요합니다. macOS에는 기본 설치되어 있습니다.', { cause: result.error });
if (result.status !== 0) throw new Error(result.stderr || '패키지를 만들지 못했습니다.');
const digest = createHash('sha256').update(await readFile(archive)).digest('hex');
await writeFile(`${archive}.sha256`, `${digest}  sharflower-${manifest.version}.zip\n`);
console.log(`Chrome extension: ${archive}`);
console.log(`${files.length} files · ${(await stat(archive)).size.toLocaleString()} bytes`);
