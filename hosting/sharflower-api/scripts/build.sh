#!/usr/bin/env bash
set -euo pipefail

project_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
dist_root="$project_root/dist"

rm -rf "$dist_root"
mkdir -p "$dist_root/server" "$dist_root/.openai"
node --input-type=module - "$project_root" <<'JS'
import { readFile, writeFile } from 'node:fs/promises';
const root = process.argv[2];
const protocol = (await readFile(`${root}/worker/music.js`, 'utf8')).replace(/\bexport /g, '');
const reactions = (await readFile(`${root}/worker/reactions.js`, 'utf8')).replace(/\bexport /g, '');
const worker = (await readFile(`${root}/worker/index.js`, 'utf8')).replace("import { musicItem, safeImage } from './music.js';", '').replace("import { reactionRoute } from './reactions.js';", '');
await writeFile(`${root}/dist/server/index.js`, `${protocol}\n${reactions}\n${worker}`);
JS
cp "$project_root/.openai/hosting.json" "$dist_root/.openai/hosting.json"

echo "Built $dist_root"
