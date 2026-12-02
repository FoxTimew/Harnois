import { SoftwareInitials } from "./tables";
import Link from "next/link";
import type { listLicenses } from "@/server/services/licenses";
import type { employeeAccounts } from "@/server/services/account-accesses";
import { subscriptionStatusLabels } from "@/lib/subscription-status";
import {
  licenseRemovalReminder,
  accessRemovalReminder,
} from "@/lib/software-validation";
import { formatDate } from "@/lib/format";
import { MutationButton } from "./mutation-button";
export function LicenseCards({
  rows,
  manage = false,
  personal = false,
}: {
  rows: Awaited<ReturnType<typeof listLicenses>>["rows"];
  manage?: boolean;
  personal?: boolean;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {!rows.length && (
        <p className="p-5 text-sm text-muted-foreground">
          Aucune licence attribuée.
        </p>
      )}
      {rows.map((r) => (
        <article key={r.id} className="rounded-2xl border bg-card p-5">
          <div className="flex items-center gap-3">
            <SoftwareInitials name={r.software.name} logo={r.software.logo} />
            <h3 className="font-semibold">{r.software.name}</h3>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {r.planName}
            {r.employee
              ? ` · ${r.employee.firstName} ${r.employee.lastName}`
              : ""}
          </p>
          <p className="mt-4 text-sm">
            {r.revokedAt
              ? "Retirée"
              : r.active
                ? "Licence active"
                : "Licence inactive"}{" "}
            · {subscriptionStatusLabels[r.status]}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Attribuée le {formatDate(r.assignedAt, false)}
            {r.revokedAt
              ? ` · Retirée le ${formatDate(r.revokedAt, false)}`
              : ""}
          </p>
          {!personal && (
            <Link
              href={"/licenses/" + r.id}
              className="my-3 inline-block text-sm text-primary hover:underline"
            >
              Consulter la licence →
            </Link>
          )}
          {manage && !r.revokedAt && (
            <MutationButton
              kind="revokeLicenses"
              input={{ ids: [r.id] }}
              confirmation="Retirer cette licence dans Harnois ?"
            >
              Retirer la licence
            </MutationButton>
          )}
          {manage && r.revokedAt && (
            <p className="mt-3 text-xs text-muted-foreground">
              {licenseRemovalReminder}
            </p>
          )}
        </article>
      ))}
    </div>
  );
}
export function AccountCards({
  rows,
  manage = false,
  personal = false,
}: {
  rows: Awaited<ReturnType<typeof employeeAccounts>>;
  manage?: boolean;
  personal?: boolean;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {!rows.length && (
        <p className="p-5 text-sm text-muted-foreground">
          Aucun accès attribué.
        </p>
      )}
      {rows.map((r) => (
        <article key={r.id} className="rounded-2xl border bg-card p-5">
          <div className="flex items-center gap-3">
            <SoftwareInitials
              name={r.account.software.name}
              logo={r.account.software.logo}
            />
            <h3 className="font-semibold">{r.account.software.name}</h3>
          </div>
          <p className="mt-1 text-sm break-all">{r.account.identifier}</p>
          <p className="mt-3 text-sm text-muted-foreground">
            {r.role ?? "Rôle non renseigné"} ·{" "}
            {r.revokedAt
              ? "Accès retiré"
              : r.account.status === "ACTIVE"
                ? "Accès actif"
                : "Compte inactif"}
          </p>
          {r.account.url && (
            <a
              href={r.account.url}
              target="_blank"
              rel="noopener noreferrer"
              className="my-3 inline-block text-sm text-primary"
            >
              Ouvrir la plateforme ↗
            </a>
          )}
          {!personal && (
            <Link
              href={"/accounts/" + r.accountId}
              className="my-3 ml-3 inline-block text-sm text-primary"
            >
              Fiche du compte →
            </Link>
          )}
          {manage && !r.revokedAt && (
            <MutationButton
              kind="revokeAccesses"
              input={{ ids: [r.id] }}
              confirmation="Retirer cet accès dans Harnois ?"
            >
              Retirer l’accès
            </MutationButton>
          )}
          {manage && r.revokedAt && (
            <p className="mt-3 text-xs text-muted-foreground">
              {accessRemovalReminder}
            </p>
          )}
        </article>
      ))}
    </div>
  );
}
