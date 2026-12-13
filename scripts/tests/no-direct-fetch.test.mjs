import test from 'node:test';
import assert from 'node:assert/strict';
import { ESLint } from 'eslint';

test('no-direct-fetch rejects network globals and module imports outside packages/egress', async () => {
  const eslint = new ESLint({ overrideConfigFile: 'eslint.config.mjs' });
  const violations = [
    'fetch("https://example.com")',
    'new XMLHttpRequest()',
    'new WebSocket("wss://example.com")',
    'new EventSource("https://example.com/events")',
    'new WebTransport("https://example.com")',
    'navigator.sendBeacon("https://example.com", data)',
    'const request = fetch;',
    'const request = globalThis.fetch;',
    'const { fetch } = globalThis;',
    'const { [globalName]: request } = globalThis;',
    'const request = module["require"]("node:https");',
    'process.getBuiltinModule("node:https");',
    'const builtin = process.getBuiltinModule; builtin("node:https");',
    'const { getBuiltinModule: builtin } = process;',
    'const request = window[globalName];',
    'window.fetch("https://example.com")',
    'globalThis["fetch"]("https://example.com")',
    'const { fetch: makeRequest } = globalThis;',
    'import "http"',
    'import "node:https"',
    'import("node:http2")',
    'require("node:net")',
    'eval(code)',
    'globalThis.eval(code)',
    'new Function(code)',
    'new globalThis["Function"](code)',
    'require(modulePath)',
    'const load = require; load("node:https");',
    'module.require(modulePath)',
    'import { createRequire } from "node:module"; const load = createRequire(import.meta.url); load(modulePath);',
    'import(modulePath)',
    'const x = require("dns/promises")',
    'import("undici")',
    'import "node-fetch"',
    'import "axios"',
    'import "got"',
  ];
  for (const code of violations) {
    const [result] = await eslint.lintText(code, { filePath: 'apps/web/probe.ts' });
    assert.ok(result.errorCount > 0, `expected rejection for: ${code}`);
  }
  for (const moduleName of ['http', 'https', 'http2', 'net', 'tls', 'dns', 'dgram', 'undici', 'node-fetch', 'axios', 'got', 'ky', 'cross-fetch', 'superagent', 'child_process', 'cluster', 'vm']) {
    for (const code of [`import '${moduleName}'`, `import('node:${moduleName}')`, `require('${moduleName}')`]) {
      const [result] = await eslint.lintText(code, { filePath: 'apps/web/probe.ts' });
      assert.ok(result.errorCount > 0, `expected rejection for: ${code}`);
    }
  }

  const allowed = [
    'const phrase: string = "fetch is restricted";',
    'const record = { fetch: "a field name" };',
    'const locallyDefined = (networkClient: string) => networkClient;',
  ];
  for (const code of allowed) {
    const [result] = await eslint.lintText(code, { filePath: 'apps/web/probe.ts' });
    assert.equal(result.errorCount, 0, `unexpected rejection for: ${code}`);
  }
  const [egressResult] = await eslint.lintText('fetch("https://example.com")', { filePath: 'packages/egress/probe.ts' });
  assert.ok(egressResult.errorCount > 0, 'the boundary applies to other files in the egress package');
  assert.equal(await eslint.isPathIgnored('packages/egress/src/index.ts'), false, 'the package entry point remains linted');
});

test('only judgment may import the TypeSafe SDK', async () => {
  const eslint = new ESLint({ overrideConfigFile: 'eslint.config.mjs' });
  for (const code of [
    'import "@typesafe-ai/sdk"',
    'require("@typesafe-ai/sdk")',
    'import("@typesafe-ai/sdk")',
    'export * from "@typesafe-ai/sdk"',
  ]) {
    const [outside] = await eslint.lintText(code, { filePath: 'apps/web/probe.ts' });
    const [inside] = await eslint.lintText(code, { filePath: 'packages/judgment/probe.ts' });
    assert.ok(outside.messages.some(message => message.ruleId === 'boundary/no-direct-egress'), code);
    assert.equal(inside.errorCount, 0, code);
    const [egress] = await eslint.lintText(code, { filePath: 'packages/egress/src/egress.ts' });
    assert.ok(egress.errorCount > 0, code);
  }
});
