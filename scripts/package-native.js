import { mkdir, mkdtemp, cp, rm, readFile, writeFile } from 'node:fs/promises';
import { resolve, join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
if (process.platform !== 'darwin') throw new Error('macOS의 Swift 도구가 필요합니다.');
const version = JSON.parse(await readFile('package.json')).version;
const destination = resolve(`dist/sharflower-apple-music-${version}-macos`);
// Build outside synced Desktop folders: file providers may attach FinderInfo after signing.
const temporary = await mkdtemp(join(tmpdir(), 'sharflower-native-build-')), root = join(temporary, basename(destination));
function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || `${command} failed`);
}
try {
  const contents = `${root}/Sharflower Music Bridge.app/Contents`, executable = `${contents}/MacOS/sharflower-music-host`;
  await mkdir(`${contents}/MacOS`, { recursive: true });
  for (const arch of ['arm64', 'x86_64']) run('xcrun', ['swiftc', '-O', '-target', `${arch}-apple-macosx14.0`,
    '-module-cache-path', resolve('dist/swift-cache'), 'native/apple-music/Host.swift', '-o', `${root}/host-${arch}`]);
  run('lipo', ['-create', `${root}/host-arm64`, `${root}/host-x86_64`, '-output', executable]);
  await Promise.all(['arm64', 'x86_64'].map(arch => rm(`${root}/host-${arch}`)));
  await cp('native/apple-music/Info.plist', `${contents}/Info.plist`);
  run('xattr', ['-cr', `${root}/Sharflower Music Bridge.app`]);
  run('codesign', ['--force', '--sign', '-', '--options', 'runtime', '--entitlements', 'native/apple-music/entitlements.plist', `${root}/Sharflower Music Bridge.app`]);
  run('codesign', ['--verify', '--deep', '--strict', `${root}/Sharflower Music Bridge.app`]);
  for (const file of ['install.command', 'uninstall.command', 'README.md']) await cp(`native/apple-music/${file}`, `${root}/${file}`);
  const archive = `${destination}.zip`, tempArchive = `${root}.zip`;
  run('ditto', ['-c', '-k', '--keepParent', '--norsrc', root, tempArchive]);
  await mkdir('dist', { recursive: true }); await cp(tempArchive, archive);
  const digest = createHash('sha256').update(await readFile(archive)).digest('hex');
  await writeFile(`${archive}.sha256`, `${digest}  ${basename(archive)}\n`);
  await rm(destination, { recursive: true, force: true }); await cp(root, destination, { recursive: true });
  console.log(`Apple Music companion: ${archive}`);
} finally { await rm(temporary, { recursive: true, force: true }); }
