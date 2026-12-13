/**
 * "Clerk last" (spec 14.9, build plan ID1): authorization and every domain folder work on generic identity claims and
 * never import or name the identity provider. Everything provider-specific lives in convex/identity/ behind the identity
 * adapter. This check scans convex/ outside convex/identity/ (and Convex's generated code) for any mention of the
 * provider or its webhook library, in imports, identifiers, strings and comments alike: a plain text match is the
 * strictest form and cannot be dodged by how an import is written.
 */
const PROVIDER_PATTERN = /clerk|svix/i;

const isExempt = (file) => file.startsWith('convex/identity/') || file.startsWith('convex/_generated/');

export function findProviderReferences(sources) {
  const violations = [];
  for (const { file, text } of sources) {
    const normalized = file.replaceAll('\\', '/');
    if (isExempt(normalized)) continue;
    const lines = text.split('\n');
    for (const [index, line] of lines.entries()) {
      if (PROVIDER_PATTERN.test(line)) {
        violations.push({ file: normalized, line: index + 1, rule: 'identity provider named outside convex/identity' });
        break;
      }
    }
  }
  return violations;
}
