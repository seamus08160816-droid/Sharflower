import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp } from './app.js';

const directory = resolve(process.env.SHARFLOWER_DATA_DIR || '.data');
mkdirSync(directory, { recursive: true });
const app = createApp({ database: resolve(directory, 'sharflower.sqlite'),
  extensionIds: (process.env.SHARFLOWER_EXTENSION_IDS || '').split(',').filter(Boolean) });
const host = process.env.SHARFLOWER_HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4317);
app.server.listen(port, host, () => console.log(`Sharflower: http://${host}:${port}\n화면 미리보기: http://${host}:${port}/preview`));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await app.close(); process.exit(0); });
