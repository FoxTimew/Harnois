import type { Prisma, ChecklistType } from "../src/generated/prisma/client";
type Item = Pick<
  Prisma.ChecklistTemplateItemCreateWithoutTemplateInput,
  "label" | "isRequired" | "dueOffsetDays" | "defaultAssigneeRole" | "actionKey"
>;
const templates: {
  seedKey: string;
  name: string;
  type: ChecklistType;
  items: Item[];
}[] = [
  {
    seedKey: "harnois-onboarding-v1",
    name: "Arrivée",
    type: "ONBOARDING",
    items: [
      {
        label: "Vérifier la fiche et la date d’arrivée",
        isRequired: true,
        dueOffsetDays: -7,
        defaultAssigneeRole: "IT_MANAGER",
      },
      {
        label: "Inviter dans Harnois",
        isRequired: false,
        dueOffsetDays: -3,
        defaultAssigneeRole: "IT_MANAGER",
        actionKey: "INVITE_EMPLOYEE",
      },
      {
        label: "Préparer le poste de travail",
        isRequired: true,
        dueOffsetDays: -1,
        defaultAssigneeRole: "TECHNICIAN",
      },
      {
        label: "Attribuer le matériel",
        isRequired: true,
        dueOffsetDays: 0,
        defaultAssigneeRole: "TECHNICIAN",
        actionKey: "ASSIGN_EQUIPMENT",
      },
      {
        label: "Attribuer les licences",
        isRequired: false,
        dueOffsetDays: 0,
        defaultAssigneeRole: "IT_MANAGER",
        actionKey: "GRANT_LICENSES",
      },
      {
        label: "Attribuer les accès",
        isRequired: false,
        dueOffsetDays: 0,
        defaultAssigneeRole: "IT_MANAGER",
        actionKey: "GRANT_ACCOUNT_ACCESSES",
      },
      {
        label: "Remettre les consignes et vérifier le fonctionnement",
        isRequired: true,
        dueOffsetDays: 0,
        defaultAssigneeRole: "TECHNICIAN",
      },
    ],
  },
  {
    seedKey: "harnois-offboarding-v1",
    name: "Départ",
    type: "OFFBOARDING",
    items: [
      {
        label: "Vérifier la date et préparer le départ",
        isRequired: true,
        dueOffsetDays: -7,
        defaultAssigneeRole: "IT_MANAGER",
      },
      {
        label: "Récupérer le matériel ou déclarer sa perte",
        isRequired: true,
        dueOffsetDays: 0,
        defaultAssigneeRole: "TECHNICIAN",
        actionKey: "RETURN_ALL_EQUIPMENT",
      },
      {
        label: "Retirer toutes les licences",
        isRequired: true,
        dueOffsetDays: 0,
        defaultAssigneeRole: "IT_MANAGER",
        actionKey: "REVOKE_ALL_LICENSES",
      },
      {
        label: "Révoquer tous les accès",
        isRequired: true,
        dueOffsetDays: 0,
        defaultAssigneeRole: "IT_MANAGER",
        actionKey: "REVOKE_ALL_ACCESSES",
      },
      {
        label: "Désactiver le compte Harnois",
        isRequired: true,
        dueOffsetDays: 0,
        defaultAssigneeRole: "ADMIN",
        actionKey: "DEACTIVATE_USER",
      },
      {
        label: "Archiver les documents de restitution",
        isRequired: false,
        dueOffsetDays: 1,
        defaultAssigneeRole: "TECHNICIAN",
      },
    ],
  },
];
/** Create-only, including inactive/renamed templates; never upsert user customizations. */
export async function seedChecklists(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('harnois:checklist-seed', 0))`;
  const results: { name: string; result: string }[] = [];
  for (const t of templates) {
    const existing = await tx.checklistTemplate.findFirst({
      where: { OR: [{ seedKey: t.seedKey }, { name: t.name }] },
      select: { seedKey: true },
    });
    if (existing) {
      results.push({
        name: t.name,
        result: existing.seedKey === t.seedKey ? "preserved" : "name-conflict",
      });
      continue;
    }
    const { items, ...data } = t;
    await tx.checklistTemplate.create({
      data: {
        ...data,
        items: { create: items.map((i, position) => ({ ...i, position })) },
      },
    });
    results.push({ name: t.name, result: "created" });
  }
  return results;
}
