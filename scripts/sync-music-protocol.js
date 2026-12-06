import { readFile, writeFile } from 'node:fs/promises';
const source = await readFile(new URL('../extension/music-protocol.js', import.meta.url));
await writeFile(new URL('../hosting/sharflower-api/worker/music.js', import.meta.url), source);
