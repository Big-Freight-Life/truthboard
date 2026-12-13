import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../src/sha256";

const samples = [
  "",
  "a",
  "abc",
  "The quick brown fox jumps over the lazy dog",
  "x".repeat(55),
  "x".repeat(56),
  "x".repeat(64),
  "x".repeat(1000),
  "naïve café — 日本語 🚀",
  "line1\nline2\r\nline3",
  JSON.stringify(["seed", "candidate-1"]),
  JSON.stringify("a claim with \"quotes\" and \\ slashes"),
  "\u0000\u0001￿",
];

describe("sha256Hex", () => {
  it("matches Node's SHA-256 for every sample, including multi-byte text and block boundaries", () => {
    for (const text of samples) expect(sha256Hex(text), JSON.stringify(text.slice(0, 20))).toBe(createHash("sha256").update(text).digest("hex"));
  });

  it("matches the published test vector for 'abc'", () => {
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("returns 64 lowercase hex characters and differs for different input", () => {
    expect(sha256Hex("a")).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256Hex("a")).not.toBe(sha256Hex("b"));
  });

  it("no core source file imports a Node built-in, so every function runs in the Convex default runtime", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const dir = new URL("../src/", import.meta.url);
    const files = readdirSync(dir).filter((name) => name.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(5);
    for (const name of files) {
      const imports = readFileSync(new URL(name, dir), "utf8").split("\n").filter((line) => /^\s*(import|export)\b.*\bfrom\s+["']/.test(line) || /\brequire\(|\bimport\(/.test(line));
      for (const line of imports) expect(line, name).not.toMatch(/["'](node:[^"']*|(crypto|fs|path|os|util|buffer|stream|http|https|net|tls|dns|child_process|vm|zlib)(\/[^"']*)?)["']/);
    }
  });
});
