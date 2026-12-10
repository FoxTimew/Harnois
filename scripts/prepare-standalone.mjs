import { cp, mkdir, readdir, copyFile } from "node:fs/promises";
import path from "node:path";

// Next's standalone output omits public/ and .next/static/.
// Copy them after the build so npm start and Docker serve the same artifact.
await mkdir(".next/standalone/.next", { recursive: true });
await cp("public", ".next/standalone/public", { recursive: true });
await cp(".next/static", ".next/standalone/.next/static", { recursive: true });
// Private server maps are not always included by output tracing. Never copy them to static/public.
for (const relative of await readdir(".next/server", { recursive: true })) {
  if (!relative.endsWith(".map")) continue;
  const target = path.join(".next/standalone/.next/server", relative);
  await mkdir(path.dirname(target), { recursive: true });
  await copyFile(path.join(".next/server", relative), target);
}
for (const directory of ["public", ".next/static"]) {
  if (
    (await readdir(directory, { recursive: true })).some((file) =>
      file.endsWith(".map"),
    )
  )
    throw new Error("Public source map forbidden");
}
