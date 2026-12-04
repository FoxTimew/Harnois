import Link from "next/link";
import { RelatedTickets } from "@/components/tickets/related";
import { connection } from "next/server";
import { Monitor, Layers, KeyRound, ArrowUpRight } from "lucide-react";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { mySpace } from "@/server/services/my-space";
import { PageHeading } from "@/components/layout/page-heading";
import { buttonVariants } from "@/components/ui/button";
import { displayCivilDate } from "@/lib/date-only";
import { subscriptionStatusLabels } from "@/lib/subscription-status";
import { queryString, type SearchParams } from "@/lib/table-query";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await connection();
  const { user, session } = await requirePageUser("/my-space");
  const d = await mySpace(
    getDb(),
    { userId: user.id, sessionId: session.id },
    await searchParams,
  );
  function pages(
    key: "equipmentPage" | "licensePage" | "accountPage",
    more: boolean,
  ) {
    return (
      <div className="mt-5 flex justify-between text-sm">
        {d.query[key] > 1 && (
          <Link
            className="text-primary"
            href={
              "/my-space?" + queryString(d.query, { [key]: d.query[key] - 1 })
            }
          >
            Précédent
          </Link>
        )}
        {more && (
          <Link
            className="ml-auto text-primary"
            href={
              "/my-space?" + queryString(d.query, { [key]: d.query[key] + 1 })
            }
          >
            Suivant
          </Link>
        )}
      </div>
    );
  }
  return (
    <section>
      <PageHeading
        eyebrow="VOTRE QUOTIDIEN"
        title="Mon espace"
        description={`Bonjour ${user.name}. Retrouvez le matériel et les accès qui vous sont confiés.`}
      >
        {d.linked && (
          <Link className={buttonVariants()} href="/tickets/new">
            Nouveau ticket
          </Link>
        )}
        <Link
          className={buttonVariants({ variant: "outline" })}
          href="/profile/security"
        >
          Sécurité du compte
        </Link>
      </PageHeading>
      {!d.linked ? (
        <div className="rounded-2xl border bg-card p-6">
          <h2 className="text-lg font-semibold">
            Votre fiche employé n’est pas encore liée
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Contactez votre équipe IT pour retrouver ici vos équipements,
            logiciels et comptes.
          </p>
        </div>
      ) : (
        <>
          {(d.query.softwareId || d.query.accountId) && (
            <p className="mb-5 text-sm">
              Résultats liés à votre recherche.{" "}
              <Link className="text-primary underline" href="/my-space">
                Tout afficher
              </Link>
            </p>
          )}
          <div className="grid items-start gap-6 xl:grid-cols-3">
            <section className="rounded-2xl border bg-card p-5">
              <h2 className="mb-5 flex items-center gap-2 text-lg font-semibold">
                <Monitor className="size-5 text-primary" />
                Mon matériel
              </h2>
              <ul className="space-y-3">
                {d.equipment.map((r) => (
                  <li key={r.id} className="rounded-xl bg-muted/60 p-4">
                    <Link
                      className="flex justify-between gap-3 font-medium"
                      href={"/equipment/" + r.equipment.id}
                    >
                      {r.equipment.name}
                      <ArrowUpRight className="size-4 shrink-0 text-primary" />
                    </Link>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {r.equipment.assetTag}
                    </p>
                    <p className="mt-3 text-xs">
                      {r.kind === "LOAN"
                        ? "Prêt · retour prévu le " +
                          displayCivilDate(r.expectedReturnDate)
                        : "Affectation permanente"}
                    </p>
                  </li>
                ))}
              </ul>
              {!d.equipment.length && (
                <p className="text-sm text-muted-foreground">
                  Aucun matériel en cours.
                </p>
              )}
              {pages("equipmentPage", d.more.equipment)}
              <Link
                className="mt-5 block text-sm text-primary"
                href="/my-equipment"
              >
                Voir mon historique →
              </Link>
            </section>
            <section className="rounded-2xl border bg-card p-5">
              <h2 className="mb-5 flex items-center gap-2 text-lg font-semibold">
                <Layers className="size-5 text-primary" />
                Mes logiciels
              </h2>
              <ul className="space-y-3">
                {d.licenses.map((r) => (
                  <li key={r.id} className="rounded-xl bg-muted/60 p-4">
                    <p className="font-medium">{r.name}</p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {r.plan}
                    </p>
                    <p className="mt-3 text-xs">
                      {subscriptionStatusLabels[r.status]}
                      {!r.usable ? " · Licence inactive" : ""}
                    </p>
                  </li>
                ))}
              </ul>
              {!d.licenses.length && (
                <p className="text-sm text-muted-foreground">
                  Aucune licence en cours.
                </p>
              )}
              {pages("licensePage", d.more.licenses)}
              <Link
                className="mt-5 block text-sm text-primary"
                href="/my-software"
              >
                Voir mes licences et leur historique →
              </Link>
            </section>
            <section className="rounded-2xl border bg-card p-5">
              <h2 className="mb-5 flex items-center gap-2 text-lg font-semibold">
                <KeyRound className="size-5 text-primary" />
                Mes comptes
              </h2>
              <ul className="space-y-3">
                {d.accounts.map((r) => (
                  <li key={r.id} className="rounded-xl bg-muted/60 p-4">
                    <p className="font-medium">{r.account.software.name}</p>
                    <p className="mt-2 text-xs break-all text-muted-foreground">
                      {r.account.identifier}
                    </p>
                    <p className="mt-3 text-xs">
                      {r.account.status === "ACTIVE" ? "Actif" : "Inactif"} ·{" "}
                      {r.account.mfaEnabled
                        ? "MFA activée"
                        : "MFA non déclarée"}
                    </p>
                    {r.account.url && (
                      <a
                        href={r.account.url}
                        rel="noopener noreferrer"
                        target="_blank"
                        className="mt-3 inline-block text-xs text-primary"
                      >
                        Ouvrir la plateforme ↗
                      </a>
                    )}
                  </li>
                ))}
              </ul>
              {!d.accounts.length && (
                <p className="text-sm text-muted-foreground">
                  Aucun compte en cours.
                </p>
              )}
              {pages("accountPage", d.more.accounts)}
              <Link
                className="mt-5 block text-sm text-primary"
                href="/my-accounts"
              >
                Voir mes accès et leur historique →
              </Link>
            </section>
          </div>
          <div className="mt-6">
            <RelatedTickets
              actor={{ userId: user.id, sessionId: session.id }}
              filters={{ mine: "true" }}
            />
          </div>
        </>
      )}
    </section>
  );
}
