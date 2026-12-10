// Protocol fixture for Chrome integration tests on macOS/Linux. This is not atelier.exe.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url));
const stateFile = join(root, 'state.json'), callsFile = join(root, 'calls.jsonl');
const fixture = name => JSON.parse(readFileSync(join(root, name + '.json'), 'utf8')).data;
const capabilities = fixture('status').capabilities;
let buffer = Buffer.alloc(0);
function reply(response) {
  const body = Buffer.from(JSON.stringify(response)); if (body.length > 262144) process.exit(1);
  const header = Buffer.alloc(4); header.writeUInt32LE(body.length); process.stdout.write(Buffer.concat([header, body]));
}
function handle(request) {
  const { id, command } = request; const state = JSON.parse(readFileSync(stateFile, 'utf8'));
  if (state.disconnect) process.exit(0);
  appendFileSync(callsFile, JSON.stringify({ command, session: request.session, action: request.action }) + '\n');
  if (command === 'status') return { id, ok: true, data: { protocol: 1, provider: 'atelier', appVersion: '0.9.14', running: state.running !== false, session: state.running === false ? null : state.session, pollIntervalMs: 1000, capabilities } };
  const error = (code, message) => ({ id, ok: false, error: { code, message } });
  if (state.running === false) return error('not_running', 'Fixture app is not running');
  if (request.session !== state.session) return error('stale_session', 'Fixture session changed');
  if (command === 'read') return { id, ok: true, data: { ...state, sampledAt: Date.now(), running: undefined, disconnect: undefined } };
  if (command === 'focus') return { id, ok: true, data: { focused: true } };
  if (command === 'control' && ['play','pause','next','previous'].includes(request.action)) {
    state.state = request.action === 'pause' ? 'paused' : 'playing'; state.revision++;
    writeFileSync(stateFile, JSON.stringify(state));
    return { id, ok: true, data: { state: state.state, session: state.session, positionMs: state.positionMs } };
  }
  return error('unsupported_command', 'Unsupported fixture command');
}
process.stdin.on('data', chunk => {
  buffer = Buffer.concat([buffer, chunk]);
  while (buffer.length >= 4) {
    const size = buffer.readUInt32LE(0); if (!size || size > 65536) process.exit(1);
    if (buffer.length < size + 4) break;
    const body = buffer.subarray(4, size + 4); buffer = buffer.subarray(size + 4);
    try { reply(handle(JSON.parse(body.toString('utf8')))); } catch { process.exit(1); }
  }
});
