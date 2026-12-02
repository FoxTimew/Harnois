import { Readable } from "node:stream";
import type { Storage } from "@/server/storage/types";
export class MemoryStorage implements Storage {
  objects = new Map<string, Buffer>();
  failPut = false;
  failDelete = false;
  beforePut?: () => Promise<void>;
  beforeDelete?: (key: string) => Promise<void>;
  async put(key: string, body: Readable) {
    await this.beforePut?.();
    if (this.failPut) throw new Error("Simulated unavailable storage");
    const chunks: Buffer[] = [];
    for await (const chunk of body) chunks.push(Buffer.from(chunk));
    this.objects.set(key, Buffer.concat(chunks));
  }
  async get(key: string) {
    const data = this.objects.get(key);
    if (!data) throw new Error("Missing");
    return Readable.from(data);
  }
  async delete(key: string) {
    await this.beforeDelete?.(key);
    if (this.failDelete) throw new Error("Simulated delete failure");
    this.objects.delete(key);
  }
  async exists(key: string) {
    return this.objects.has(key);
  }
}
