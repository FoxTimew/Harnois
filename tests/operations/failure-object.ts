import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import { getStorage } from "../../src/server/storage";
const body = randomBytes(32 * 1024 * 1024);
await getStorage().put(
  "operations-fixture/failure-test",
  Readable.from(body),
  body.length,
  "application/octet-stream",
);
process.stdout.write('{"syntheticFailureObjectBytes":33554432}\n');
