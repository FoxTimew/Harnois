import ts from "typescript";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, posix } from "node:path";

export const publicGuardExceptions = {
  "src/app/api/health/route.ts": { GET: "liveness" },
  "src/app/api/auth/[...all]/route.ts": {
    GET: "handleAuthRequest",
    POST: "handleAuthRequest",
  },
  "src/app/api/invitations/prepare/route.ts": { POST: "prepareInvitation" },
} as const;
export const guardedWrappers = {
  "@/server/auth/mfa-http": ["handleMfaRequest"],
  "@/server/tickets/http": ["ticketRead", "ticketMutation"],
} as const;
const methods = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
]);
const exported = (node: ts.Node) =>
  ts.canHaveModifiers(node) &&
  ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
function children(node: ts.Node, visit: (node: ts.Node) => void) {
  ts.forEachChild(node, visit);
}
export function readGuardSources(root = process.cwd()) {
  const sources = new Map<string, string>();
  function walk(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "generated") continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.[cm]?tsx?$/.test(entry.name))
        sources.set(
          relative(root, path).replaceAll("\\", "/"),
          readFileSync(path, "utf8"),
        );
    }
  }
  walk(join(root, "src"));
  return sources;
}
/** Structural regression check, not a proof of runtime access control. Runtime refusal tests remain mandatory. */
export function checkAuthGuards(sources: Map<string, string>) {
  const errors: string[] = [],
    checked: string[] = [],
    exceptions: string[] = [];
  const parsed = new Map(
    [...sources].map(([file, source]) => [
      file,
      ts.createSourceFile(
        file,
        source,
        ts.ScriptTarget.Latest,
        true,
        file.endsWith("tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      ),
    ]),
  );
  function inspect(file: string, names?: readonly string[], wrapper = false) {
    const source = parsed.get(file);
    if (!source) {
      errors.push(`${file}: missing reviewed wrapper`);
      return;
    }
    const imports = new Map<string, { module: string; name: string }>(),
      functions = new Map<string, ts.Node>();
    const actions = source.statements.some(
      (s) =>
        ts.isExpressionStatement(s) &&
        ts.isStringLiteral(s.expression) &&
        s.expression.text === "use server",
    );
    const exports: string[] = [];
    for (const statement of source.statements) {
      if (
        ts.isImportDeclaration(statement) &&
        ts.isStringLiteral(statement.moduleSpecifier)
      ) {
        const bindings = statement.importClause?.namedBindings;
        const module = statement.moduleSpecifier.text.startsWith(".")
          ? posix
              .normalize(
                posix.join(posix.dirname(file), statement.moduleSpecifier.text),
              )
              .replace(/^src\//, "@/")
          : statement.moduleSpecifier.text;
        if (bindings && ts.isNamedImports(bindings))
          for (const item of bindings.elements)
            imports.set(item.name.text, {
              module,
              name: item.propertyName?.text ?? item.name.text,
            });
      }
      if (ts.isFunctionDeclaration(statement) && statement.name) {
        functions.set(statement.name.text, statement);
        if (exported(statement)) exports.push(statement.name.text);
      }
      if (ts.isVariableStatement(statement))
        for (const declaration of statement.declarationList.declarations)
          if (ts.isIdentifier(declaration.name) && declaration.initializer) {
            functions.set(declaration.name.text, declaration.initializer);
            if (exported(statement)) exports.push(declaration.name.text);
          }
      if (
        ts.isExportDeclaration(statement) &&
        !wrapper &&
        (actions || file.endsWith("/route.ts"))
      )
        errors.push(`${file}: re-export requires explicit guard review`);
    }
    function hasGuard(
      node: ts.Node,
      seen: Set<string>,
      publicDelegate?: string,
    ): boolean {
      if (ts.isIdentifier(node)) {
        if (seen.has(node.text)) return false;
        const local = functions.get(node.text);
        return (
          !!local &&
          hasGuard(local, new Set([...seen, node.text]), publicDelegate)
        );
      }
      let found = false;
      const root = node;
      const shadowed = new Set<string>();
      if (ts.isFunctionLike(root))
        for (const parameter of root.parameters)
          if (ts.isIdentifier(parameter.name))
            shadowed.add(parameter.name.text);
      function visit(n: ts.Node) {
        if (n !== root && ts.isFunctionLike(n)) return;
        if (
          ts.isIfStatement(n) ||
          ts.isConditionalExpression(n) ||
          ts.isSwitchStatement(n) ||
          ts.isForStatement(n) ||
          ts.isWhileStatement(n)
        )
          return;
        if (
          ts.isCallExpression(n) &&
          ts.isIdentifier(n.expression) &&
          !shadowed.has(n.expression.text)
        ) {
          const ref = imports.get(n.expression.text);
          const awaited = ts.isAwaitExpression(n.parent);
          const returned =
            ts.isReturnStatement(n.parent) ||
            (ts.isArrowFunction(n.parent) && n.parent.body === n) ||
            (awaited && ts.isReturnStatement(n.parent.parent));
          if (
            ref?.module === "@/server/auth/require-user" &&
            ref.name === "requireUser" &&
            awaited
          )
            found = true;
          if (
            !wrapper &&
            ref &&
            returned &&
            (guardedWrappers as Record<string, readonly string[]>)[
              ref.module
            ]?.includes(ref.name)
          )
            found = true;
          if (
            publicDelegate &&
            ref?.name === publicDelegate &&
            returned &&
            ((publicDelegate === "handleAuthRequest" &&
              ref.module === "@/server/auth/http") ||
              (publicDelegate === "prepareInvitation" &&
                ref.module === "@/server/auth/prepare-invitation") ||
              (publicDelegate === "liveness" &&
                ref.module === "@/server/operations/health"))
          )
            found = true;
          // One reviewed local wrapper: download is also checked independently below.
          if (
            !wrapper &&
            file === "src/app/api/attachments/[id]/route.ts" &&
            n.expression.text === "download" &&
            returned
          ) {
            const local = functions.get("download");
            if (local) found ||= hasGuard(local, new Set(["download"]));
          }
        }
        children(n, visit);
      }
      visit(node);
      return found;
    }
    const targets =
      names ?? exports.filter((name) => actions || methods.has(name));
    for (const name of targets) {
      const node = functions.get(name);
      const exemption = (
        publicGuardExceptions as Record<string, Record<string, string>>
      )[file]?.[name];
      if (!node || !hasGuard(node, new Set([name]), exemption))
        errors.push(
          `${file}#${name}: missing awaited requireUser() or reviewed guard wrapper`,
        );
      else (exemption ? exceptions : checked).push(`${file}#${name}`);
    }
    // Inline Server Actions are inspected individually; an unrelated function cannot cover them.
    if (!names) {
      function walk(n: ts.Node) {
        if (
          ts.isFunctionLike(n) &&
          "body" in n &&
          n.body &&
          ts.isBlock(n.body) &&
          n.body.statements.some(
            (s) =>
              ts.isExpressionStatement(s) &&
              ts.isStringLiteral(s.expression) &&
              s.expression.text === "use server",
          )
        ) {
          const label = `${file}:${source!.getLineAndCharacterOfPosition(n.pos).line + 1}`;
          if (!hasGuard(n, new Set()))
            errors.push(`${label}: unguarded inline Server Action`);
          else checked.push(label);
        }
        children(n, walk);
      }
      walk(source);
    }
  }
  for (const [module, names] of Object.entries(guardedWrappers))
    inspect(module.replace("@/", "src/") + ".ts", names, true);
  for (const [file, source] of parsed)
    if (file.endsWith("/route.ts") || source.text.includes("use server"))
      inspect(file);
  return { errors, checked, exceptions };
}
