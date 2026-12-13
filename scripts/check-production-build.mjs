import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { filesContainingMarker } from './stand-in-marker.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(repo, 'apps/web/.next');

const leaks = await filesContainingMarker(output).catch((error) => {
  throw new Error(`Production output is missing at ${output}; run npm run build first`, { cause: error });
});
assert.deepEqual(leaks, [], 'stand-in session provider leaked into production output');
console.log('production build contains no stand-in session provider marker');
