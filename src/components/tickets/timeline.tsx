import Link from "next/link";
import type { ticketDetail } from "@/server/services/tickets";
import { AttachmentGallery } from "@/components/attachments/gallery";
import {
  ticketStatusLabels,
  ticketPriorityLabels,
} from "@/lib/ticket-validation";
import { ticketEventSchemas } from "@/lib/ticket-events";
import { ticketDate } from "./client";
export function TicketTimeline({
  row,
}: {
  row: Awaited<ReturnType<typeof ticketDetail>>;
}) {
  const labels = {
    CREATED: "Ticket créé",
    COMMENTED: "Commentaire",
    STATUS_CHANGED: "Statut modifié",
    PRIORITY_CHANGED: "Priorité modifiée",
    ASSIGNED: "Assignation modifiée",
  };
  return (
    <section className="rounded-2xl border bg-card p-5 sm:p-8">
      <h2 className="mb-6 text-lg font-semibold">Fil chronologique</h2>
      <ol className="space-y-5">
        {row.events.map((event) => {
          let detail = "";
          if (event.assignment)
            detail = event.assignment.before + " → " + event.assignment.after;
          if (event.type === "STATUS_CHANGED") {
            const m = ticketEventSchemas.STATUS_CHANGED.parse(event.metadata);
            detail =
              ticketStatusLabels[m.before] +
              " → " +
              ticketStatusLabels[m.after];
          }
          if (event.type === "PRIORITY_CHANGED") {
            const m = ticketEventSchemas.PRIORITY_CHANGED.parse(event.metadata);
            detail =
              ticketPriorityLabels[m.before] +
              " → " +
              ticketPriorityLabels[m.after];
          }
          return (
            <li
              key={event.id}
              className={
                "rounded-xl border p-4 " +
                (event.comment?.isInternal
                  ? "border-amber-400 bg-amber-50/60 dark:bg-amber-950/30"
                  : "")
              }
            >
              <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  {event.comment?.isInternal
                    ? "Note interne · équipe IT"
                    : labels[event.type]}{" "}
                  · {event.actor?.name ?? "Système"}
                </span>
                <time dateTime={event.createdAt}>
                  {ticketDate(event.createdAt)}
                </time>
              </div>
              {detail && <p className="mt-3 text-sm">{detail}</p>}
              {event.comment && (
                <>
                  <p className="mt-3 text-sm break-words whitespace-pre-wrap">
                    {event.comment.body}
                  </p>
                  {event.comment.attachments.length > 0 && (
                    <div className="mt-4">
                      <AttachmentGallery
                        target={{
                          kind: "ticketComment",
                          parentId: event.comment.id,
                        }}
                        files={event.comment.attachments}
                        title="Fichiers du commentaire"
                      />
                    </div>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ol>
      {row.autoClosed && row.eventPage === Math.ceil(row.eventCount / 25) && (
        <p className="mt-5 rounded-lg bg-muted p-4 text-sm">
          Clôture automatique effective le {ticketDate(row.closedAt)}, sans
          contestation dans les sept jours.
        </p>
      )}
      {row.eventCount > 25 && (
        <nav
          aria-label="Pagination du fil"
          className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm"
        >
          {row.eventPage > 1 ? (
            <Link
              className="underline"
              href={"?eventPage=" + (row.eventPage - 1)}
            >
              Précédent
            </Link>
          ) : (
            <span />
          )}
          <span>
            Page {row.eventPage} / {Math.ceil(row.eventCount / 25)}
          </span>
          {row.eventPage * 25 < row.eventCount && (
            <Link
              className="underline"
              href={"?eventPage=" + (row.eventPage + 1)}
            >
              Suivant
            </Link>
          )}
        </nav>
      )}
    </section>
  );
}
