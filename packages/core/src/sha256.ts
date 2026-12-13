import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

/**
 * SHA-256 of UTF-8 text as lowercase hex. Pure JavaScript with no Node built-ins, so core runs in the Convex default
 * runtime (which has no `node:crypto`) as well as in Node. A test pins it to Node's output.
 */
export function sha256Hex(text: string): string {
  return bytesToHex(sha256(utf8ToBytes(text)));
}
