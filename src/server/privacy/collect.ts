import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { PrivacyProjection, PrivacyValue } from "@/lib/privacy-validation";
import { ServiceError } from "@/server/services/errors";
import { mfaNamespace } from "@/server/auth/mfa-policy";
import { passwordRateKey, privateRateKey } from "@/server/auth/rate-limit";

const pageSize = 200;
/** Explicit selections only. No raw ORM object, token, ciphertext or storage key leaves this module. */
export async function collectPrivacy(
  tx: Prisma.TransactionClient,
  employeeId: string,
): Promise<PrivacyProjection> {
  const result: PrivacyProjection = {
    schemaVersion: 1,
    employeeId,
    sections: [],
    reviewItems: [],
  };
  let total = 0;
  let bytes = 0;
  let queriedBytes = 0;
  async function rows<T extends { id: string }>(
    query: (after: string) => Promise<T[]>,
  ) {
    const found: T[] = [];
    let after = "";
    for (;;) {
      const batch = await query(after);
      total += batch.length;
      queriedBytes += Buffer.byteLength(
        JSON.stringify(batch, (_key, value) =>
          typeof value === "bigint" ? value.toString() : value,
        ),
      );
      if (total > 50_000 || queriedBytes > 12_000_000)
        throw new ServiceError("PRIVACY_EXPORT_TOO_LARGE", 413);
      found.push(...batch);
      if (batch.length < pageSize) return found;
      after = batch.at(-1)!.id;
    }
  }
  const paging = (after: string) => ({
    take: pageSize,
    orderBy: { id: "asc" as const },
    where: { id: { gt: after } },
  });
  const date = (d: Date | null) => d?.toISOString() ?? null;
  const section = (key: string, title: string) => {
    const s = {
      key,
      title,
      records: [] as PrivacyProjection["sections"][number]["records"],
    };
    result.sections.push(s);
    return (
      id: string,
      fields: Record<string, PrivacyValue>,
      texts: string[] = [],
    ) => {
      bytes += Buffer.byteLength(JSON.stringify(fields)) * 2 + 1024;
      if (bytes > 12_000_000)
        throw new ServiceError("PRIVACY_EXPORT_TOO_LARGE", 413);
      s.records.push({ id, fields });
      for (const field of texts)
        if (typeof fields[field] === "string" && fields[field])
          result.reviewItems.push({
            key: `${key}/${id}/${field}`,
            section: key,
            recordId: id,
            field,
            value: String(fields[field]),
            kind: "text",
          });
    };
  };
  const e = await tx.employee.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      jobTitle: true,
      status: true,
      startDate: true,
      endDate: true,
      createdAt: true,
      updatedAt: true,
      organization: { select: { name: true } },
      department: { select: { name: true } },
      location: { select: { name: true } },
      manager: { select: { firstName: true, lastName: true } },
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
          emailVerified: true,
          mfaEnforced: true,
          createdAt: true,
          lastLoginAt: true,
        },
      },
    },
  });
  if (!e) throw new ServiceError("NOT_FOUND", 404);
  const uid = e.user?.id;
  const author = (id: string | null) =>
    id === uid ? "Personne concernée" : id ? "Autre intervenant" : "Système";
  section("employee", "Fiche de l’employé")(
    e.id,
    {
      Prénom: e.firstName,
      Nom: e.lastName,
      Email: e.email,
      Téléphone: e.phone,
      Fonction: e.jobTitle,
      Statut: e.status,
      Arrivée: date(e.startDate),
      Départ: date(e.endDate),
      Organisation: e.organization?.name ?? null,
      Pôle: e.department?.name ?? null,
      Site: e.location?.name ?? null,
      Manager: e.manager
        ? `${e.manager.firstName} ${e.manager.lastName}`
        : null,
      Création: date(e.createdAt),
      Modification: date(e.updatedAt),
    },
    ["Manager"],
  );
  const user = section("user", "Compte Harnois");
  if (e.user)
    user(e.user.id, {
      Nom: e.user.name,
      Email: e.user.email,
      Rôle: e.user.role,
      Actif: e.user.isActive,
      "Email vérifié": e.user.emailVerified,
      "MFA imposée": e.user.mfaEnforced,
      Création: date(e.user.createdAt),
      "Dernière connexion": date(e.user.lastLoginAt),
    });
  const account = section("authentication", "Méthodes de connexion");
  if (uid)
    for (const r of await rows((a) =>
      tx.account.findMany({
        ...paging(a),
        where: { ...paging(a).where, userId: uid },
        select: {
          id: true,
          providerId: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    ))
      account(r.id, {
        Fournisseur: r.providerId,
        Création: date(r.createdAt),
        Modification: date(r.updatedAt),
      });
  const session = section("sessions", "Connexions propres, sans jeton");
  if (uid)
    for (const r of await rows((a) =>
      tx.session.findMany({
        ...paging(a),
        where: { ...paging(a).where, userId: uid },
        select: {
          id: true,
          createdAt: true,
          expiresAt: true,
          lastSeenAt: true,
          ipAddress: true,
          userAgent: true,
          mfaMethod: true,
          mfaVerifiedAt: true,
        },
      }),
    ))
      session(r.id, {
        Création: date(r.createdAt),
        Expiration: date(r.expiresAt),
        Activité: date(r.lastSeenAt),
        IP: r.ipAddress,
        Navigateur: r.userAgent,
        "Méthode MFA": r.mfaMethod,
        "Vérification MFA": date(r.mfaVerifiedAt),
      });
  const factors = section("factors", "Facteurs de sécurité, sans secrets");
  if (uid) {
    const totp = await tx.totpFactor.findUnique({
      where: { userId: uid },
      select: {
        id: true,
        createdAt: true,
        confirmedAt: true,
        lastUsedAt: true,
      },
    });
    if (totp)
      factors(totp.id, {
        Type: "TOTP",
        Création: date(totp.createdAt),
        Confirmation: date(totp.confirmedAt),
        Utilisation: date(totp.lastUsedAt),
      });
    for (const r of await rows((a) =>
      tx.webAuthnCredential.findMany({
        ...paging(a),
        where: { ...paging(a).where, userId: uid },
        select: {
          id: true,
          name: true,
          deviceType: true,
          backedUp: true,
          createdAt: true,
          lastUsedAt: true,
        },
      }),
    ))
      factors(
        r.id,
        {
          Type: "WebAuthn",
          Nom: r.name,
          Appareil: r.deviceType,
          Synchronisée: r.backedUp,
          Création: date(r.createdAt),
          Utilisation: date(r.lastUsedAt),
        },
        ["Nom"],
      );
    for (const r of await rows((a) =>
      tx.recoveryCode.findMany({
        ...paging(a),
        where: { ...paging(a).where, userId: uid },
        select: { id: true, createdAt: true, usedAt: true },
      }),
    ))
      factors(r.id, {
        Type: "Code de secours",
        Création: date(r.createdAt),
        Utilisation: date(r.usedAt),
      });
  }
  const invitation = section("invitations", "Invitations propres");
  const emails = [...new Set([e.email, ...(e.user ? [e.user.email] : [])])];
  for (const r of await rows((a) =>
    tx.invitation.findMany({
      ...paging(a),
      where: {
        ...paging(a).where,
        OR: [{ employeeId }, { email: { in: emails } }],
      },
      select: {
        id: true,
        email: true,
        role: true,
        createdAt: true,
        expiresAt: true,
        acceptedAt: true,
        revokedAt: true,
      },
    }),
  ))
    invitation(r.id, {
      Email: r.email,
      Rôle: r.role,
      Création: date(r.createdAt),
      Expiration: date(r.expiresAt),
      Acceptation: date(r.acceptedAt),
      Révocation: date(r.revokedAt),
    });
  const temporary = section(
    "temporary",
    "Données techniques temporaires identifiables",
  );
  if (uid)
    for (const r of await rows((a) =>
      tx.verification.findMany({
        ...paging(a),
        where: {
          ...paging(a).where,
          identifier: { startsWith: mfaNamespace(uid) },
        },
        select: { id: true, createdAt: true, expiresAt: true },
      }),
    ))
      temporary(r.id, {
        Type: "Vérification MFA",
        Création: date(r.createdAt),
        Expiration: date(r.expiresAt),
      });
  const rateKeys = emails.flatMap((email) => [
    passwordRateKey(email),
    privateRateKey("/request-password-reset", email),
    privateRateKey("/send-verification-email", email),
  ]);
  for (const r of await rows((a) =>
    tx.rateLimit.findMany({
      ...paging(a),
      where: { ...paging(a).where, key: { in: rateKeys } },
      select: { id: true, count: true, lastRequest: true },
    }),
  ))
    temporary(r.id, {
      Type: "Compteur par compte",
      Compteur: r.count,
      "Début de fenêtre": new Date(Number(r.lastRequest)).toISOString(),
    });
  const assignments = section(
    "assignments",
    "Historique des équipements propres",
  );
  for (const r of await rows((a) =>
    tx.equipmentAssignment.findMany({
      ...paging(a),
      where: { ...paging(a).where, employeeId },
      select: {
        id: true,
        assignedAt: true,
        returnedAt: true,
        kind: true,
        expectedReturnDate: true,
        closureReason: true,
        conditionOut: true,
        conditionIn: true,
        notes: true,
        returnNotes: true,
        equipment: {
          select: { inventoryNumber: true, name: true, serialNumber: true },
        },
      },
    }),
  ))
    assignments(
      r.id,
      {
        Inventaire: r.equipment.inventoryNumber,
        Équipement: r.equipment.name,
        Série: r.equipment.serialNumber,
        Type: r.kind,
        Attribution: date(r.assignedAt),
        Retour: date(r.returnedAt),
        "Retour prévu": date(r.expectedReturnDate),
        Clôture: r.closureReason,
        "État remis": r.conditionOut,
        "État rendu": r.conditionIn,
        Notes: r.notes,
        "Notes de retour": r.returnNotes,
      },
      ["Notes", "Notes de retour", "Équipement"],
    );
  const licenses = section("licenses", "Licences propres, sans clés");
  for (const r of await rows((a) =>
    tx.license.findMany({
      ...paging(a),
      where: { ...paging(a).where, employeeId },
      select: {
        id: true,
        assignedAt: true,
        revokedAt: true,
        subscription: {
          select: {
            plan: {
              select: { name: true, software: { select: { name: true } } },
            },
          },
        },
      },
    }),
  ))
    licenses(r.id, {
      Logiciel: r.subscription.plan.software.name,
      Offre: r.subscription.plan.name,
      Attribution: date(r.assignedAt),
      Retrait: date(r.revokedAt),
    });
  const access = section(
    "accesses",
    "Accès propres, sans autres bénéficiaires",
  );
  for (const r of await rows((a) =>
    tx.accountAccess.findMany({
      ...paging(a),
      where: { ...paging(a).where, employeeId },
      select: {
        id: true,
        role: true,
        grantedAt: true,
        revokedAt: true,
        account: {
          select: {
            identifier: true,
            isShared: true,
            status: true,
            mfaEnabled: true,
            software: { select: { name: true } },
          },
        },
      },
    }),
  ))
    access(
      r.id,
      {
        Logiciel: r.account.software.name,
        Identifiant: r.account.identifier,
        Partagé: r.account.isShared,
        Statut: r.account.status,
        MFA: r.account.mfaEnabled,
        Rôle: r.role,
        Attribution: date(r.grantedAt),
        Retrait: date(r.revokedAt),
      },
      ["Identifiant", "Rôle"],
    );
  const tickets = section("tickets", "Tickets dont la personne est demandeuse");
  for (const r of await rows((a) =>
    tx.ticket.findMany({
      ...paging(a),
      where: { ...paging(a).where, requesterId: employeeId },
      select: {
        id: true,
        number: true,
        title: true,
        description: true,
        type: true,
        status: true,
        priority: true,
        dueAt: true,
        resolvedAt: true,
        closedAt: true,
        cycleStartedAt: true,
        createdAt: true,
      },
    }),
  ))
    tickets(
      r.id,
      {
        Numéro: r.number,
        Titre: r.title,
        Description: r.description,
        Type: r.type,
        Statut: r.status,
        Priorité: r.priority,
        Échéance: date(r.dueAt),
        Résolution: date(r.resolvedAt),
        Clôture: date(r.closedAt),
        Cycle: date(r.cycleStartedAt),
        Création: date(r.createdAt),
      },
      ["Titre", "Description"],
    );
  const comments = section(
    "comments",
    "Commentaires et notes internes à examiner",
  );
  for (const r of await rows((a) =>
    tx.ticketComment.findMany({
      ...paging(a),
      where: { ...paging(a).where, ticket: { requesterId: employeeId } },
      select: {
        id: true,
        ticketId: true,
        body: true,
        isInternal: true,
        authorId: true,
        createdAt: true,
      },
    }),
  ))
    comments(
      r.id,
      {
        Ticket: r.ticketId,
        Texte: r.body,
        Interne: r.isInternal,
        Auteur: author(r.authorId),
        Date: date(r.createdAt),
      },
      ["Texte"],
    );
  const ticketEvents = section("ticketEvents", "Chronologie des tickets");
  for (const r of await rows((a) =>
    tx.ticketEvent.findMany({
      ...paging(a),
      where: { ...paging(a).where, ticket: { requesterId: employeeId } },
      select: {
        id: true,
        ticketId: true,
        type: true,
        actorId: true,
        metadata: true,
        createdAt: true,
      },
    }),
  ))
    ticketEvents(r.id, {
      Ticket: r.ticketId,
      Type: r.type,
      Auteur: author(r.actorId),
      Date: date(r.createdAt),
      ...safeEventFields(r.metadata),
    });
  const checklists = section("checklists", "Checklists de la personne");
  for (const r of await rows((a) =>
    tx.checklist.findMany({
      ...paging(a),
      where: { ...paging(a).where, employeeId },
      select: {
        id: true,
        title: true,
        description: true,
        type: true,
        status: true,
        referenceDate: true,
        dueDate: true,
        startedAt: true,
        completedAt: true,
        cancelledAt: true,
        createdAt: true,
      },
    }),
  ))
    checklists(
      r.id,
      {
        Titre: r.title,
        Description: r.description,
        Type: r.type,
        Statut: r.status,
        Référence: date(r.referenceDate),
        Échéance: date(r.dueDate),
        Début: date(r.startedAt),
        Fin: date(r.completedAt),
        Annulation: date(r.cancelledAt),
        Création: date(r.createdAt),
      },
      ["Titre", "Description"],
    );
  const items = section("checklistItems", "Tâches et exécution");
  for (const r of await rows((a) =>
    tx.checklistItem.findMany({
      ...paging(a),
      where: { ...paging(a).where, checklist: { employeeId } },
      select: {
        id: true,
        checklistId: true,
        label: true,
        description: true,
        comment: true,
        position: true,
        isRequired: true,
        dueDate: true,
        isDone: true,
        doneAt: true,
        doneById: true,
        assigneeId: true,
        actionKey: true,
      },
    }),
  ))
    items(
      r.id,
      {
        Checklist: r.checklistId,
        Libellé: r.label,
        Description: r.description,
        Commentaire: r.comment,
        Position: r.position,
        Obligatoire: r.isRequired,
        Échéance: date(r.dueDate),
        Validée: r.isDone,
        Validation: date(r.doneAt),
        Validateur: author(r.doneById),
        Responsable: author(r.assigneeId),
        Action: r.actionKey,
      },
      ["Libellé", "Description", "Commentaire"],
    );
  const checklistEvents = section(
    "checklistEvents",
    "Historique des checklists",
  );
  for (const r of await rows((a) =>
    tx.checklistEvent.findMany({
      ...paging(a),
      where: { ...paging(a).where, checklist: { employeeId } },
      select: {
        id: true,
        checklistId: true,
        itemId: true,
        type: true,
        actorId: true,
        message: true,
        createdAt: true,
      },
    }),
  ))
    checklistEvents(
      r.id,
      {
        Checklist: r.checklistId,
        Tâche: r.itemId,
        Type: r.type,
        Auteur: author(r.actorId),
        Message: r.message,
        Date: date(r.createdAt),
      },
      ["Message"],
    );
  const notifications = section(
    "notifications",
    "Notifications propres et livraison",
  );
  for (const r of await rows((a) =>
    tx.notification.findMany({
      ...paging(a),
      where: {
        ...paging(a).where,
        OR: [
          { employeeId },
          ...(uid ? [{ userId: uid }] : []),
          { recipient: { in: emails } },
        ],
      },
      select: {
        id: true,
        channel: true,
        status: true,
        subject: true,
        body: true,
        event: true,
        readAt: true,
        scheduledAt: true,
        sentAt: true,
        completedAt: true,
        attempts: true,
        createdAt: true,
      },
    }),
  ))
    notifications(
      r.id,
      {
        Canal: r.channel,
        Statut: r.status,
        Sujet: r.subject,
        Texte: r.body,
        Événement: r.event,
        Lecture: date(r.readAt),
        Planification: date(r.scheduledAt),
        Envoi: date(r.sentAt),
        Fin: date(r.completedAt),
        Tentatives: r.attempts,
        Création: date(r.createdAt),
      },
      ["Sujet", "Texte"],
    );
  const preferences = section("preferences", "Préférences de notification");
  if (uid) {
    for (const r of await tx.notificationPreference.findMany({
      where: { userId: uid },
      orderBy: [{ event: "asc" }, { channel: "asc" }],
      select: { event: true, channel: true, enabled: true },
    }))
      preferences(`${r.event}-${r.channel}`, {
        Événement: r.event,
        Canal: r.channel,
        Activée: r.enabled,
      });
    const r = await tx.notificationSettings.findUnique({
      where: { userId: uid },
      select: {
        smsQuietEnabled: true,
        smsQuietStart: true,
        smsQuietEnd: true,
        ticketCreatedEmail: true,
      },
    });
    if (r)
      preferences("settings", {
        "Silence SMS": r.smsQuietEnabled,
        "Début (minute de journée Paris)": r.smsQuietStart,
        "Fin (minute de journée Paris)": r.smsQuietEnd,
        "Emails tickets": r.ticketCreatedEmail,
      });
  }
  const retention = section(
    "retention",
    "Décisions de conservation du dossier",
  );
  for (const r of await rows((a) =>
    tx.retentionHold.findMany({
      ...paging(a),
      where: { ...paging(a).where, employeeId },
      select: {
        id: true,
        decision: true,
        reason: true,
        decidedById: true,
        reviewDueAt: true,
        releasedAt: true,
        createdAt: true,
      },
    }),
  ))
    retention(
      r.id,
      {
        Décision: r.decision,
        Justification: r.reason,
        Auteur: author(r.decidedById),
        Réexamen: date(r.reviewDueAt),
        Levée: date(r.releasedAt),
        Création: date(r.createdAt),
      },
      ["Justification"],
    );
  const files = section("files", "Inventaire des pièces jointes à examiner");
  for (const r of await rows((a) =>
    tx.attachment.findMany({
      ...paging(a),
      where: {
        ...paging(a).where,
        OR: [
          { ticket: { requesterId: employeeId } },
          { ticketComment: { ticket: { requesterId: employeeId } } },
          { equipment: { assignments: { some: { employeeId } } } },
          ...(uid ? [{ uploadedById: uid }] : []),
        ],
      },
      select: {
        id: true,
        fileName: true,
        mimeType: true,
        sizeBytes: true,
        sha256: true,
        createdAt: true,
      },
    }),
  )) {
    files(
      r.id,
      {
        Nom: r.fileName,
        Type: r.mimeType,
        Octets: r.sizeBytes,
        SHA256: r.sha256,
        Date: date(r.createdAt),
        "Copie autorisée": true,
      },
      ["Nom"],
    );
    result.reviewItems.push({
      key: `files/${r.id}/copy`,
      section: "files",
      recordId: r.id,
      field: "Copie autorisée",
      value: r.fileName,
      kind: "file",
    });
  }
  const audit = section("audit", "Opérations concernant la personne");
  const owned = result.sections.filter((s) =>
    [
      "assignments",
      "licenses",
      "accesses",
      "tickets",
      "checklists",
      "files",
    ].includes(s.key),
  );
  const types: Record<string, string> = {
    assignments: "EquipmentAssignment",
    licenses: "License",
    accesses: "AccountAccess",
    tickets: "Ticket",
    checklists: "Checklist",
    files: "Attachment",
  };
  for (const r of await rows((a) =>
    tx.auditLog.findMany({
      ...paging(a),
      where: {
        ...paging(a).where,
        NOT: { action: { startsWith: "PRIVACY_" } },
        OR: [
          { entityType: "Employee", entityId: employeeId },
          ...(uid
            ? [{ userId: uid }, { entityType: "User", entityId: uid }]
            : []),
          ...owned.map((s) => ({
            entityType: types[s.key],
            entityId: { in: s.records.map((r) => r.id) },
          })),
        ],
      },
      select: {
        id: true,
        action: true,
        entityType: true,
        createdAt: true,
        userId: true,
      },
    }),
  ))
    audit(r.id, {
      Action: r.action,
      Domaine: r.entityType,
      Auteur: author(r.userId),
      Date: date(r.createdAt),
    });
  if (Buffer.byteLength(JSON.stringify(result)) > 12_000_000)
    throw new ServiceError("PRIVACY_EXPORT_TOO_LARGE", 413);
  return result;
}

function safeEventFields(
  input: Prisma.JsonValue,
): Record<string, PrivacyValue> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const values = new Set([
    "OPEN",
    "IN_PROGRESS",
    "WAITING",
    "RESOLVED",
    "CLOSED",
    "LOW",
    "MEDIUM",
    "HIGH",
    "URGENT",
    "AUTO_CLOSED",
    "REOPENED",
    "DISPUTED",
    "MANUAL",
  ]);
  return Object.fromEntries(
    ["before", "after", "reason"].flatMap((key) =>
      typeof input[key] === "string" && values.has(input[key])
        ? [[key, input[key]]]
        : [],
    ),
  );
}
