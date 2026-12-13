// Reads a GitHub combined-status response on stdin and prints "context<TAB>state" for each status that is attached to
// exactly the given commit. A response for another commit, or a status whose record points at another commit, yields nothing,
// so it can never satisfy a gate. Usage: gh api .../commits/<sha>/status | node status-lines.mjs <sha>
import { readFileSync } from 'node:fs';

const sha = process.argv[2];
if (!/^[0-9a-f]{40}$/.test(sha ?? '')) { console.error('status-lines: need a full 40-char sha'); process.exit(2); }
let body;
try { body = JSON.parse(readFileSync(0, 'utf8')); } catch { console.error('status-lines: response is not JSON'); process.exit(2); }
if (body?.sha !== sha || !Array.isArray(body.statuses)) process.exit(0);
for (const s of body.statuses) {
  if (typeof s?.context !== 'string' || typeof s?.state !== 'string' || typeof s?.url !== 'string') continue;
  if (!s.url.endsWith(`/statuses/${sha}`)) continue;
  console.log(`${s.context}\t${s.state}`);
}
