import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
const identityPath = join(tmpdir(), "harnois-worker", "identity.json");
const schema = z
  .object({ id: z.uuid(), pid: z.number().int().positive() })
  .strict();
export async function writeWorkerIdentity(id: string) {
  await mkdir(dirname(identityPath), { recursive: true, mode: 0o700 });
  await writeFile(
    identityPath + ".tmp",
    JSON.stringify(schema.parse({ id, pid: process.pid })),
    { mode: 0o600 },
  );
  await rename(identityPath + ".tmp", identityPath);
}
export async function readWorkerIdentity() {
  const identity = schema.parse(
    JSON.parse(await readFile(identityPath, "utf8")),
  );
  process.kill(identity.pid, 0);
  return identity;
}
