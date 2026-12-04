import type { PrismaClient } from "@/generated/prisma/client";
import { normalizeSearch } from "@/lib/search-text";
import { addCivilDays } from "@/lib/date-only";
export async function createDashboardScenario(
  db: PrismaClient,
  prefix: string,
  today: string,
  email: () => string,
) {
  const org = await db.organization.create({
      data: { name: prefix + " Organisation fictive" },
    }),
    otherOrg = await db.organization.create({
      data: { name: prefix + " Boréal" },
    });
  const location = await db.location.create({
      data: { name: prefix + " Paris" },
    }),
    department = await db.department.create({
      data: { name: prefix + " IT", organizationId: org.id },
    });
  const emp = await db.employee.create({
    data: {
      firstName: "Céline",
      lastName: prefix,
      email: email(),
      searchText: normalizeSearch("Céline " + prefix),
      organizationId: org.id,
      departmentId: department.id,
      locationId: location.id,
      status: "ACTIVE",
    },
  });
  const left = await db.employee.create({
    data: {
      firstName: "Émile",
      lastName: prefix,
      email: email(),
      searchText: normalizeSearch("Émile " + prefix),
      organizationId: org.id,
      status: "LEFT",
    },
  });
  const other = await db.employee.create({
    data: {
      firstName: "Anaïs",
      lastName: prefix,
      email: email(),
      searchText: normalizeSearch("Anaïs " + prefix),
      organizationId: otherOrg.id,
      status: "ACTIVE",
    },
  });
  const category = await db.category.create({
    data: { name: prefix + " Portables" },
  });
  const equipment = await db.equipment.create({
    data: {
      name: prefix + " Ordinateur",
      assetTag: "P08-" + randomUUID(),
      searchText: normalizeSearch(prefix + " Ordinateur"),
      categoryId: category.id,
      status: "ASSIGNED",
      purchasePrice: "1200",
      purchaseDate: new Date(today),
      depreciationMonths: 36,
      warrantyEndDate: new Date(addCivilDays(today, 60)),
    },
  });
  const loan = await db.equipment.create({
    data: {
      name: prefix + " Prêt",
      assetTag: "P08-" + randomUUID(),
      searchText: normalizeSearch(prefix + " Prêt"),
      categoryId: category.id,
      status: "LOANED",
      warrantyEndDate: new Date(addCivilDays(today, 61)),
    },
  });
  await db.equipmentAssignment.create({
    data: { equipmentId: equipment.id, employeeId: left.id },
  });
  await db.equipmentAssignment.create({
    data: {
      equipmentId: loan.id,
      employeeId: emp.id,
      kind: "LOAN",
      expectedReturnDate: new Date(addCivilDays(today, -1)),
    },
  });
  const software = await db.software.create({
    data: {
      name: prefix + " Édition",
      vendor: "Éditeur",
      searchText: normalizeSearch(prefix + " Édition Éditeur"),
    },
  });
  const plan = await db.softwarePlan.create({
    data: { softwareId: software.id, name: "Standard" },
  });
  const sub = await db.subscription.create({
    data: {
      planId: plan.id,
      organizationId: org.id,
      seats: 3,
      unitPrice: "10.00",
      startDate: new Date(addCivilDays(today, -400)),
      renewalDate: new Date(today),
      autoRenew: true,
    },
  });
  const expired = await db.subscription.create({
    data: {
      planId: plan.id,
      organizationId: org.id,
      seats: 1,
      unitPrice: "99",
      startDate: new Date(addCivilDays(today, -400)),
      endDate: new Date(addCivilDays(today, -1)),
      autoRenew: false,
    },
  });
  const oneTime = await db.subscription.create({
    data: {
      planId: plan.id,
      organizationId: otherOrg.id,
      seats: 1,
      unitPrice: "250",
      billingCycle: "ONE_TIME",
      startDate: new Date(today),
      autoRenew: false,
    },
  });
  for (const [subscriptionId, employeeId] of [
    [sub.id, emp.id],
    [sub.id, left.id],
    [expired.id, left.id],
  ])
    await db.license.create({ data: { subscriptionId, employeeId } });
  const account = await db.softwareAccount.create({
    data: {
      softwareId: software.id,
      identifier: prefix + " partagé",
      searchText: normalizeSearch(prefix + " partagé"),
      isShared: true,
      mfaEnabled: false,
    },
  });
  for (const employeeId of [emp.id, left.id, other.id])
    await db.accountAccess.create({
      data: { accountId: account.id, employeeId },
    });
  const supplier = await db.supplier.create({
    data: {
      name: prefix + " Énergie",
      searchText: normalizeSearch(prefix + " Énergie"),
    },
  });
  const invoice = await db.invoice.create({
    data: {
      number: prefix + " F001",
      searchText: normalizeSearch(prefix + " F001"),
      supplierId: supplier.id,
      issueDate: new Date(addCivilDays(today, -2)),
      dueDate: new Date(addCivilDays(today, -1)),
      amountExclTax: "100",
      taxAmount: "20",
      amountInclTax: "120",
    },
  });
  await db.invoice.create({
    data: {
      number: prefix + " ANNULEE",
      searchText: normalizeSearch(prefix + " ANNULEE"),
      supplierId: supplier.id,
      issueDate: new Date(today),
      amountExclTax: "9999",
      taxAmount: "0",
      amountInclTax: "9999",
      status: "CANCELLED",
    },
  });
  return {
    org,
    otherOrg,
    location,
    department,
    emp,
    left,
    other,
    category,
    equipment,
    loan,
    software,
    plan,
    sub,
    expired,
    oneTime,
    account,
    supplier,
    invoice,
  };
}
import { randomUUID } from "node:crypto";
