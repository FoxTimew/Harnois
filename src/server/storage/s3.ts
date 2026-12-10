import "server-only";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { Readable } from "node:stream";
import type { Storage } from "./types";
import { ServiceError } from "@/server/services/errors";

export function createS3Storage(config: {
  endpoint: string;
  region: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
  forcePathStyle: boolean;
}): Storage {
  const client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    credentials: {
      accessKeyId: config.accessKey,
      secretAccessKey: config.secretKey,
    },
    forcePathStyle: config.forcePathStyle,
    maxAttempts: 2,
    requestHandler: { connectionTimeout: 5000, requestTimeout: 60000 },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  const target = (key: string) => ({ Bucket: config.bucket, Key: key });
  const missing = (e: unknown) =>
    e instanceof Error && (e.name === "NoSuchKey" || e.name === "NotFound");
  return {
    async put(key, body, size, mimeType, signal) {
      try {
        await client.send(
          new PutObjectCommand({
            ...target(key),
            Body: body,
            ContentLength: size,
            ContentType: mimeType,
          }),
          { abortSignal: signal },
        );
      } catch (error) {
        throw new ServiceError("STORAGE_UNAVAILABLE", 503, undefined, {
          cause: error,
        });
      }
    },
    async get(key, signal) {
      try {
        const result = await client.send(new GetObjectCommand(target(key)), {
          abortSignal: signal,
        });
        if (!(result.Body instanceof Readable)) throw new Error("Missing body");
        return result.Body;
      } catch (e) {
        throw new ServiceError(
          missing(e) ? "NOT_FOUND" : "STORAGE_UNAVAILABLE",
          missing(e) ? 404 : 503,
          undefined,
          { cause: e },
        );
      }
    },
    async delete(key) {
      try {
        await client.send(new DeleteObjectCommand(target(key)), {
          abortSignal: AbortSignal.timeout(15000),
        });
      } catch (error) {
        throw new ServiceError("STORAGE_UNAVAILABLE", 503, undefined, {
          cause: error,
        });
      }
    },
    async exists(key) {
      try {
        await client.send(new HeadObjectCommand(target(key)));
        return true;
      } catch (e) {
        if (missing(e)) return false;
        throw new ServiceError("STORAGE_UNAVAILABLE", 503, undefined, {
          cause: e,
        });
      }
    },
  };
}
