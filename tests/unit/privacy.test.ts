import { describe, it, expect, vi, afterEach } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { reviewProof, reviewedProjection } from "@/server/privacy/review";
import { monthsBefore } from "@/server/privacy/retention";
import { privacyNotice } from "@/server/privacy/notice";
import { getServerEnv } from "@/server/env";
import { can } from "@/server/auth/permissions";
import {
  privacyDownloadSchema,
  type PrivacyProjection,
  type PrivacyReview,
} from "@/lib/privacy-validation";
const actor = { userId: "admin", sessionId: "session" };
const now = new Date("2026-12-10T10:00:00Z");
const source: PrivacyProjection = {
  schemaVersion: 1,
  employeeId: "employee",
  sections: [
    {
      key: "comments",
      title: "Commentaires",
      records: [
        { id: "comment", fields: { Texte: "Détail sur Camille et un tiers" } },
      ],
    },
  ],
  reviewItems: [
    {
      key: "comments/comment/Texte",
      section: "comments",
      recordId: "comment",
      field: "Texte",
      value: "Détail sur Camille et un tiers",
      kind: "text",
    },
  ],
};
function review(): PrivacyReview {
  return {
    employeeId: "employee",
    proof: reviewProof(source, actor, now),
    reviews: [
      {
        key: "comments/comment/Texte",
        decision: "replace",
        replacement: "Détail sur Camille",
        reason: "third-party",
      },
    ],
    confirmed: true,
  };
}
afterEach(() => vi.restoreAllMocks());
describe("privacy projection and authorization", () => {
  it("uses the same reviewed projection without modifying the source", () => {
    const data = reviewedProjection(source, actor, review(), now);
    expect(data.sections[0].records[0].fields.Texte).toBe("Détail sur Camille");
    expect(JSON.stringify(data)).not.toContain("un tiers");
    expect(data.exclusions).toHaveLength(1);
    expect(source.sections[0].records[0].fields.Texte).toContain("un tiers");
  });
  it.each(["missing", "duplicate", "unknown", "reason", "replacement"])(
    "rejects an incomplete review: %s",
    (variant) => {
      const input = review();
      if (variant === "missing") input.reviews = [];
      if (variant === "duplicate") input.reviews.push(input.reviews[0]);
      if (variant === "unknown") input.reviews[0].key = "unknown";
      if (variant === "reason") delete input.reviews[0].reason;
      if (variant === "replacement") input.reviews[0].replacement = " ";
      expect(() => reviewedProjection(source, actor, input, now)).toThrow(
        "PRIVACY_REVIEW_REQUIRED",
      );
    },
  );
  it.each(["changed", "expired", "signature", "actor", "session", "employee"])(
    "refuses an invalid review proof: %s",
    (variant) => {
      const input = review(),
        data = structuredClone(source),
        by = { ...actor };
      if (variant === "changed")
        data.sections[0].records[0].fields.Texte = "Nouveau";
      if (variant === "signature") input.proof += "x";
      if (variant === "actor") by.userId = "other";
      if (variant === "session") by.sessionId = "other";
      if (variant === "employee") input.employeeId = "other";
      expect(() =>
        reviewedProjection(
          data,
          by,
          input,
          variant === "expired" ? new Date(+now + 1800000) : now,
        ),
      ).toThrow("PRIVACY_STALE");
    },
  );
  it("requires explicit confirmation and rejects extra browser fields", () => {
    expect(
      privacyDownloadSchema.safeParse({
        ...review(),
        confirmed: false,
        format: "json",
      }).success,
    ).toBe(false);
    expect(
      privacyDownloadSchema.safeParse({
        ...review(),
        employee: {},
        format: "json",
      }).success,
    ).toBe(false);
  });
  it.each(["ADMIN", "IT_MANAGER", "TECHNICIAN", "EMPLOYEE"] as const)(
    "limits privacy capabilities for %s",
    (role) => {
      const user = { id: "u", role, isActive: true, employeeId: "e" };
      for (const action of ["privacy:export", "privacy:retention"]) {
        expect(can(user, action, { type: "privacy" })).toBe(role === "ADMIN");
        expect(
          can({ ...user, isActive: false }, action, { type: "privacy" }),
        ).toBe(false);
        expect(can(user, action, "employees")).toBe(false);
      }
    },
  );
});
describe("retention and notice", () => {
  it.each([
    ["2026-03-31T12:00:00Z", 1, "2026-02-27T23:00:00.000Z"],
    ["2026-03-29T22:30:00Z", 12, "2025-03-29T23:00:00.000Z"],
    ["2024-02-29T12:00:00Z", 12, "2023-02-27T23:00:00.000Z"],
  ])("uses civil months and Paris boundaries: %s", (at, months, expected) => {
    expect(monthsBefore(new Date(at), Number(months)).toISOString()).toBe(
      expected,
    );
  });
  it("reads a bounded UTF-8 notice as plain text and signals an invalid file", async () => {
    const env = getServerEnv(),
      previous = env.PRIVACY_NOTICE_PATH;
    const dir = await mkdtemp(join(tmpdir(), "harnois-privacy-"));
    try {
      env.PRIVACY_NOTICE_PATH = undefined;
      expect((await privacyNotice()).configured).toBe(false);
      env.PRIVACY_NOTICE_PATH = join(dir, "notice.txt");
      await writeFile(
        env.PRIVACY_NOTICE_PATH,
        "<script>Texte non exécuté</script>\nResponsable fictif",
      );
      expect(await privacyNotice()).toEqual({
        configured: true,
        text: "<script>Texte non exécuté</script>\nResponsable fictif",
      });
      await writeFile(env.PRIVACY_NOTICE_PATH, Buffer.alloc(65537));
      expect((await privacyNotice()).configured).toBe(false);
      await writeFile(env.PRIVACY_NOTICE_PATH, Buffer.from([255, 254]));
      expect((await privacyNotice()).configured).toBe(false);
    } finally {
      env.PRIVACY_NOTICE_PATH = previous;
      await rm(dir, { recursive: true, force: true });
    }
  });
});
