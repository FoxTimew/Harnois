import Link from "next/link";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { listLicenses } from "@/server/services/licenses";
import { LicenseCards } from "@/components/software/entitlements";
import { PageHeading } from "@/components/layout/page-heading";
import { TableFilters } from "@/components/data-table/filters";
import { DownloadButton } from "@/components/equipment/download";
import { MutationButton } from "@/components/software/mutation-button";
import { queryString, type SearchParams } from "@/lib/table-query";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, session } = await requirePageUser("/licenses", {
    permission: { action: "read", resource: "licenses" },
  });
  const r = await listLicenses(
      getDb(),
      { userId: user.id, sessionId: session.id },
      await searchParams,
    ),
    manage = user.role === "ADMIN" || user.role === "IT_MANAGER";
  return (
    <section>
      <PageHeading
        eyebrow="LOGICIELS / SIÈGES"
        title="Licences"
        description="Attributions actuelles et historique des retraits."
      >
        {manage && (
          <DownloadButton
            url={"/api/licenses/export?" + queryString(r.query)}
            filename="harnois-licences.csv"
          >
            Exporter en CSV
          </DownloadButton>
        )}
      </PageHeading>
      <TableFilters
        query={r.query}
        fields={[]}
        search
        searchPlaceholder="Nom du logiciel…"
        sortOptions={[{ value: "name", label: "Attributions récentes" }]}
      />
      {manage && r.rows.some((l) => !l.revokedAt) && (
        <div className="mb-4">
          <MutationButton
            kind="revokeLicenses"
            input={{ ids: r.rows.filter((l) => !l.revokedAt).map((l) => l.id) }}
            confirmation="Retirer toutes les licences actives de cette page ?"
          >
            Retirer les licences de cette page
          </MutationButton>
        </div>
      )}
      <LicenseCards rows={r.rows} manage={manage} />
      <nav
        aria-label="Pagination des licences"
        className="mt-6 flex justify-between gap-4 text-sm"
      >
        <span>
          {r.total} licence(s) · Page {r.query.page}
        </span>
        {r.query.page > 1 && (
          <Link
            href={
              "/licenses?" + queryString(r.query, { page: r.query.page - 1 })
            }
          >
            Précédent
          </Link>
        )}
        {r.query.page * r.query.pageSize < r.total && (
          <Link
            href={
              "/licenses?" + queryString(r.query, { page: r.query.page + 1 })
            }
          >
            Suivant
          </Link>
        )}
      </nav>
    </section>
  );
}
