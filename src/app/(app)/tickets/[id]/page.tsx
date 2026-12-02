import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { ticketDetail, ticketOptions } from "@/server/services/tickets";
import { ServiceError } from "@/server/services/errors";
import { PageHeading } from "@/components/layout/page-heading";
import {
  ticketStatusLabels,
  ticketPriorityLabels,
  ticketTypeLabels,
} from "@/lib/ticket-validation";
import { TicketActions } from "@/components/tickets/actions";
import { TicketCommentForm } from "@/components/tickets/comment-form";
import { TicketTimeline } from "@/components/tickets/timeline";
import { AttachmentGallery } from "@/components/attachments/gallery";
import { ticketDate } from "@/components/tickets/client";
import type { SearchParams } from "@/lib/table-query";
export default async function TicketPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params,
    { user, session } = await requirePageUser("/tickets/" + id),
    actor = { userId: user.id, sessionId: session.id },
    query = await searchParams;
  const page = /^\d+$/.test(String(query.eventPage ?? ""))
    ? Math.max(1, Math.min(1_000_000, Number(query.eventPage)))
    : 1;
  let row;
  try {
    row = await ticketDetail(getDb(), actor, id, page);
  } catch (e) {
    if (e instanceof ServiceError && e.status === 404) notFound();
    if (e instanceof ServiceError && e.status === 403) redirect("/forbidden");
    throw e;
  }
  const options = row.it ? await ticketOptions(getDb(), actor) : null;
  return (
    <>
      <PageHeading
        title={"#" + row.number + " · " + row.title}
        description={
          ticketTypeLabels[row.type] +
          " · " +
          row.requester.firstName +
          " " +
          row.requester.lastName
        }
      />
      <div className="space-y-6">
        <section className="rounded-2xl border bg-card p-5 sm:p-8">
          <div className="flex flex-wrap gap-3 text-sm">
            <span className="rounded-full bg-muted px-3 py-1">
              {ticketStatusLabels[row.status]}
            </span>
            <span className="rounded-full bg-muted px-3 py-1">
              Priorité {ticketPriorityLabels[row.priority].toLowerCase()}
            </span>
            {row.overdue && (
              <span className="rounded-full bg-danger/10 px-3 py-1 font-medium text-danger">
                En retard
              </span>
            )}
          </div>
          <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">Assigné</dt>
              <dd className="mt-1 font-medium">
                {row.assignee?.name ?? "Non assigné"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Échéance · Paris</dt>
              <dd className="mt-1 font-medium">{ticketDate(row.dueAt)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Création · Paris</dt>
              <dd className="mt-1 font-medium">{ticketDate(row.createdAt)}</dd>
            </div>
          </dl>
          <p className="mt-6 break-words whitespace-pre-wrap">
            {row.description}
          </p>
          <div className="mt-5 flex flex-wrap gap-4 text-sm text-primary">
            {row.equipment && (
              <Link href={"/equipment/" + row.equipment.id}>
                {row.equipment.assetTag} · {row.equipment.name}
              </Link>
            )}
            {row.software && (
              <Link
                href={
                  row.it
                    ? "/software/" + row.software.id
                    : "/my-space?softwareId=" + row.software.id
                }
              >
                {row.software.name}
              </Link>
            )}
          </div>
          {row.status === "RESOLVED" && (
            <p className="mt-5 text-sm text-muted-foreground">
              Confirmez la résolution ou contestez-la dans les sept jours. Sans
              réponse, le ticket sera considéré comme fermé.
            </p>
          )}
        </section>
        {row.attachments.length > 0 && (
          <AttachmentGallery
            target={{ kind: "ticket", parentId: id }}
            files={row.attachments}
          />
        )}
        <TicketActions
          key={row.updatedAt}
          row={row}
          assignees={options?.assignees ?? []}
        />
        <TicketTimeline row={row} />
        {(row.it || !["RESOLVED", "CLOSED"].includes(row.status)) && (
          <TicketCommentForm
            key={row.status}
            id={id}
            it={row.it}
            closed={row.status === "CLOSED"}
          />
        )}
      </div>
    </>
  );
}
