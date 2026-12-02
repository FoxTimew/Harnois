import "server-only";
import { Transform, Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createWriteStream, createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { ServiceError } from "@/server/services/errors";
export function byteLimit(max: number) {
  let bytes = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      bytes += chunk.length;
      done(bytes > max ? new ServiceError("FILE_TOO_LARGE", 413) : null, chunk);
    },
  });
}
export async function receiveFile(
  body: ReadableStream<Uint8Array>,
  path: string,
  limit: number,
  signal: AbortSignal,
) {
  await pipeline(
    Readable.fromWeb(
      body as import("node:stream/web").ReadableStream<Uint8Array>,
    ),
    byteLimit(limit),
    createWriteStream(path, { flags: "wx", mode: 0o600 }),
    { signal },
  );
}
export async function hashFile(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}
