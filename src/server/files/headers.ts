import "server-only";
import { restrictiveCsp } from "@/lib/security-headers";
const extensions: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
export function safeFileName(name: string, mime: string) {
  const stem =
    name
      .replaceAll("\\", "/")
      .split("/")
      .at(-1)!
      .replace(/\.[^.]*$/, "")
      .replace(/[\p{Cc}\p{Cf}<>:"|?*]/gu, "")
      .trim()
      .slice(0, 100) || "fichier";
  return `${stem}.${extensions[mime] ?? "bin"}`;
}
export function fileHeaders(file: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}) {
  if (!extensions[file.mimeType]) throw new Error("Invalid stored file type");
  const name = safeFileName(file.fileName, file.mimeType);
  const fallback = name.normalize("NFKD").replace(/[^a-zA-Z0-9._ -]/g, "_");
  return new Headers({
    "Content-Type": file.mimeType,
    "Content-Length": String(file.sizeBytes),
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": restrictiveCsp,
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "Content-Disposition": `${file.mimeType === "application/pdf" ? "attachment" : "inline"}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())}`,
  });
}
