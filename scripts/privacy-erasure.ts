import "dotenv/config";
import "../src/server/operations/command";
import { readFileSync } from "node:fs";
import { getDb } from "../src/server/db";
import { getServerEnv } from "../src/server/env";
import { verifiedLedger } from "../src/server/privacy/ledger";
import { replayErasures } from "../src/server/privacy/replay";
import { logError } from "../src/server/operations/log";
async function main() {
  const command = process.argv[2];
  if (command === "init") {
    process.stdout.write(
      JSON.stringify((await verifiedLedger(true)).head) + "\n",
    );
    return;
  }
  if (command === "verify") {
    const env = getServerEnv();
    const head = env.PRIVACY_LEDGER_DIR
      ? (await verifiedLedger()).head
      : { version: 1, count: 0, digest: "0".repeat(64) };
    process.stdout.write(JSON.stringify(head) + "\n");
    return;
  }
  if (command !== "replay" || process.argv[3] !== "--writers-stopped")
    throw new Error("WRITERS_MUST_BE_STOPPED");
  const text = readFileSync(0, "utf8");
  if (text.length > 4096) throw new Error("INVALID_CHECKPOINT");
  const input = JSON.parse(text);
  const result = await replayErasures(getDb(), input.current, input.snapshot);
  process.stdout.write(JSON.stringify(result) + "\n");
}
main()
  .catch((e) => {
    logError("COMMAND_FAILED", e);
    process.exitCode = 1;
  })
  .finally(() => getDb().$disconnect());
