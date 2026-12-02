import Link from "next/link";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { listTickets, ticketOptions } from "@/server/services/tickets";
import { PageHeading } from "@/components/layout/page-heading";
import { buttonVariants } from "@/components/ui/button";
import { TicketTable } from "@/components/tickets/table";
import { queryString, type SearchParams } from "@/lib/table-query";
export default async function TicketsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, session } = await requirePageUser("/tickets"),
    actor = { userId: user.id, sessionId: session.id },
    params = await searchParams;
  const result = await listTickets(getDb(), actor, params),
    options = await ticketOptions(getDb(), actor, "", "filter");
  return (
    <>
      <PageHeading
        title={
          user.role === "EMPLOYEE" || params.mine === "true"
            ? "Mes tickets"
            : "Tickets"
        }
        description="Demandes, incidents et suivi de l’équipe IT."
      />
      <div className="mb-6 flex flex-wrap gap-3">
        {(result.it || result.linked) && (
          <Link className={buttonVariants()} href="/tickets/new">
            Nouveau ticket
          </Link>
        )}
        {result.it && (
          <>
            <Link
              className={buttonVariants({ variant: "outline" })}
              href="/tickets"
            >
              Tous les tickets
            </Link>
            <Link
              className={buttonVariants({ variant: "outline" })}
              href="/tickets?mine=true"
            >
              Mes tickets
            </Link>
            <Link
              className={buttonVariants({ variant: "outline" })}
              href="/tickets?assignedToMe=true"
            >
              Assignés à moi
            </Link>
          </>
        )}
      </div>
      {!result.linked && !result.it && (
        <p className="mb-5 text-muted-foreground">
          Votre compte n’est pas lié à une fiche employé. Contactez l’équipe IT.
        </p>
      )}
      <TicketTable
        key={queryString(result.query)}
        result={result}
        options={options}
      />
    </>
  );
}
