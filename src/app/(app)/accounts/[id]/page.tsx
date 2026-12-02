import Link from "next/link";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { softwareAccountDetail } from "@/server/services/software-accounts";
import { entitlementEmployeeOptions } from "@/server/services/licenses";
import { pageRecord } from "@/server/page-record";
import { PageHeading } from "@/components/layout/page-heading";
import { buttonVariants } from "@/components/ui/button";
import { GrantPanel } from "@/components/software/grant-panel";
import { MutationButton } from "@/components/software/mutation-button";
import { reviewLabels } from "@/lib/software-validation";
import { formatDate } from "@/lib/format";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params,
    { user, session } = await requirePageUser("/accounts/" + id, {
      permission: { action: "read", resource: "accounts" },
    });
  const actor = { userId: user.id, sessionId: session.id },
    r = await pageRecord(() => softwareAccountDetail(getDb(), actor, id)),
    manage = user.role === "ADMIN" || user.role === "IT_MANAGER",
    employees = manage ? await entitlementEmployeeOptions(getDb(), actor) : [];
  return (
    <section>
      <PageHeading
        eyebrow="COMPTES / FICHE"
        title={r.identifier}
        description={r.software.name}
      >
        {manage && r.status !== "DELETED" && (
          <Link
            className={buttonVariants({ variant: "outline" })}
            href={`/accounts/${id}/edit`}
          >
            Modifier
          </Link>
        )}
      </PageHeading>
      <div className="mb-6 rounded-2xl border bg-card p-6">
        <p>
          {r.isShared ? "Compte partagé" : "Compte personnel"} ·{" "}
          {r.status === "ACTIVE"
            ? "Actif"
            : r.status === "SUSPENDED"
              ? "Suspendu"
              : "Archivé"}{" "}
          · MFA {r.mfaEnabled ? "activée" : "absente"}
        </p>
        <p className="mt-3 text-sm text-muted-foreground">
          Dernière revue : {formatDate(r.lastReviewedAt)}
        </p>
        <ul className="my-4 space-y-2">
          {r.reasons.map((reason) => (
            <li key={reason} className="text-sm text-warning">
              {reviewLabels[reason]}
            </li>
          ))}
        </ul>
        <p className="text-sm">
          Gestionnaire de mots de passe :{" "}
          {r.passwordManagerLocation ?? "Emplacement non renseigné"}
        </p>
        <p className="mt-3 text-sm whitespace-pre-wrap">{r.notes}</p>
        {manage && r.status !== "DELETED" && (
          <div className="mt-4">
            <MutationButton kind="review" input={id}>
              Marquer comme revu
            </MutationButton>
          </div>
        )}
      </div>
      <h2 className="mb-4 text-xl font-semibold">Accès et historique</h2>
      {manage && r.used > 0 && (
        <div className="mb-4">
          <MutationButton
            kind="revokeAccesses"
            input={{
              ids: r.accesses
                .filter((a) => !a.revokedAt)
                .slice(0, 100)
                .map((a) => a.id),
            }}
            confirmation={
              r.used > 100
                ? "Retirer les 100 premiers accès actifs à ce compte ? Les suivants resteront accessibles."
                : "Retirer tous les accès actifs à ce compte ?"
            }
          >
            {r.used > 100
              ? "Retirer les 100 premiers accès"
              : "Retirer tous les accès"}
          </MutationButton>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {r.accesses.map((a) => (
          <article key={a.id} className="rounded-xl border bg-card p-5">
            <Link
              className="font-medium text-primary"
              href={"/employees/" + a.employeeId}
            >
              {a.employee.firstName} {a.employee.lastName}
            </Link>
            <p className="my-3 text-sm">
              {a.role ?? "Rôle non renseigné"} ·{" "}
              {a.revokedAt ? "Accès retiré" : "Accès actif"}
              {a.employee.status === "LEFT" ? " · Employé parti" : ""}
            </p>
            <p className="mb-3 text-xs text-muted-foreground">
              Accordé le {formatDate(a.grantedAt, false)}
            </p>
            {manage && !a.revokedAt && (
              <MutationButton
                kind="revokeAccesses"
                input={{ ids: [a.id] }}
                confirmation="Retirer cet accès dans Harnois ?"
              >
                Retirer l’accès
              </MutationButton>
            )}
          </article>
        ))}
      </div>
      {manage && r.status === "ACTIVE" && (
        <div className="mt-6">
          <GrantPanel
            kind="accesses"
            parentId={id}
            employees={employees.filter(
              (e) =>
                !r.accesses.some((a) => a.employeeId === e.id && !a.revokedAt),
            )}
          />
        </div>
      )}
    </section>
  );
}
