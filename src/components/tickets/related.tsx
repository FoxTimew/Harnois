import Link from "next/link";
import { getDb } from "@/server/db";
import type { Actor } from "@/server/auth/service-access";
import { listTickets } from "@/server/services/tickets";
import {
  ticketPriorityLabels,
  ticketStatusLabels,
} from "@/lib/ticket-validation";
import { queryString } from "@/lib/table-query";
export async function RelatedTickets({
  actor,
  filters = {},
}: {
  actor: Actor;
  filters?: { requesterId?: string; equipmentId?: string; mine?: "true" };
}) {
  const result = await listTickets(getDb(), actor, {
    ...filters,
    pageSize: 10,
  });
  return (
    <section className="rounded-2xl border bg-card p-5 sm:p-8">
      <h2 className="mb-5 text-lg font-semibold">Tickets ({result.total})</h2>
      {result.rows.length ? (
        <ul className="divide-y">
          {result.rows.map((row) => (
            <li key={row.id} className="py-4 first:pt-0">
              <Link
                href={"/tickets/" + row.id}
                className="font-medium text-primary hover:underline"
              >
                #{row.number} · {row.title}
              </Link>
              <p className="mt-2 text-sm text-muted-foreground">
                {ticketStatusLabels[row.status]} ·{" "}
                {ticketPriorityLabels[row.priority]}
                {row.overdue ? " · En retard" : ""}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          Aucun ticket accessible pour cette sélection.
        </p>
      )}
      <Link
        href={"/tickets?" + queryString(filters)}
        className="mt-5 inline-block text-sm text-primary hover:underline"
      >
        Voir tous les tickets correspondants →
      </Link>
      {result.total > result.rows.length && (
        <p className="mt-2 text-xs text-muted-foreground">
          Les dix plus récents sont affichés ici.
        </p>
      )}
    </section>
  );
}
