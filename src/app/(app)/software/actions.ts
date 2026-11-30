"use server";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/server/auth/require-user";
import { getDb } from "@/server/db";
import { recordId } from "@/lib/admin-validation";
import {
  softwareMutationSchema,
  planMutationSchema,
  subscriptionMutationSchema,
  accountMutationSchema,
  licenseGrantSchema,
  accessGrantSchema,
  revokeSchema,
  licenseKeySchema,
  departureEntitlementsSchema,
  licenseRemovalReminder,
  accessRemovalReminder,
} from "@/lib/software-validation";
import { mutateSoftware } from "@/server/services/software";
import { mutatePlan } from "@/server/services/software-plans";
import { mutateSubscription } from "@/server/services/subscriptions";
import {
  grantLicenses,
  revokeLicenses,
  saveLicenseKey,
} from "@/server/services/licenses";
import {
  mutateSoftwareAccount,
  reviewSoftwareAccount,
} from "@/server/services/software-accounts";
import {
  grantAccountAccesses,
  revokeAccountAccesses,
} from "@/server/services/account-accesses";
import { revokeEmployeeEntitlements } from "@/server/services/employee-entitlements";
import { actionError, type ActionResult } from "@/lib/action-result";
const schemas = {
  software: softwareMutationSchema,
  plan: planMutationSchema,
  subscription: subscriptionMutationSchema,
  account: accountMutationSchema,
  grantLicenses: licenseGrantSchema,
  revokeLicenses: revokeSchema,
  key: licenseKeySchema,
  grantAccesses: accessGrantSchema,
  revokeAccesses: revokeSchema,
  review: recordId,
  departure: departureEntitlementsSchema,
};
export async function softwareAction(
  kind: keyof typeof schemas,
  input: unknown,
): Promise<ActionResult & { id?: string; checklist?: string[] }> {
  try {
    const operation = z
      .enum(
        Object.keys(schemas) as [
          keyof typeof schemas,
          ...(keyof typeof schemas)[],
        ],
      )
      .parse(kind);
    const data = schemas[operation].parse(input);
    const target = typeof data === "object" && data !== null ? data : {};
    const resource =
      operation === "software" || operation === "plan"
        ? "software"
        : operation === "subscription"
          ? "subscriptions"
          : ["account", "grantAccesses", "revokeAccesses", "review"].includes(
                operation,
              )
            ? "accounts"
            : "licenses";
    const action =
      operation === "key"
        ? "licenses:reveal-key"
        : operation === "review"
          ? "accounts:review"
          : ["revokeLicenses", "revokeAccesses", "departure"].includes(
                operation,
              ) ||
              ("operation" in target && target.operation === "delete")
            ? "archive"
            : "id" in target
              ? "update"
              : "create";
    const { user, session } = await requireUser({
      headers: await headers(),
      permission: { action, resource },
      fresh: operation === "key",
    });
    const db = getDb(),
      actor = { userId: user.id, sessionId: session.id };
    let result: { id?: string; checklist?: string[] } | void = undefined;
    switch (operation) {
      case "software":
        result = await mutateSoftware(db, actor, data);
        break;
      case "plan":
        result = await mutatePlan(db, actor, data);
        break;
      case "subscription":
        result = await mutateSubscription(db, actor, data);
        break;
      case "account":
        result = await mutateSoftwareAccount(db, actor, data);
        break;
      case "grantLicenses":
        await grantLicenses(db, actor, data);
        break;
      case "revokeLicenses":
        await revokeLicenses(db, actor, data);
        break;
      case "key":
        await saveLicenseKey(db, actor, data);
        break;
      case "grantAccesses":
        await grantAccountAccesses(db, actor, data);
        break;
      case "revokeAccesses":
        await revokeAccountAccesses(db, actor, data);
        break;
      case "review":
        await reviewSoftwareAccount(db, actor, data);
        break;
      case "departure":
        result = await revokeEmployeeEntitlements(db, actor, data);
        break;
    }
    for (const path of [
      "/software",
      "/subscriptions",
      "/licenses",
      "/accounts",
      "/employees",
      "/my-software",
      "/my-accounts",
    ])
      revalidatePath(path, "layout");
    return {
      ...result,
      success:
        operation === "departure"
          ? `${licenseRemovalReminder} ${accessRemovalReminder}`
          : operation === "revokeLicenses"
            ? licenseRemovalReminder
            : operation === "revokeAccesses"
              ? accessRemovalReminder
              : "Modification enregistrée.",
    };
  } catch (error) {
    return actionError(error);
  }
}
