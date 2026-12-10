/** Run with Node inside the production app image, with the server already running. */
import assert from "node:assert/strict";
import { readdir, stat } from "node:fs/promises";
const server = (await readdir(".next/server", { recursive: true })).filter(
  (p) => p.endsWith(".map"),
);
const worker = (await readdir(".next/worker")).filter((p) =>
  p.endsWith(".map"),
);
assert.ok(server.length > 0 && worker.length === 4);
for (const directory of ["public", ".next/static"])
  assert.equal(
    (await readdir(directory, { recursive: true })).filter((p) =>
      p.endsWith(".map"),
    ).length,
    0,
  );
const routes = [
  "/login",
  `/_next/server/${server[0]}`,
  "/_next/worker/worker.mjs.map",
  `/.next/server/${server[0]}`,
  "/src/server/env.ts",
];
const responses = [];
for (const route of routes) {
  const response = await fetch(`http://localhost:3000${route}`, {
    redirect: "manual",
  });
  assert.equal(response.status, route === "/login" ? 200 : 404);
  assert.equal(response.headers.has("sourcemap"), false);
  assert.equal(response.headers.has("x-sourcemap"), false);
  responses.push({
    route,
    status: response.status,
    sourceMapHeader: null,
    xSourceMapHeader: null,
  });
  await response.arrayBuffer();
}
let bytes = 0;
for (const file of server) bytes += (await stat(`.next/server/${file}`)).size;
for (const file of worker) bytes += (await stat(`.next/worker/${file}`)).size;
process.stdout.write(
  JSON.stringify({
    privateServerMaps: server.length,
    privateWorkerMaps: worker.length,
    mapBytes: bytes,
    publicMaps: 0,
    responses,
  }) + "\n",
);
