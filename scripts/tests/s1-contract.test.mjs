import test from 'node:test';
import assert from 'node:assert/strict';

test('no-direct-fetch rule rejects outbound requests outside packages/egress', async () => {
  const { ESLint } = await import('eslint');
  const eslint = new ESLint({ overrideConfigFile: 'eslint.config.mjs' });
  const [result] = await eslint.lintText('fetch("https://example.com")', { filePath: 'apps/web/probe.ts' });
  assert.ok(result.errorCount > 0);
});
