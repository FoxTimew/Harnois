import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";

export const keyIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,48}$/);
export const keyHexSchema = z.string().regex(/^[a-fA-F0-9]{64}$/);
export const decryptionKeysSchema = z
  .string()
  .max(2048)
  .default("{}")
  .transform((value, ctx) => {
    try {
      return JSON.parse(value || "{}") as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "Invalid keyring" });
      return z.NEVER;
    }
  })
  .pipe(
    z
      .record(keyIdSchema, keyHexSchema)
      .refine((value) => Object.keys(value).length <= 8),
  );
export type EncryptionKeys = {
  ENCRYPTION_KEY: string;
  ENCRYPTION_KEY_ID?: string;
  ENCRYPTION_DECRYPTION_KEYS?: Record<string, string>;
};
/** String input is for fixtures; production callers pass the complete keyring. */
function keys(input: EncryptionKeys | string) {
  const config = typeof input === "string" ? { ENCRYPTION_KEY: input } : input;
  const id = keyIdSchema.parse(config.ENCRYPTION_KEY_ID ?? "primary");
  const active = keyHexSchema.parse(config.ENCRYPTION_KEY);
  const previous = config.ENCRYPTION_DECRYPTION_KEYS ?? {};
  if (Object.keys(previous).length > 8 || Object.hasOwn(previous, id))
    throw new Error("Invalid encryption configuration");
  return {
    id,
    active,
    all: new Map([[id, active], ...Object.entries(previous)]),
  };
}
/** Version, key identifier, owner and purpose are authenticated, not merely encoded. */
export function encryptSecret(
  plaintext: string,
  input: EncryptionKeys | string,
  context: string,
) {
  const { id, active } = keys(input);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(active, "hex"), iv);
  cipher.setAAD(Buffer.from(`harnois:v2:${id}:${context}`));
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  return [
    "v2",
    id,
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(":");
}
export function decryptSecret(
  value: string,
  input: EncryptionKeys | string,
  context: string,
) {
  try {
    const ring = keys(input);
    const parts = value.split(":");
    const version = parts.shift();
    const id = version === "v2" ? parts.shift() : undefined;
    if (
      (version !== "v1" && version !== "v2") ||
      parts.length !== 3 ||
      parts.some((part) => !/^[A-Za-z0-9_-]*$/.test(part))
    )
      throw new Error();
    const [iv, tag, ciphertext] = parts.map((part) =>
      Buffer.from(part, "base64url"),
    );
    if (
      iv.length !== 12 ||
      tag.length !== 16 ||
      [iv, tag, ciphertext].some(
        (part, i) => part.toString("base64url") !== parts[i],
      )
    )
      throw new Error();
    // v2 never tries another key. v1 has no identifier and uses at most nine candidates.
    const candidates =
      version === "v2" ? [ring.all.get(id!)] : [...ring.all.values()];
    for (const candidate of candidates) {
      if (!candidate) continue;
      try {
        const decipher = createDecipheriv(
          "aes-256-gcm",
          Buffer.from(keyHexSchema.parse(candidate), "hex"),
          iv,
        );
        decipher.setAAD(
          Buffer.from(
            version === "v2"
              ? `harnois:v2:${id}:${context}`
              : `harnois:v1:${context}`,
          ),
        );
        decipher.setAuthTag(tag);
        return Buffer.concat([
          decipher.update(ciphertext),
          decipher.final(),
        ]).toString("utf8");
      } catch {
        /* No candidate key or plaintext is included in an error. */
      }
    }
    throw new Error();
  } catch {
    throw new Error("Invalid encrypted value or unavailable key");
  }
}
