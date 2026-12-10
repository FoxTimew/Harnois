import { randomBytes, randomUUID, createHash } from "node:crypto";
import { Readable } from "node:stream";
import { getStorage } from "../../src/server/storage";
import { getDb } from "../../src/server/db";
const body = randomBytes(32 * 1024 * 1024);
const key = `operations-fixture/failure-test-${randomUUID()}`;
await getStorage().put(
  key,
  Readable.from(body),
  body.length,
  "application/octet-stream",
);
// Referenced fixture: the strict offline inventory now rejects orphan objects.
const db = getDb();
const equipment = await db.equipment.findUniqueOrThrow({
  where: { id: "operations-fixture-equipment" },
});
await db.attachment.create({
  data: {
    storageKey: key,
    fileName: "failure-test.bin",
    mimeType: "application/octet-stream",
    equipmentId: equipment.id,
    sizeBytes: body.length,
    sha256: createHash("sha256").update(body).digest("hex"),
  },
});
await db.$disconnect();
process.stdout.write('{"syntheticFailureObjectBytes":33554432}\n');
