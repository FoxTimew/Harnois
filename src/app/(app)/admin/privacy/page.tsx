import Link from "next/link";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { getServerEnv } from "@/server/env";
import {
  listRetention,
  retentionPermission,
} from "@/server/services/privacy-retention";
import { MfaService } from "@/server/services/mfa";
import { privacyNotice } from "@/server/privacy/notice";
import { PageHeading } from "@/components/layout/page-heading";
import { RetentionForm } from "@/components/privacy/retention-form";
import { formatDate } from "@/lib/format";
import { erasureLabels } from "@/lib/privacy-erasure";
export default async function PrivacyAdministration({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const { user, session } = await requirePageUser("/admin/privacy", {
    permission: retentionPermission,
  });
  const actor = { userId: user.id, sessionId: session.id };
  const params = await searchParams;
  const data = await listRetention(
    getDb(),
    actor,
    /^\d+$/.test(params.page ?? "") ? Number(params.page) : 1,
  );
  const notice = await privacyNotice(),
    env = getServerEnv();
  return (
    <section className="max-w-5xl space-y-6">
      <PageHeading
        eyebrow="ADMINISTRATION · CONFIDENTIALITÉ"
        title="Conservation des données"
        description="Revue annuelle des archives et exceptions de conservation documentées."
      />
      {!notice.configured && (
        <p
          role="alert"
          className="rounded-xl border border-amber-500 p-4 text-sm"
        >
          La notice de données personnelles n’est pas configurée. Renseignez
          PRIVACY_NOTICE_PATH.{" "}
          <Link className="underline" href="/privacy">
            Voir la notice
          </Link>
        </p>
      )}
      <p className="rounded-xl border bg-card p-4 text-sm leading-6">
        Journal : {env.AUDIT_RETENTION_MONTHS} mois. Notifications terminales :{" "}
        {env.NOTIFICATION_RETENTION_DAYS} jours ; non lues :{" "}
        {env.NOTIFICATION_UNREAD_RETENTION_MONTHS} mois. Les échecs et envois
        incertains attendent une résolution ADMIN. Les événements métier restent
        conservés ; la revue ne justifie pas une conservation illimitée.
      </p>
      <h2 className="text-xl font-semibold">Gels de purge actifs</h2>
      {!data.holds.length && (
        <p className="text-sm text-muted-foreground">Aucun gel global.</p>
      )}
      {data.holds.map((h) => (
        <article key={h.id} className="rounded-xl border p-4">
          <h3 className="font-medium">
            {h.scope === "AUDIT"
              ? "Journal d’audit entier"
              : "Toutes les notifications"}
          </h3>
          <p className="mt-2 text-sm break-words whitespace-pre-wrap">
            {h.reason}
          </p>
          <p className="mt-2 text-sm">
            À revoir le {formatDate(h.reviewDueAt, false)}
          </p>
        </article>
      ))}
      <h2 className="text-xl font-semibold">Archives des employés partis</h2>
      <p className="text-sm">
        {data.total} dossier(s). La décision suivante ne modifie aucun
        historique ni aucun montant.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {data.employees.map((e) => (
          <article className="rounded-xl border bg-card p-4" key={e.id}>
            <h3 className="font-semibold">
              {e.firstName} {e.lastName}
            </h3>
            <p className="my-2 text-sm">
              {e.privacyOperations[0]
                ? erasureLabels[e.privacyOperations[0].status]
                : e.ageEligible
                  ? "Durée de conservation atteinte · effacement à examiner. "
                  : ""}
              {e.reviewRequired ? "À examiner" : "Revue à jour"}
              {e.retentionHolds[0]
                ? ` · Prochain examen : ${formatDate(e.retentionHolds[0].reviewDueAt, false)}`
                : " · Aucune décision"}
            </p>
            {e.retentionHolds[0] && (
              <p className="mb-3 text-sm break-words">
                {e.retentionHolds[0].reason}
              </p>
            )}
            <Link
              className="inline-block min-h-11 text-sm text-primary underline"
              href={`/employees/${e.id}/privacy`}
            >
              Examiner / exporter / effacer le dossier
            </Link>
          </article>
        ))}
      </div>
      <nav aria-label="Pages des archives" className="flex gap-4 text-sm">
        {data.page > 1 && (
          <Link className="min-h-11 underline" href={`?page=${data.page - 1}`}>
            Précédent
          </Link>
        )}
        <span>Page {data.page}</span>
        {data.page * 25 < data.total && (
          <Link className="min-h-11 underline" href={`?page=${data.page + 1}`}>
            Suivant
          </Link>
        )}
      </nav>
      <RetentionForm
        initialMfa={await new MfaService().status(actor)}
        employees={data.employees}
      />
    </section>
  );
}
