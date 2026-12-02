import "server-only";
import sharp from "sharp";
import { fileTypeFromFile } from "file-type";
import { createWriteStream } from "node:fs";
import { stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { ServiceError } from "@/server/services/errors";
import { byteLimit, hashFile } from "./streams";
sharp.concurrency(1);
sharp.cache(false);
const options = {
  limitInputPixels: 40_000_000,
  failOn: "warning" as const,
  sequentialRead: true,
};
export async function validateFile(
  source: string,
  output: string,
  imagesOnly: boolean,
  limit: number,
  signal: AbortSignal,
) {
  const type = await fileTypeFromFile(source).catch(() => undefined);
  if (type && ["heic", "heif"].includes(type.ext))
    throw new ServiceError("FILE_HEIC", 415);
  if (
    !type ||
    !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(
      type.mime,
    ) ||
    (imagesOnly && type.mime === "application/pdf")
  )
    throw new ServiceError("FILE_TYPE", 415);
  let path = source,
    width: number | null = null,
    height: number | null = null;
  if (type.mime !== "application/pdf") {
    try {
      const metadata = await sharp(source, options).metadata();
      if (
        !metadata.width ||
        !metadata.height ||
        (metadata.pages ?? 1) !== 1 ||
        metadata.width * metadata.height > 40_000_000
      )
        throw new ServiceError("IMAGE_INVALID", 415);
      let processor = sharp(source, options)
        .autoOrient()
        .timeout({ seconds: 20 });
      if (type.mime === "image/jpeg")
        processor = processor.jpeg({ quality: 90 });
      else if (type.mime === "image/webp")
        processor = processor.webp({ quality: 90 });
      else processor = processor.png({ palette: false });
      // No resize and no keepMetadata/withMetadata: apply orientation, strip all metadata.
      await pipeline(
        processor,
        byteLimit(limit),
        createWriteStream(output, { flags: "wx", mode: 0o600 }),
        { signal },
      );
      const result = await sharp(output, options).metadata();
      width = result.width!;
      height = result.height!;
      path = output;
    } catch (e) {
      if (e instanceof ServiceError) throw e;
      if (signal.aborted) throw new ServiceError("UPLOAD_TIMEOUT", 408);
      throw new ServiceError("IMAGE_INVALID", 415);
    }
  }
  const sizeBytes = (await stat(path)).size;
  if (!sizeBytes || sizeBytes > limit)
    throw new ServiceError("FILE_TOO_LARGE", 413);
  return {
    path,
    mimeType: type.mime,
    sizeBytes,
    sha256: await hashFile(path),
    width,
    height,
  };
}
