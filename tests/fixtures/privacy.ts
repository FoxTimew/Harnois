import { randomUUID, randomInt } from "node:crypto";
import type { AuthFixture } from "./auth";
import { ticketEmployee, ticketIdentity } from "./tickets";
import { passwordRateKey } from "@/server/auth/rate-limit";
import { mfaNamespace } from "@/server/auth/mfa-policy";
import type {
  PrivacyProjection,
  PrivacyReview,
} from "@/lib/privacy-validation";
export const privacySecrets = [
  "PRIVATE_SESSION_TOKEN",
  "PRIVATE_OAUTH_TOKEN",
  "PRIVATE_PASSWORD_HASH",
  "PRIVATE_TOTP",
  "PRIVATE_LICENSE_KEY",
  "PRIVATE_STORAGE_KEY",
  "PRIVATE_NOTIFICATION_SECRET",
  "PRIVATE_VERIFICATION_VALUE",
];
export async function privacyFixture(f: AuthFixture) {
  const employee = await ticketEmployee(f),
    other = await ticketEmployee(f);
  const actor = await ticketIdentity(f),
    subject = await ticketIdentity(f, "EMPLOYEE", employee.id);
  await f.db.user.update({
    where: { id: subject.userId },
    data: { name: "Camille Exemple", email: employee.email },
  });
  await f.db.session.update({
    where: { id: subject.sessionId },
    data: {
      token: privacySecrets[0],
      ipAddress: "192.0.2.10",
      userAgent: "Navigateur fictif",
    },
  });
  await f.db.account.create({
    data: {
      userId: subject.userId,
      providerId: "credential",
      accountId: subject.userId,
      accessToken: privacySecrets[1],
      password: privacySecrets[2],
    },
  });
  await f.db.rateLimit.create({
    data: {
      key: passwordRateKey(employee.email),
      count: 3,
      lastRequest: BigInt(Date.now()),
    },
  });
  await f.db.verification.create({
    data: {
      identifier: mfaNamespace(subject.userId) + "fixture",
      value: privacySecrets[7],
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  await f.db.totpFactor.create({
    data: {
      userId: subject.userId,
      secretEncrypted: privacySecrets[3],
      confirmedAt: new Date(),
    },
  });
  const category = await f.db.category.create({ data: { name: randomUUID() } });
  const equipment = await f.db.equipment.create({
    data: {
      name: "Portable fictif",
      assetTag: "DEMO-" + randomUUID(),
      inventoryNumber: randomInt(100000000, 2000000000),
      searchText: "portable fictif",
      categoryId: category.id,
    },
  });
  const assignment = await f.db.equipmentAssignment.create({
    data: {
      equipmentId: equipment.id,
      employeeId: employee.id,
      returnedAt: new Date(),
      notes: "Camille et secret de tiers",
      conditionOut: "GOOD",
      conditionIn: "GOOD",
    },
  });
  await f.db.equipmentAssignment.create({
    data: {
      equipmentId: equipment.id,
      employeeId: other.id,
      notes: "OTHER_HOLDER_PRIVATE",
    },
  });
  const software = await f.db.software.create({
    data: { name: randomUUID(), searchText: "logiciel fictif" },
  });
  const plan = await f.db.softwarePlan.create({
    data: { name: "Offre fictive", softwareId: software.id },
  });
  const subscription = await f.db.subscription.create({
    data: {
      planId: plan.id,
      unitPrice: "10.00",
      startDate: new Date("2026-01-01"),
      seats: 5,
    },
  });
  await f.db.license.create({
    data: {
      employeeId: employee.id,
      subscriptionId: subscription.id,
      licenseKey: privacySecrets[4],
    },
  });
  const account = await f.db.softwareAccount.create({
    data: {
      identifier: "compte-partage@example.invalid",
      softwareId: software.id,
      isShared: true,
      searchText: "compte partage",
      passwordManagerLocation: "PRIVATE_VAULT",
    },
  });
  await f.db.accountAccess.create({
    data: { employeeId: employee.id, accountId: account.id, role: "lecteur" },
  });
  await f.db.accountAccess.create({
    data: {
      employeeId: other.id,
      accountId: account.id,
      role: "OTHER_ACCESS_PRIVATE",
    },
  });
  const ticket = await f.db.ticket.create({
    data: {
      requesterId: employee.id,
      title: "Demande fictive",
      description: "Écran à vérifier",
      searchText: "demande fictive",
      cycleStartedAt: new Date(),
    },
  });
  const internal = await f.db.ticketComment.create({
    data: {
      ticketId: ticket.id,
      authorId: actor.userId,
      isInternal: true,
      body: "Information sur Camille. THIRD_PARTY_NAME",
    },
  });
  await f.db.ticketComment.create({
    data: {
      ticketId: ticket.id,
      authorId: subject.userId,
      body: "Mon écran scintille",
    },
  });
  await f.db.ticketEvent.create({
    data: {
      ticketId: ticket.id,
      actorId: actor.userId,
      type: "STATUS_CHANGED",
      metadata: {
        before: "OPEN",
        after: "IN_PROGRESS",
        other: "THIRD_PARTY_NAME",
      },
    },
  });
  const unrelated = await f.db.ticket.create({
    data: {
      requesterId: other.id,
      title: "OTHER_TICKET_PRIVATE",
      description: "OTHER_TICKET_PRIVATE",
      searchText: "other",
      cycleStartedAt: new Date(),
    },
  });
  const file = await f.db.attachment.create({
    data: {
      ticketCommentId: internal.id,
      fileName: "fichier-fictif.pdf",
      mimeType: "application/pdf",
      sizeBytes: 123,
      sha256: "a".repeat(64),
      storageKey: privacySecrets[5],
    },
  });
  const checklist = await f.db.checklist.create({
    data: {
      employeeId: employee.id,
      title: "Départ fictif",
      type: "OFFBOARDING",
      status: "DONE",
      completedAt: new Date(),
    },
  });
  const item = await f.db.checklistItem.create({
    data: {
      checklistId: checklist.id,
      label: "Retour du matériel",
      position: 0,
      isDone: true,
      doneAt: new Date(),
      doneById: actor.userId,
      actionEvidence: { unsafe: "THIRD_PARTY_NAME" },
    },
  });
  await f.db.checklistEvent.create({
    data: {
      checklistId: checklist.id,
      itemId: item.id,
      type: "COMPLETED",
      metadata: {},
      message: "Départ confirmé",
      actorId: actor.userId,
    },
  });
  const notification = await f.db.notification.create({
    data: {
      userId: subject.userId,
      employeeId: employee.id,
      channel: "EMAIL",
      status: "SENT",
      recipient: employee.email,
      subject: "Information de sécurité",
      body: "Un facteur a été ajouté",
      dedupeKey: randomUUID(),
      sentAt: new Date(),
      payload: { unsafe: "PRIVATE_PAYLOAD" },
    },
  });
  await f.db.notificationSecret.create({
    data: {
      notificationId: notification.id,
      ciphertext: privacySecrets[6],
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  await f.db.notificationPreference.create({
    data: {
      userId: subject.userId,
      event: "TICKET_COMMENTED",
      channel: "EMAIL",
      enabled: true,
    },
  });
  await f.db.notificationSettings.create({ data: { userId: subject.userId } });
  await f.db.retentionHold.create({
    data: {
      employeeId: employee.id,
      scope: "BUSINESS_ARCHIVE",
      decision: "RETAIN",
      reason: "Conservation du dossier et THIRD_PARTY_NAME",
      decidedById: actor.userId,
      reviewDueAt: new Date("2027-01-01"),
    },
  });
  await f.invitation({ employeeId: employee.id, email: employee.email });
  await f.db.auditLog.create({
    data: {
      userId: actor.userId,
      entityType: "Employee",
      entityId: employee.id,
      action: "EMPLOYEE_UPDATED",
      changes: { secret: "THIRD_PARTY_NAME" },
    },
  });
  return {
    employee,
    other,
    actor,
    subject,
    equipment,
    assignment,
    ticket,
    internal,
    unrelated,
    file,
    checklist,
    item,
    notification,
  };
}
export function approvePrivacy(
  preview: PrivacyProjection & { proof: string },
): PrivacyReview {
  return {
    employeeId: preview.employeeId,
    proof: preview.proof,
    confirmed: true,
    reviews: preview.reviewItems.map((item) => ({
      key: item.key,
      decision:
        item.value.includes("THIRD_PARTY_NAME") ||
        item.value.includes("secret de tiers")
          ? "replace"
          : "include",
      ...(item.value.includes("THIRD_PARTY_NAME") ||
      item.value.includes("secret de tiers")
        ? {
            reason: "third-party" as const,
            replacement: "Information concernant la personne uniquement.",
          }
        : {}),
    })),
  };
}
