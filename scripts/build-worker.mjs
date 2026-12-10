import { build } from "esbuild";
import { nodeFileTrace } from "@vercel/nft";
import { mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
const root = process.cwd(),
  output = path.join(root, ".next/worker");
await mkdir(output, { recursive: true });
await build({
  entryPoints: {
    worker: "src/server/worker/index.ts",
    task: "scripts/run-task.ts",
    health: "scripts/healthcheck.ts",
    "log-bootstrap": "scripts/log-bootstrap.ts",
  },
  outdir: output,
  outExtension: { ".js": ".mjs" },
  bundle: true,
  sourcemap: "linked",
  sourcesContent: true,
  platform: "node",
  target: "node24",
  format: "esm",
  packages: "external",
  conditions: ["react-server"],
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
  plugins: [
    {
      name: "server-only",
      setup(api) {
        api.onResolve({ filter: /^server-only$/ }, () => ({
          path: "server-only",
          namespace: "empty",
        }));
        api.onLoad({ filter: /.*/, namespace: "empty" }, () => ({
          contents: "",
          loader: "js",
        }));
      },
    },
  ],
});
const { fileList, warnings } = await nodeFileTrace(
  ["worker", "task", "health", "log-bootstrap"].map((name) =>
    path.join(output, name + ".mjs"),
  ),
  {
    base: root,
    conditions: ["node", "react-server"],
  },
);
const destination = path.join(root, ".next/standalone");
for (const name of ["worker", "task", "health", "log-bootstrap"]) {
  const target = path.join(destination, ".next/worker", name + ".mjs.map");
  await mkdir(path.dirname(target), { recursive: true });
  await copyFile(path.join(output, name + ".mjs.map"), target);
}
for (const file of fileList) {
  if (file.startsWith("..") || path.isAbsolute(file))
    throw new Error("Worker trace escaped project");
  const target = path.join(destination, file);
  await mkdir(path.dirname(target), { recursive: true });
  await copyFile(path.join(root, file), target);
}
await writeFile(
  path.join(output, "trace-warnings.json"),
  JSON.stringify(
    [...warnings].map((w) => w.message),
    null,
    2,
  ),
);
// Standalone package scripts point to bundled entrypoints; source/tsx/dev tools are unnecessary.
const packagePath = path.join(destination, "package.json"),
  pkg = JSON.parse(await readFile(packagePath, "utf8"));
pkg.scripts = {
  ...pkg.scripts,
  worker: "node .next/worker/worker.mjs",
  "tasks:run": "node .next/worker/task.mjs",
};
await writeFile(packagePath, JSON.stringify(pkg, null, 2) + "\n");
