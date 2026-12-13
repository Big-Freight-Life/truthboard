const networkGlobals = new Set(["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "WebTransport", "getBuiltinModule", "eval", "Function"]);
const networkModules = new Set([
  "http", "https", "http2", "net", "tls", "dns", "dgram", "undici",
  "node-fetch", "axios", "got", "ky", "cross-fetch", "isomorphic-fetch",
  "superagent", "request", "needle", "ofetch", "wretch",
  "child_process", "cluster", "vm",
]);

function moduleName(node) {
  if (node?.type === "Literal" && typeof node.value === "string") return node.value;
  if (node?.type === "StringLiteral") return node.value;
  return null;
}

function blockedModule(value) {
  if (!value) return false;
  const name = value.startsWith("node:") ? value.slice(5) : value;
  return [...networkModules].some((module) => name === module || name.startsWith(`${module}/`));
}

function isPropertyName(node) {
  const parent = node.parent;
  if (parent?.type === "MemberExpression" && parent.property === node && !parent.computed) return true;
  if (parent?.type === "Property" && parent.key === node && !parent.computed && !parent.shorthand) return true;
  if ((parent?.type === "MethodDefinition" || parent?.type === "PropertyDefinition") && parent.key === node && !parent.computed) return true;
  if ((parent?.type === "ImportSpecifier" || parent?.type === "ExportSpecifier") && parent.imported === node) return true;
  return false;
}

export default {
  meta: {
    type: "problem",
    docs: { description: "require outbound network access to go through packages/egress" },
    schema: [{ enum: ["sdk-only"] }],
    messages: {
      global: "{{name}} is restricted to packages/egress.",
      module: "Importing {{name}} is restricted to packages/egress.",
      dynamic: "A dynamic module request cannot be verified outside packages/egress.",
      globalDynamic: "Computed access to a network global cannot be verified outside packages/egress.",
    },
  },
  create(context) {
    const sdkOnly = context.options[0] === "sdk-only";
    const createdRequireNames = new Set();
    const reportModule = (node, value) => {
      if ((!sdkOnly && blockedModule(value)) || (/(?:^|\/)@typesafe-ai\/sdk(?:\/|$)/.test(value ?? "") &&
        !context.physicalFilename.replaceAll("\\", "/").startsWith(context.cwd.replaceAll("\\", "/") + "/packages/judgment/"))) context.report({ node, messageId: "module", data: { name: value } });
    };
    return {
      Identifier(node) {
        if (sdkOnly) return;
        if (node.name === "require") {
          const parent = node.parent;
          const binding = (parent?.type === "VariableDeclarator" && parent.id === node) ||
            ((parent?.type === "FunctionDeclaration" || parent?.type === "FunctionExpression" || parent?.type === "ArrowFunctionExpression") && parent.params.includes(node));
          const directCall = parent?.type === "CallExpression" && parent.callee === node;
          if (!binding && !directCall && !isPropertyName(node)) context.report({ node, messageId: "dynamic" });
          return;
        }
        if (node.name === "createRequire") {
          // The vendored screenshot tool uses createRequire to resolve Playwright.
          // Calls through its `require` binding are still checked at the call site.
          return;
        }
        if (!networkGlobals.has(node.name) || isPropertyName(node)) return;
        context.report({ node, messageId: "global", data: { name: node.name } });
      },
      VariableDeclarator(node) {
        if (node.id.type === "Identifier" && node.init?.type === "CallExpression" &&
          node.init.callee.type === "Identifier" && node.init.callee.name === "createRequire") {
          createdRequireNames.add(node.id.name);
        }
      },
      Property(node) {
        if (sdkOnly) return;
        if (node.parent.type === "ObjectPattern") {
          if (node.computed && node.key.type !== "Literal") {
            context.report({ node, messageId: "globalDynamic" });
          } else if ((node.key.type === "Identifier" || node.key.type === "Literal") && (networkGlobals.has(String(node.key.type === "Identifier" ? node.key.name : node.key.value)) || String(node.key.type === "Identifier" ? node.key.name : node.key.value) === "require")) {
            const name = String(node.key.type === "Identifier" ? node.key.name : node.key.value);
            context.report({ node: node.key, messageId: name === "require" ? "dynamic" : "global", data: { name } });
          }
        }
      },
      MemberExpression(node) {
        if (sdkOnly) return;
        if (node.computed && node.property.type !== "Literal" && node.object.type === "Identifier" && ["globalThis", "window", "navigator", "process"].includes(node.object.name)) {
          context.report({ node, messageId: "globalDynamic" });
          return;
        }
        const name = node.computed && node.property.type === "Literal" ? String(node.property.value) : node.property.type === "Identifier" ? node.property.name : "";
        if (networkGlobals.has(name)) context.report({ node: node.property, messageId: "global", data: { name } });
        if (name === "sendBeacon" || name === "getBuiltinModule") {
          context.report({ node: node.property, messageId: "global", data: { name } });
        }
        if (node.object.type === "Identifier" && node.object.name === "module" && name === "require") {
          context.report({ node: node.property, messageId: "dynamic" });
        }
      },
      TSExternalModuleReference(node) { reportModule(node, moduleName(node.expression)); },
      ImportDeclaration(node) { reportModule(node.source, moduleName(node.source)); },
      ExportNamedDeclaration(node) { if (node.source) reportModule(node.source, moduleName(node.source)); },
      ExportAllDeclaration(node) { reportModule(node.source, moduleName(node.source)); },
      ImportExpression(node) {
        const value = moduleName(node.source);
        if (value === null && !sdkOnly) context.report({ node, messageId: "dynamic" });
        else reportModule(node.source, value);
      },
      CallExpression(node) {
        const directRequire = node.callee.type === "Identifier" &&
          (node.callee.name === "require" || createdRequireNames.has(node.callee.name));
        const processBuiltinLoader = node.callee.type === "MemberExpression" &&
          node.callee.object.type === "Identifier" && node.callee.object.name === "process" &&
          ((node.callee.property.type === "Identifier" && node.callee.property.name === "getBuiltinModule") ||
            (node.callee.property.type === "Literal" && node.callee.property.value === "getBuiltinModule"));
        const memberRequire = node.callee.type === "MemberExpression" &&
          ((node.callee.property.type === "Identifier" && node.callee.property.name === "require") ||
            (node.callee.property.type === "Literal" && node.callee.property.value === "require"));
        if (processBuiltinLoader && !sdkOnly) {
          context.report({ node, messageId: "dynamic" });
        } else if (directRequire || memberRequire) {
          const value = moduleName(node.arguments[0]);
          if (value === null && !sdkOnly) context.report({ node, messageId: "dynamic" });
          else reportModule(node, value);
        }
      },
    };
  },
};
