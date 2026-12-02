import "server-only";
import { getServerEnv } from "@/server/env";
import { ServiceError } from "@/server/services/errors";
import { createS3Storage } from "./s3";
import type { Storage } from "./types";
export type { Storage } from "./types";
let storage: Storage | undefined;
export function getStorage(): Storage {
  if (storage) return storage;
  const env = getServerEnv();
  if (
    !env.S3_ENDPOINT ||
    !env.S3_BUCKET ||
    !env.S3_REGION ||
    !env.S3_ACCESS_KEY ||
    !env.S3_SECRET_KEY
  )
    throw new ServiceError("STORAGE_UNAVAILABLE", 503);
  return (storage = createS3Storage({
    endpoint: env.S3_ENDPOINT,
    bucket: env.S3_BUCKET,
    region: env.S3_REGION,
    accessKey: env.S3_ACCESS_KEY,
    secretKey: env.S3_SECRET_KEY,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
  }));
}
