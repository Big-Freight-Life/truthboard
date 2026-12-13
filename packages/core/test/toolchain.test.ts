import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const here = (rel: string) => new URL(rel, import.meta.url);
const read = (rel: string) => readFileSync(here(rel), "utf8");
const EXACT = /^\d+\.\d+\.\d+$/;
const SECTIONS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const;

type Manifest = Partial<Record<(typeof SECTIONS)[number], Record<string, string>>>;

/** Every dependency, in any section, whose version is not an exact x.y.z. */
function unpinned(m: Manifest): string[] {
  return SECTIONS.flatMap((section) =>
    Object.entries(m[section] ?? {})
      .filter(([, version]) => !EXACT.test(version))
      .map(([name, version]) => `${section}:${name}@${version}`),
  );
}

/** Names listed in more than one dependency section, which would let one entry hide another. */
function duplicates(m: Manifest): string[] {
  const seen = new Map<string, number>();
  for (const section of SECTIONS) for (const name of Object.keys(m[section] ?? {})) seen.set(name, (seen.get(name) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([name]) => name);
}

function workspaceManifests(): { path: string; json: Manifest }[] {
  const out = [{ path: "package.json", json: JSON.parse(read("../../../package.json")) as Manifest }];
  for (const [parent, relativeRoot] of [["apps", "../../../apps"], ["packages", "../.."]] as const) {
    for (const dir of readdirSync(here(relativeRoot))) {
      const manifestPath = `${relativeRoot}/${dir}/package.json`;
      if (existsSync(here(manifestPath))) {
        out.push({ path: `${parent}/${dir}/package.json`, json: JSON.parse(read(manifestPath)) as Manifest });
      }
    }
  }
  return out;
}

describe("the pin checker itself", () => {
  it("accepts exact versions in every section", () => {
    expect(unpinned({ dependencies: { a: "1.2.3" }, devDependencies: { b: "10.0.0" }, optionalDependencies: { c: "0.0.1" }, peerDependencies: { d: "2.0.0" } })).toEqual([]);
  });
  it("rejects a range in each section on its own", () => {
    for (const section of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const) {
      expect(unpinned({ [section]: { x: "^1.2.3" } }), section).toEqual([`${section}:x@^1.2.3`]);
    }
  });
  it("rejects every kind of non-exact specifier", () => {
    for (const v of ["^1.0.0", "~1.0.0", ">=1.0.0", "1.x", "1", "1.2", "*", "latest", "next", "workspace:*", "file:../x", "npm:y@1.0.0", "1.2.3-beta.1", "git+https://x/y.git", ""]) {
      expect(unpinned({ dependencies: { x: v } }), v).toHaveLength(1);
    }
  });
  it("finds a name listed in two sections", () => {
    expect(duplicates({ dependencies: { a: "1.0.0" }, devDependencies: { a: "1.0.0", b: "1.0.0" } })).toEqual(["a"]);
    expect(duplicates({ dependencies: { a: "1.0.0" }, devDependencies: { b: "1.0.0" } })).toEqual([]);
  });
});

describe("toolchain", () => {
  const nvmrc = read("../../../.nvmrc").trim();
  const root = JSON.parse(read("../../../package.json"));
  const core = JSON.parse(read("../package.json"));

  it("checks exactly the dependency sections a package manager installs", () => {
    expect([...SECTIONS]).toEqual(["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]);
  });

  it("finds the root manifest and every workspace manifest", () => {
    const paths = workspaceManifests().map((m) => m.path);
    expect(paths).toContain("package.json");
    expect(paths).toContain("packages/core/package.json");
    expect(paths).toContain("apps/web/package.json");
  });

  it("pins every dependency in every manifest to an exact version, with no duplicates", () => {
    let total = 0;
    for (const { path, json } of workspaceManifests()) {
      expect(unpinned(json), path).toEqual([]);
      expect(duplicates(json), path).toEqual([]);
      total += SECTIONS.reduce((n, s) => n + Object.keys(json[s] ?? {}).length, 0);
    }
    expect(total).toBeGreaterThan(0);
  });

  it("pins Node and npm to exact, mutually consistent versions", () => {
    expect(nvmrc).toMatch(EXACT);
    expect(root.engines.node).toBe(nvmrc);
    expect(root.engines.npm).toMatch(EXACT);
    expect(root.packageManager).toBe(`npm@${root.engines.npm}`);
  });

  it("aligns @types/node with the pinned Node major", () => {
    const nodeMajor = nvmrc.split(".")[0];
    expect(core.devDependencies["@types/node"].split(".")[0]).toBe(nodeMajor);
  });

  it.skipIf(!process.env.CI)("runs on exactly the pinned Node version in CI", () => {
    expect(process.versions.node).toBe(nvmrc);
  });
});
