import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export const STAND_IN_MARKER = 'truthboard:stand-in-session-provider';
// Strings that exist only in the stand-in module. Any one of them in production output is a leak, so deleting
// the marker comment alone cannot hide it. (The cookie name is deliberately absent: the shipped gate uses it.)
export const STAND_IN_MARKERS = [STAND_IN_MARKER, 'stand-in.truthboard.invalid', 'TRUTHBOARD_STAND_IN_PRIVATE_JWK'];

/**
 * Returns every file under `directory` containing any stand-in string. Unreadable files throw: never skipped.
 * Only the top-level `dev` directory (dev-server scratch, never shipped, rewritten while a dev server runs) and the
 * build cache are skipped; a directory with those names deeper in the tree is scanned like any other.
 */
export async function filesContainingMarker(directory, root = directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const hits = await Promise.all(entries.map(async (entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      const skipped = entry.name === 'cache' || (directory === root && entry.name === 'dev');
      return skipped ? [] : filesContainingMarker(fullPath, root);
    }
    const text = await readFile(fullPath, 'utf8');
    return STAND_IN_MARKERS.some((marker) => text.includes(marker)) ? [fullPath] : [];
  }));
  return hits.flat();
}
