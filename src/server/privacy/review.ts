import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Actor } from "@/server/auth/service-access";
import { getServerEnv } from "@/server/env";
import { ServiceError } from "@/server/services/errors";
import {
  exclusionLabels,
  type PrivacyProjection,
  type PrivacyReview,
  type PrivacyExport,
} from "@/lib/privacy-validation";

export function projectionDigest(projection: PrivacyProjection) {
  return createHash("sha256").update(JSON.stringify(projection)).digest("hex");
}
function signature(payload: string) {
  return createHmac("sha256", getServerEnv().BETTER_AUTH_SECRET)
    .update("harnois:privacy-export:v1:" + payload)
    .digest();
}
export function reviewProof(
  projection: PrivacyProjection,
  actor: Actor,
  now = new Date(),
) {
  const payload = Buffer.from(
    JSON.stringify({
      digest: projectionDigest(projection),
      actor,
      employeeId: projection.employeeId,
      expires: +now + 30 * 60_000,
    }),
  ).toString("base64url");
  return payload + "." + signature(payload).toString("base64url");
}
export function reviewedProjection(
  projection: PrivacyProjection,
  actor: Actor,
  input: PrivacyReview,
  now = new Date(),
): PrivacyExport {
  const [payload, mac, extra] = input.proof.split(".");
  try {
    const supplied = Buffer.from(mac ?? "", "base64url");
    if (
      !payload ||
      extra ||
      supplied.length !== 32 ||
      !timingSafeEqual(supplied, signature(payload))
    )
      throw new Error();
    const proof = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );
    if (
      proof.expires <= +now ||
      proof.expires > +now + 30 * 60_000 ||
      proof.actor.userId !== actor.userId ||
      proof.actor.sessionId !== actor.sessionId ||
      proof.employeeId !== input.employeeId ||
      proof.digest !== projectionDigest(projection)
    )
      throw new Error();
  } catch {
    throw new ServiceError("PRIVACY_STALE", 409);
  }
  const decisions = new Map(input.reviews.map((r) => [r.key, r]));
  if (
    decisions.size !== input.reviews.length ||
    decisions.size !== projection.reviewItems.length
  )
    throw new ServiceError("PRIVACY_REVIEW_REQUIRED", 400);
  const sections = structuredClone(projection.sections);
  const exclusions: PrivacyExport["exclusions"] = [];
  for (const item of projection.reviewItems) {
    const decision = decisions.get(item.key);
    if (
      !decision ||
      (decision.decision !== "include" && !decision.reason) ||
      (decision.decision === "replace" &&
        (item.kind === "file" || !decision.replacement?.trim()))
    )
      throw new ServiceError("PRIVACY_REVIEW_REQUIRED", 400);
    const row = sections
      .find((s) => s.key === item.section)!
      .records.find((r) => r.id === item.recordId)!;
    if (decision.decision === "include") continue;
    const reason = exclusionLabels[decision.reason!];
    exclusions.push({ key: item.key, reason });
    if (item.kind === "file") row.fields["Copie autorisée"] = false;
    else
      row.fields[item.field] =
        decision.decision === "replace"
          ? decision.replacement!.trim()
          : `[Exclu : ${reason}]`;
  }
  return {
    schemaVersion: 1,
    employeeId: projection.employeeId,
    sections,
    generatedAt: now.toISOString(),
    exclusions,
    notice:
      "Export examiné par un administrateur. Les identités de tiers non nécessaires et les secrets sont exclus. Les copies de fichiers autorisées sont remises séparément par le parcours protégé. Les historiques restent des données personnelles.",
  };
}
