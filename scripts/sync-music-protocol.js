import { readFile, writeFile } from 'node:fs/promises';
const source = await readFile(new URL('../extension/music-protocol.js', import.meta.url));
await writeFile(new URL('../hosting/sharflower-api/worker/music.js', import.meta.url), source);

await writeFile(new URL('../hosting/sharflower-api/worker/reactions.js', import.meta.url), await readFile(new URL('../server/reactions.js', import.meta.url)));

await writeFile(new URL('../hosting/sharflower-api/worker/rooms.js', import.meta.url), await readFile(new URL('../server/rooms.js', import.meta.url)));

await writeFile(new URL('../hosting/sharflower-api/worker/timing.js', import.meta.url), await readFile(new URL('../extension/playback-timing.js', import.meta.url)));
