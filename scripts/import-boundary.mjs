import { readdir } from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';

/** (Z2) The rev 9 tables, by the slice that adds them. Exported for the boundary test. */
export const Z2_TABLES = Object.freeze([
  'incidents', 'subprocessorNotices', // IN1
  'policyVersions', 'policyAcceptances', 'gpcSignals', // RC1
  'ratingStates', 'aiPause', // CP1
  'questionSets', 'evaluationCases', 'judgmentConfig', // JM1
  'assistants', 'assistantVersions', 'assistantDrafts', 'assistantTests', 'agentSources', 'agentLimits', 'trendSources', 'assistantRuns', // AG1
  'notifications', 'notificationPrefs', 'companyMutes', 'companyEmail', 'companyBranding', // NT1
  'candidateRequests', // RQ1
  'dataRequests', 'companyDataQuestions', // DR1
  'supportTickets', // SP1
  'reports', 'excerptHolds', 'counterNotices', 'accountSuspensions', // RP1
  'securityPolicies', 'securityLog', 'companyExports', 'companyClosures', // AC1
  'humanRatings', // HR1
  'ownRequirementReviews', 'requirementLibrary', // OR1
  'writingStyles', // AG2 (company writing style)
  'userPrefs', // WS1
]);

export const PROTECTED = new Set([
  'companies', 'memberships', 'jobs', 'candidateSettings', 'blocks', 'revealGrants', 'eligibilityDecisions', 'auditLog', 'accessLog',
  // Z1 (rev 8): employer workflow tables. Some land with later slices; they are registered now so no slice can create
  // or read them outside convex/authz.
  'jobAccess', 'shares', 'comments', 'interviewRounds', 'interviewFeedback', 'jobRequests', 'companySettings', 'companyAudit', 'revealOks',
  'inviteLinks', 'inviteTallies', 'reportTimes', 'instanceSettings',
  // SC1: the migration record. Only convex/authz/migrations.ts writes it.
  'migrations',
  // RL1: rate-limit buckets (hashed keys). Only convex/authz/rateLimit.ts reads and writes them.
  'rateBuckets',
  // B1: reveals per company per Central day, for the safety limit. Only convex/authz/revealLimit.ts reads and writes it.
  'revealUsage',
  // JOB1: the job run record. Only convex/authz/jobs.ts reads and writes it (and the TEST-ONLY jobsSmoke.ts, locally).
  'scheduledRuns',
  // FS1: the orphan-file sweep's cursor. Only convex/authz/storageSweep.ts reads and writes it.
  'storageSweeps',
  // Z2 (rev 9): every table the rev 9 slices add for protected data. They land with their slices; registering them
  // now means each slice reads and writes them only through convex/authz and the operations Z2 adds.
  ...Z2_TABLES,
  // C4: the candidate's identity fields, consent history and name blocks.
  'candidateProfiles', 'consentHistory', 'nameBlocks',
  // J1: team invitations and the company's review history.
  'invitations', 'companyReviewNotes',
  // J2: published job versions.
  'jobVersions',
  // Q1: each job request's history (jobRequests is registered above, with Z1).
  'jobRequestHistory',
  // I1: the once-per-browser open record and the candidate's invite for a job (inviteLinks is Z1's).
  'inviteOpens', 'candidateInvites',
  // AC1: the mirror of each person's sign-in methods (for the company's security policy) and their account name.
  // (securityPolicies, securityLog, companyExports and companyClosures are Z2's; signInSessions is identity-owned.)
  'signInMethods', 'accountProfiles',
]);
const LOGS = new Set(['auditLog', 'accessLog']);
// (Z2) Rev 9 operator operations: named only in the contract, authorize and the guards, or as the `op` of an
// `operatorRead(ctx, { op: ... }, read)` call, whose reader must return branded operator payloads.
export const REV9_OPERATOR_OPS = Object.freeze(['instance.settings', 'operator.aiConfig', 'operator.agentConfig', 'operator.support', 'operator.reports', 'operator.dataRequests', 'operator.policies']);
const OPERATOR_OP_HOMES = new Set(['convex/authz/contract.ts', 'convex/authz/index.ts', 'convex/authz/guards.ts']);
// (Z2) The operator payload types and the test-only picker: named only where they are defined, so no reader can cast a
// row to a payload or build one from its own tables. operatorRead also refuses such a payload at runtime.
export const OPERATOR_PAYLOAD_NAMES = Object.freeze(['OperatorPayload', 'OperatorResult', 'pickOperatorFields']);
const OPERATOR_PAYLOAD_HOMES = new Set(['convex/authz/contract.ts', 'convex/authz/guards.ts']);
// (JM1) The simulated judge (core `@truthboard/core/simulated-judge`, kept out of the core index): named or imported
// only where the operator's evaluation set runs, so no judging path (T2) can answer with it in place of the real
// provider. Tests that call no server function are exempt, like other rules. `findSimulatedJudgeUse` covers apps/web
// and the other packages.
export const SIMULATED_JUDGE_NAMES = Object.freeze(['simulatedAnswer', 'runEvaluation']);
const SIMULATED_JUDGE_HOMES = new Set(['convex/authz/judgment.ts']);
const SIMULATED_JUDGE_MODULE = /(?:^|\/)simulated-judge(?:\.[jt]s)?$/;
const SIMULATED_JUDGE_TEXT = /\b(?:simulatedAnswer|runEvaluation|simulateAssistant|runAssistantTests)\b|simulated-(?:judge|assistant)/;
// (AG1) The simulated assistant (core `@truthboard/core/simulated-assistant`, also kept out of the core index): named
// or imported only where the Agent's test gate runs, so no recruiter or candidate path (AG2, C2) can answer with it in
// place of a real model. `findSimulatedJudgeUse` covers it outside convex too.
export const SIMULATED_ASSISTANT_NAMES = Object.freeze(['simulateAssistant', 'runAssistantTests']);
const SIMULATED_ASSISTANT_HOMES = new Set(['convex/authz/agent.ts']);
const SIMULATED_ASSISTANT_MODULE = /(?:^|\/)simulated-assistant(?:\.[jt]s)?$/;

/**
 * Files outside convex (apps/web, packages/*) that name or import the simulated judge or (AG1) the simulated
 * assistant. Only packages/core, where they live with their tests, may.
 */
export function findSimulatedJudgeUse(sources) {
  return sources
    .filter(({ file }) => !path.normalize(file).split(path.sep).join('/').startsWith('packages/core/'))
    .filter(({ text }) => SIMULATED_JUDGE_TEXT.test(text))
    .map(({ file }) => file);
}
// Tables owned by the candidate domain (convex/candidate): reachable only from there and from convex/authz.
export const CANDIDATE_OWNED = new Set(['sources', 'excerpts', 'receipts', 'uploadTickets', 'fileScans']);
// Tables owned by the identity adapter (convex/identity, ID1): reachable only from there and from convex/authz.
// (AC1) signInSessions is the session ledger: written by convex/identity, listed and ended for Your account by convex/authz.
export const IDENTITY_OWNED = new Set(['identities', 'webhookEvents', 'signInSessions']);
const CANDIDATE_VALIDATOR_TABLES = new Set([...CANDIDATE_OWNED, 'users', '_storage']);
const PUBLIC_BUILDERS = new Set(['query', 'mutation', 'action']);
const BY_ID_METHODS = new Set(['get', 'patch', 'replace', 'delete']);
const BUILDERS = new Set(['query', 'mutation', 'action', 'internalQuery', 'internalMutation', 'internalAction', 'httpAction']);
// Any module string naming the Convex server module, however it is written (relative depth, convex/server).
const SERVER_MODULE = /(?:_generated\/server|convex\/server)(?:\.[jt]s)?$/;
const LOG_MUTATIONS = new Set(['patch', 'replace', 'delete']);

const isLiteral = (node) => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);

const parse = (file, text) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

/** An import that cannot supply a runtime builder: `import type {...}` or only `type` specifiers. */
function isTypeOnlyImport(node) {
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  const bindings = clause.namedBindings;
  return !clause.name && bindings !== undefined && ts.isNamedImports(bindings) && bindings.elements.length > 0 && bindings.elements.every((el) => el.isTypeOnly);
}

/**
 * True when the file reaches the Convex server module in any runtime form: import (named, namespace, default,
 * side effect), re-export, dynamic import, require, or any other string naming the module. Such a file may define
 * functions, so it is production code. Purely type-only imports do not count.
 */
function reachesServerModule(source) {
  let found = false;
  const visit = (node) => {
    if (found) return;
    if (ts.isImportDeclaration(node) && isTypeOnlyImport(node)) return;
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && SERVER_MODULE.test(node.text)) found = true;
    else ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Conservative: a bare call to a builder name counts too, even if the import is missing or odd. */
function callsBuilder(source) {
  let found = false;
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && BUILDERS.has(node.expression.text)) found = true;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const isTestFile = (file) => /\.test(?:-helper)?\.ts$/.test(file);
const exempt = (file, source) =>
  file.includes('/_generated/') ||
  /convex\/(schema|test\.setup)\.ts$/.test(file) ||
  (isTestFile(file) && !reachesServerModule(source) && !callsBuilder(source));

/** `v.id("table")`: a validator naming a table, not a read of it. */
function isValidatorId(node) {
  const call = node.parent;
  return ts.isCallExpression(call) && call.arguments[0] === node &&
    ts.isPropertyAccessExpression(call.expression) && call.expression.name.text === 'id' &&
    ts.isIdentifier(call.expression.expression) && call.expression.expression.text === 'v';
}

/**
 * Rules for code under convex/, checked on the syntax tree:
 *  - outside convex/authz, the database handle may only appear as `<x>.db.query("table")` or
 *    `<x>.db.insert("table", ...)` with a direct string literal naming a non-protected table. Aliases,
 *    destructuring, element access, `.get/.patch/...`, `normalizeId`, and any computed, concatenated,
 *    asserted or templated table expression are rejected;
 *  - protected table names appear outside convex/authz only inside `v.id(...)` validators;
 *  - log table names appear only in convex/authz/logs.ts, which never patches, replaces or deletes.
 */
export function findViolations(sources) {
  const violations = [];
  for (const { file, text } of sources) {
    const normalized = file.replaceAll('\\', '/');
    const source = parse(normalized, text);
    if (exempt(normalized, source)) continue;
    const inAuthz = normalized.startsWith('convex/authz/');
    const inCandidate = normalized.startsWith('convex/candidate/');
    const inIdentity = normalized.startsWith('convex/identity/');
    const isLogs = normalized === 'convex/authz/logs.ts';
    const builderNames = inCandidate ? publicBuilderNames(source) : null;
    const reported = new Set();
    const report = (rule) => {
      if (!reported.has(rule)) { reported.add(rule); violations.push({ file: normalized, rule }); }
    };

    const visit = (node) => {
      if (isLiteral(node) && isValidatorId(node) && inCandidate && !CANDIDATE_VALIDATOR_TABLES.has(node.text)) {
        report('candidate domain names a table it does not own in v.id');
      }
      if (isLiteral(node) && !isValidatorId(node)) {
        if (!inAuthz && !inCandidate && CANDIDATE_OWNED.has(node.text)) report('candidate-owned table named outside convex/candidate and convex/authz');
        if (!inAuthz && !inIdentity && IDENTITY_OWNED.has(node.text)) report('identity-owned table named outside convex/identity and convex/authz');
        if (!inAuthz && PROTECTED.has(node.text)) report('protected table named outside convex/authz');
        if (!isLogs && LOGS.has(node.text)) report('log table named outside convex/authz/logs.ts');
        if (REV9_OPERATOR_OPS.includes(node.text) && !OPERATOR_OP_HOMES.has(normalized) && !isOperatorReadOp(node)) {
          report('rev 9 operator operation named outside operatorRead');
        }
      }
      // Identifiers, and string literals too: `g["pickOperatorFields"]`, `import { "OperatorPayload" as X }`.
      if ((ts.isIdentifier(node) || isLiteral(node)) && OPERATOR_PAYLOAD_NAMES.includes(node.text) && !OPERATOR_PAYLOAD_HOMES.has(normalized)) {
        report('operator payload type or picker named outside the contract and the guards');
      }
      const namesJudge = (ts.isIdentifier(node) || isLiteral(node)) && SIMULATED_JUDGE_NAMES.includes(node.text);
      const importsJudge = isLiteral(node) && SIMULATED_JUDGE_MODULE.test(node.text);
      if ((namesJudge || importsJudge) && !SIMULATED_JUDGE_HOMES.has(normalized)) {
        report('simulated judge named outside the evaluation set (convex/authz/judgment.ts)');
      }
      const namesAssistant = (ts.isIdentifier(node) || isLiteral(node)) && SIMULATED_ASSISTANT_NAMES.includes(node.text);
      const importsAssistant = isLiteral(node) && SIMULATED_ASSISTANT_MODULE.test(node.text);
      if ((namesAssistant || importsAssistant) && !SIMULATED_ASSISTANT_HOMES.has(normalized)) {
        report('simulated assistant named outside the Agent test gate (convex/authz/agent.ts)');
      }
      // File storage: only the candidate domain and authz may touch it, and nobody may mint a URL for a stored file until
      // the authorized serving path (grant plus per-file approval, isolated origin) exists. Both rules cover aliasing.
      const namesStorage = (ts.isPropertyAccessExpression(node) && node.name.text === 'storage') ||
        (ts.isElementAccessExpression(node) && isLiteral(node.argumentExpression) && node.argumentExpression.text === 'storage');
      if (namesStorage && !inAuthz && !inCandidate) report('file storage used outside convex/candidate and convex/authz');
      const namesGetUrl = (ts.isPropertyAccessExpression(node) && node.name.text === 'getUrl') ||
        (ts.isElementAccessExpression(node) && isLiteral(node.argumentExpression) && node.argumentExpression.text === 'getUrl');
      if (namesGetUrl) report('a url for a stored file is issued before the authorized serving path exists');
      if (!inAuthz) {
        const isDbAccess = ts.isPropertyAccessExpression(node) && node.name.text === 'db';
        if (isDbAccess && !isCheckableRead(node) && !(inCandidate && (isByIdCall(node) || isStorageMetadataRead(node)))) {
          report('database handle used in a form that cannot be checked outside convex/authz');
        }
        if (ts.isIdentifier(node) && node.text === 'db' && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)) {
          report('database handle aliased or destructured outside convex/authz');
        }
        if (ts.isElementAccessExpression(node) && isLiteral(node.argumentExpression) && node.argumentExpression.text === 'db') {
          report('database handle reached by element access outside convex/authz');
        }
      }
      if (inCandidate && ts.isCallExpression(node) && isPublicBuilderCall(node, builderNames) && !callsRequireCandidate(node)) {
        report('public candidate function does not call requireCandidate');
      }
      if (inCandidate && normalized !== CANDIDATE_VALIDATION_FILE && isNonNullValidationWrite(node, normalized === CANDIDATE_SCHEMA_FILE)) {
        report('receipt validation record written outside convex/candidate/validation.ts');
      }
      if (isLogs && ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && LOG_MUTATIONS.has(node.expression.name.text)) {
        report('log table updated or deleted');
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return violations;
}

/** `operatorRead(ctx, { op: "<literal>", ... }, read)`: the literal is the `op` of the call's second argument. */
function isOperatorReadOp(literal) {
  const property = literal.parent;
  if (!property || !ts.isPropertyAssignment(property) || property.initializer !== literal) return false;
  const name = ts.isIdentifier(property.name) || ts.isStringLiteral(property.name) ? property.name.text : null;
  const object = property.parent;
  const call = object?.parent;
  return name === 'op' && ts.isObjectLiteralExpression(object) && call !== undefined && ts.isCallExpression(call) &&
    ts.isIdentifier(call.expression) && call.expression.text === 'operatorRead' && call.arguments[1] === object;
}

/** `<x>.db.get(id)` and the other by-id calls, allowed in the candidate domain (ids can only name owned tables, see v.id). */
function isByIdCall(dbAccess) {
  const method = dbAccess.parent;
  return ts.isPropertyAccessExpression(method) && method.expression === dbAccess && BY_ID_METHODS.has(method.name.text) &&
    ts.isCallExpression(method.parent) && method.parent.expression === method;
}

/** `<x>.db.system.get("_storage", id)`: the only system-table read the candidate domain may make (file size and hash). */
function isStorageMetadataRead(dbAccess) {
  const system = dbAccess.parent;
  if (!ts.isPropertyAccessExpression(system) || system.expression !== dbAccess || system.name.text !== 'system') return false;
  const get = system.parent;
  if (!ts.isPropertyAccessExpression(get) || get.expression !== system || get.name.text !== 'get') return false;
  const call = get.parent;
  return ts.isCallExpression(call) && call.expression === get && call.arguments.length === 2 && isLiteral(call.arguments[0]) && call.arguments[0].text === '_storage';
}

const CANDIDATE_SCHEMA_FILE = 'convex/candidate/schema.ts';
const CANDIDATE_VALIDATION_FILE = 'convex/candidate/validation.ts';

/**
 * Local names that refer to a public Convex builder (query, mutation, action) in this file: the plain names, any
 * `import { query as q }` alias, and namespace imports (`import * as server`) whose `.query(...)` is a builder.
 * Every call is checked whether or not it is exported, so `export { x as y }` and default exports cannot hide one.
 */
function publicBuilderNames(source) {
  const names = new Set(PUBLIC_BUILDERS);
  const namespaces = new Set();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !SERVER_MODULE.test(statement.moduleSpecifier.text)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) if (PUBLIC_BUILDERS.has((element.propertyName ?? element.name).text)) names.add(element.name.text);
    }
  }
  return { names, namespaces };
}

function isPublicBuilderCall(call, { names, namespaces }) {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return names.has(callee.text);
  return ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && namespaces.has(callee.expression.text) && PUBLIC_BUILDERS.has(callee.name.text);
}

/** `validation: <anything but null>` or a shorthand `validation` in an object literal: a write of the trust record. */
function isNonNullValidationWrite(node, inSchemaFile) {
  if (ts.isShorthandPropertyAssignment(node)) return node.name.text === 'validation';
  if (!ts.isPropertyAssignment(node)) return false;
  const name = ts.isIdentifier(node.name) || ts.isStringLiteral(node.name) ? node.name.text : null;
  if (name !== 'validation') return false;
  // Clearing it, or forwarding an existing record read from a row (`row.validation`), creates nothing.
  const init = node.initializer;
  const isNull = init.kind === ts.SyntaxKind.NullKeyword;
  const isCopyOfExisting = ts.isPropertyAccessExpression(init) && init.name.text === 'validation';
  // In the candidate schema file only, a field definition (`validation: v.union(...)`) describes the column; a
  // validator is never a stored record. Elsewhere a call on something named `v` could still build a record.
  const isValidatorDefinition = inSchemaFile && ts.isCallExpression(init) && ts.isPropertyAccessExpression(init.expression) &&
    ts.isIdentifier(init.expression.expression) && init.expression.expression.text === 'v';
  return !isNull && !isCopyOfExisting && !isValidatorDefinition;
}

/** A real call to requireCandidate(...) anywhere inside the function definition; comments and strings do not count. */
function callsRequireCandidate(root) {
  let found = false;
  const visit = (node) => {
    if (found) return;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'requireCandidate') found = true;
    else ts.forEachChild(node, visit);
  };
  visit(root);
  return found;
}

/** `<x>.db.query("t")` / `<x>.db.insert("t", ...)` where "t" is a plain literal naming a non-protected table. */
function isCheckableRead(dbAccess) {
  const method = dbAccess.parent;
  if (!ts.isPropertyAccessExpression(method) || method.expression !== dbAccess) return false;
  if (method.name.text !== 'query' && method.name.text !== 'insert') return false;
  const call = method.parent;
  if (!ts.isCallExpression(call) || call.expression !== method) return false;
  const table = call.arguments[0];
  return table !== undefined && isLiteral(table) && !PROTECTED.has(table.text);
}

export async function convexFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : convexFiles(full);
    return /\.(ts|tsx|js|mjs)$/.test(entry.name) ? [full] : [];
  }));
  return nested.flat();
}

const SAFE_COMPONENT = /^[A-Za-z0-9_]+$/;

/**
 * Convex rejects a push if a deployed module path contains anything but letters, digits and underscores
 * ("Path component ... can only contain alphanumeric characters"), and `convex-test` cannot see that. A deployed module
 * is a file with exactly one dot in its name; test files, helpers and config files have more and are not checked, and
 * `_generated` is Convex's own.
 */
export function findBadModuleNames(paths) {
  const bad = [];
  for (const file of paths) {
    const parts = file.replaceAll('\\', '/').split('/');
    if (parts.includes('_generated') || parts.includes('node_modules')) continue;
    const name = parts[parts.length - 1];
    if (name.split('.').length !== 2) continue;
    const stem = name.split('.')[0];
    // Directories below the `convex` folder only: whatever sits above it (a checkout path, a home directory) is not deployed.
    const root = parts.indexOf('convex');
    const directories = parts.slice(root === -1 ? 0 : root + 1, -1);
    if (!SAFE_COMPONENT.test(stem) || directories.some((dir) => !SAFE_COMPONENT.test(dir))) bad.push(file);
  }
  return bad;
}

/**
 * (SC1) Every database query in convex/ reads through an index: a `.query(...)` call on the database handle must be
 * followed directly by `.withIndex(...)` or `.withSearchIndex(...)`, so no read is a full-table scan by accident.
 * "The database handle" is anything named `db`, `<x>.db`, `<x>["db"]`, or any variable assigned or destructured from
 * one in the same file. Generated code and test files that never reach a server module are not checked.
 */
export function findUnindexedQueries(sources) {
  return queryCalls(sources).filter((call) => !call.indexed).map(({ file, line }) => ({ file, line }));
}

/**
 * (SC1 follow-up) A read of a protected table (or of a table whose name is not a literal) must also be bounded: an index
 * range (`.withIndex(name, (q) => ...)` whose callback calls `.eq`, `.gt`, `.gte`, `.lt` or `.lte`), a search, or a limit
 * (`.take(n)` with a number literal of at most 1000, `.first`, `.unique`, `.paginate`). An intended full read carries a
 * `// full-read: <reason>` comment (a real comment, found from the parser's comment ranges, not text inside a string)
 * on the line of its `.query(` call; `listFullReads` lists them for review.
 */
export function findUnboundedReads(sources) {
  return queryCalls(sources)
    .filter((call) => call.protectedTable && !call.bounded && call.fullRead === null)
    .map(({ file, line }) => ({ file, line }));
}

/** Every `// full-read: <reason>` marker on a query line, with its table (null when not a literal). */
export function listFullReads(sources) {
  return queryCalls(sources)
    .filter((call) => call.fullRead !== null)
    .map(({ file, line, table, fullRead }) => ({ file, line, table, reason: fullRead }));
}

const LIMITS = new Set(['first', 'unique', 'paginate']);
const RANGE_METHODS = new Set(['eq', 'gt', 'gte', 'lt', 'lte']);
export const MAX_TAKE = 1000;
const FULL_READ = /^\/\/\s*full-read:\s*(\S.*?)\s*$/;

/**
 * `.withIndex(name, callback)` where the callback (an inline function) calls a range method on a chain that starts from
 * its own first parameter: `(q) => q.eq("a", 1).gt("b", 2)`. A range method on anything else does not count.
 */
function isIndexRange(args) {
  const callback = args[1];
  if (!callback || !(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))) return false;
  const param = callback.parameters[0]?.name;
  if (!param || !ts.isIdentifier(param)) return false;
  let found = false;
  const visit = (node) => {
    if (found) return;
    if (ts.isCallExpression(node) && RANGE_METHODS.has(calledMethod(node)) && chainRoot(node)?.text === param.text) found = true;
    else ts.forEachChild(node, visit);
  };
  visit(callback.body);
  return found;
}

/** The identifier a call chain starts from: `q` in `q.eq("a", 1).gt("b", 2)`; undefined for anything else. */
function chainRoot(node) {
  let current = node;
  for (;;) {
    if (ts.isCallExpression(current) || ts.isParenthesizedExpression(current) || ts.isNonNullExpression(current)) current = current.expression;
    else if (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)) current = current.expression;
    else return ts.isIdentifier(current) ? current : undefined;
  }
}

/** `.take(n)` with a number literal n of at most MAX_TAKE. */
function isSmallTake(args) {
  const count = args[0];
  return count !== undefined && ts.isNumericLiteral(count) && Number(count.text) <= MAX_TAKE;
}

/** Every `//` comment in the file, by line (0-based), from the parser's comment ranges: text in strings is not one. */
function lineComments(source) {
  const text = source.getFullText();
  const byLine = new Map();
  const add = (ranges) => {
    for (const range of ranges ?? []) {
      const { line } = source.getLineAndCharacterOfPosition(range.pos);
      byLine.set(line, [...(byLine.get(line) ?? []), text.slice(range.pos, range.end)]);
    }
  };
  const visit = (node) => {
    add(ts.getLeadingCommentRanges(text, node.getFullStart()));
    add(ts.getTrailingCommentRanges(text, node.getEnd()));
    for (const child of node.getChildren(source)) visit(child);
  };
  visit(source);
  return byLine;
}

function queryCalls(sources) {
  const calls = [];
  for (const { file, text } of sources) {
    const normalized = file.replaceAll('\\', '/');
    const source = parse(normalized, text);
    if (exempt(normalized, source)) continue;
    const aliases = dbAliases(source);
    const comments = lineComments(source);
    const visit = (node) => {
      if (isDbQueryCall(node, aliases)) {
        const chain = chainAfter(node);
        const first = chain[0];
        const indexed = first !== undefined && (first.method === 'withIndex' || first.method === 'withSearchIndex');
        const bounded = chain.some((link) =>
          (link.method === 'withIndex' && isIndexRange(link.args)) || link.method === 'withSearchIndex' ||
          (link.method === 'take' && isSmallTake(link.args)) || LIMITS.has(link.method));
        const argument = tableArgument(node);
        const table = argument !== undefined && isLiteral(argument) ? argument.text : null;
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
        const marker = (comments.get(line) ?? []).map((comment) => FULL_READ.exec(comment)).find(Boolean);
        calls.push({ file: normalized, line: line + 1, table, indexed, bounded, protectedTable: table === null || PROTECTED.has(table), fullRead: marker ? marker[1] : null });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return calls;
}

/** The methods called on a query, in order: `.withIndex(a, b).order(c).first()` gives withIndex/2, order/1, first/0. */
function chainAfter(call) {
  const chain = [];
  let current = call;
  for (;;) {
    const access = current.parent;
    if (!access || !ts.isPropertyAccessExpression(access) || access.expression !== current) break;
    const next = access.parent;
    if (!ts.isCallExpression(next) || next.expression !== access) break;
    chain.push({ method: access.name.text, args: next.arguments });
    current = next;
  }
  return chain;
}

/** Strips parentheses, casts and non-null assertions; looks into both sides of `?:`, `??` and `||`. */
function isDbExpression(node, aliases) {
  if (!node) return false;
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) || ts.isSatisfiesExpression?.(node)) {
    return isDbExpression(node.expression, aliases);
  }
  if (ts.isConditionalExpression(node)) return isDbExpression(node.whenTrue, aliases) || isDbExpression(node.whenFalse, aliases);
  if (ts.isBinaryExpression(node) && (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || node.operatorToken.kind === ts.SyntaxKind.BarBarToken)) {
    return isDbExpression(node.left, aliases) || isDbExpression(node.right, aliases);
  }
  if (ts.isIdentifier(node)) return aliases.has(node.text);
  if (ts.isPropertyAccessExpression(node)) return node.name.text === 'db';
  if (ts.isElementAccessExpression(node)) return isLiteral(node.argumentExpression) && node.argumentExpression.text === 'db';
  return false;
}

/**
 * Names that hold the database handle in this file: `db`, anything assigned (`const store = ctx.db`,
 * `store = ctx.db`) or destructured (`const { db: store } = ctx`, `({ db: store }) => ...`) from one, followed through
 * chains of aliases, and any parameter or variable typed as a database (`(store: DatabaseReader) => ...`).
 * Over-approximates on purpose: a name bound to the handle anywhere in the file counts everywhere.
 */
function dbAliases(source) {
  const aliases = new Set(['db']);
  let grew = true;
  while (grew) {
    grew = false;
    const add = (name) => {
      if (!aliases.has(name)) { aliases.add(name); grew = true; }
    };
    const visit = (node) => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && isDbExpression(node.initializer, aliases)) add(node.name.text);
      if ((ts.isParameter(node) || ts.isVariableDeclaration(node)) && ts.isIdentifier(node.name) && isDatabaseType(node.type)) add(node.name.text);
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(node.left) && isDbExpression(node.right, aliases)) {
        add(node.left.text);
      }
      if (ts.isBindingElement(node) && ts.isIdentifier(node.name)) {
        const property = node.propertyName ?? node.name;
        const key = ts.isIdentifier(property) || ts.isStringLiteral(property) ? property.text : null;
        if (key === 'db') add(node.name.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return aliases;
}

const DATABASE_TYPES = new Set(['DatabaseReader', 'DatabaseWriter', 'GenericDatabaseReader', 'GenericDatabaseWriter']);

/**
 * A type naming the database: `DatabaseReader`, `DatabaseWriter`, their Generic forms, qualified or in a union, and an
 * indexed access to `"db"` (`QueryCtx["db"]`). KNOWN GAP: a local alias (`type Reader = DatabaseReader`) is not followed;
 * a test pins it.
 */
function isDatabaseType(type) {
  if (!type) return false;
  if (ts.isIndexedAccessTypeNode(type)) {
    const index = type.indexType;
    return ts.isLiteralTypeNode(index) && ts.isStringLiteral(index.literal) && index.literal.text === 'db';
  }
  if (ts.isUnionTypeNode(type) || ts.isIntersectionTypeNode(type)) return type.types.some(isDatabaseType);
  if (ts.isParenthesizedTypeNode(type)) return isDatabaseType(type.type);
  if (!ts.isTypeReferenceNode(type)) return false;
  const name = ts.isQualifiedName(type.typeName) ? type.typeName.right.text : type.typeName.text;
  return DATABASE_TYPES.has(name);
}

const calledMethod = (call) => {
  const callee = call.expression;
  return ts.isPropertyAccessExpression(callee) ? callee.name.text
    : ts.isElementAccessExpression(callee) && isLiteral(callee.argumentExpression) ? callee.argumentExpression.text : null;
};

/**
 * `<handle>.query(...)`, `<handle>["query"](...)`, or the table-scoped form `<handle>.table("t").query()`, where the
 * handle is the database by `isDbExpression`.
 */
function isDbQueryCall(node, aliases) {
  if (!ts.isCallExpression(node) || calledMethod(node) !== 'query') return false;
  const target = node.expression.expression;
  if (isDbExpression(target, aliases)) return true;
  return ts.isCallExpression(target) && calledMethod(target) === 'table' && isDbExpression(target.expression.expression, aliases);
}

/** The table argument: `query("t")`, or `table("t")` for the table-scoped form. */
function tableArgument(call) {
  const target = call.expression.expression;
  if (ts.isCallExpression(target) && calledMethod(target) === 'table') return target.arguments[0];
  return call.arguments[0];
}
