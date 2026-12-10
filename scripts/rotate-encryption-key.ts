import { config } from "dotenv";
import "../src/server/operations/command";
import { logError, announceLoggingMode } from "../src/server/operations/log";
config({ quiet: true });
announceLoggingMode("command");
import { parseArgs } from "node:util";
import { getServerEnv } from "../src/server/env";
import { getDb } from "../src/server/db";
import {
  beginEncryptionRotation,
  rotateEncryptionBatch,
  RotationError,
} from "../src/server/services/encryption-rotation";
let stopping = false;
process.on("SIGINT", () => {
  stopping = true;
});
process.on("SIGTERM", () => {
  stopping = true;
});
try {
  const { values } = parseArgs({
    options: {
      resume: { type: "string" },
      "batch-size": { type: "string", default: "100" },
      "max-batches": { type: "string" },
      help: { type: "boolean" },
    },
    strict: true,
  });
  if (values.help) {
    console.log(
      "crypto:rotate [--resume <identifiant>] [--batch-size 1..500] [--max-batches N]\nLes clés proviennent uniquement de la configuration. Aucune clé en argument.",
    );
  } else {
    const batchSize = Number(values["batch-size"]),
      max = values["max-batches"] ? Number(values["max-batches"]) : Infinity;
    if (
      !Number.isInteger(batchSize) ||
      batchSize < 1 ||
      batchSize > 500 ||
      (max !== Infinity && (!Number.isInteger(max) || max < 1))
    )
      throw new Error();
    const db = getDb(),
      keys = getServerEnv();
    try {
      const id = values.resume ?? (await beginEncryptionRotation(db, keys)).id;
      console.log(`Rotation ${id} vers ${keys.ENCRYPTION_KEY_ID}`);
      for (let i = 0; i < max && !stopping; i++) {
        const job = await rotateEncryptionBatch(db, keys, { id, batchSize });
        console.log(
          JSON.stringify({
            id: job.id,
            phase: job.phase,
            category: job.category,
            totp: job.totpCount,
            licenses: job.licenseCount,
            notifications: job.notificationCount,
          }),
        );
        if (job.phase === "COMPLETE") break;
      }
      const job = await db.encryptionRotation.findUniqueOrThrow({
        where: { id },
      });
      if (job.phase !== "COMPLETE")
        console.log(
          `Rotation interrompue ; reprendre avec --resume ${id}. Conserver toutes les clés de lecture.`,
        );
    } finally {
      await db.$disconnect();
    }
  }
} catch (error) {
  logError("COMMAND_FAILED", error, "command");
  console.info(
    `Rotation refusée (${error instanceof RotationError ? error.code : "CONFIGURATION_OR_DATABASE"}). Aucun secret affiché. Conservez les anciennes clés et reprenez le journal existant.`,
  );
  process.exitCode = 1;
}
