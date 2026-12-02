import type { Readable } from "node:stream";

export interface Storage {
  put(
    key: string,
    body: Readable,
    size: number,
    mimeType: string,
    signal?: AbortSignal,
  ): Promise<void>;
  get(key: string, signal?: AbortSignal): Promise<Readable>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}
