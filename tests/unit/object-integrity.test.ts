import { describe, it, expect, vi } from "vitest";
import {
  collectObjectInventory,
  type ObjectReader,
} from "@/server/operations/object-integrity";
const reference = { key: "immutable", size: 3, sha256: "a".repeat(64) };
function reader(
  items: { key: string; size: number }[] = [reference],
): ObjectReader {
  return {
    async *list() {
      yield* items;
    },
    digest: vi.fn(async () => ({ size: 3, sha256: reference.sha256 })),
    close() {},
  };
}
describe("offline metadata and verified restoration inventory", () => {
  it("never downloads or hashes content during the backup inventory", async () => {
    const storage = reader();
    expect(await collectObjectInventory([reference], storage)).toEqual([
      reference,
    ]);
    expect(storage.digest).not.toHaveBeenCalled();
  });
  it.each([
    { label: "extra", items: [{ key: "unexpected", size: 3 }] },
    { label: "missing", items: [] },
    { label: "resized", items: [{ key: "immutable", size: 4 }] },
    { label: "repeated", items: [reference, reference] },
  ])("rejects $label objects", async ({ items }) => {
    await expect(
      collectObjectInventory([reference], reader(items)),
    ).rejects.toThrow();
  });
  it("fully re-reads and verifies restored bytes against the stored hash", async () => {
    const storage = reader();
    expect(await collectObjectInventory([reference], storage, true)).toEqual([
      reference,
    ]);
    expect(storage.digest).toHaveBeenCalledWith("immutable");
    vi.mocked(storage.digest).mockResolvedValue({
      size: 3,
      sha256: "b".repeat(64),
    });
    await expect(
      collectObjectInventory([reference], storage, true),
    ).rejects.toThrow("OBJECT_CONTENT_MISMATCH");
  });
});
