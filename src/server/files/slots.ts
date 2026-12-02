import "server-only";
import { ServiceError } from "@/server/services/errors";
/** Hold a slot from first byte through storage commit: at most four bounded temp files. */
export class UploadSlots {
  private active = 0;
  private queue: (() => void)[] = [];
  constructor(
    private readonly capacity = 2,
    private readonly maxQueue = 2,
  ) {}
  async acquire(signal: AbortSignal): Promise<() => void> {
    signal.throwIfAborted();
    if (this.active >= this.capacity) {
      if (this.queue.length >= this.maxQueue)
        throw new ServiceError("UPLOAD_BUSY", 503);
      await new Promise<void>((resolve, reject) => {
        const grant = () => {
          signal.removeEventListener("abort", abort);
          resolve();
        };
        const abort = () => {
          this.queue = this.queue.filter((f) => f !== grant);
          reject(new ServiceError("UPLOAD_TIMEOUT", 408));
        };
        this.queue.push(grant);
        signal.addEventListener("abort", abort, { once: true });
      });
    } else this.active++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.queue.shift();
      if (next) next();
      else this.active--;
    };
  }
}
export const uploadSlots = new UploadSlots();
