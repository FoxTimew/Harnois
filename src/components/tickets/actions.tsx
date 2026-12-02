"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ticketDetail } from "@/server/services/tickets";
import {
  ticketPriorities,
  ticketPriorityLabels,
} from "@/lib/ticket-validation";
import { Button } from "@/components/ui/button";
import { ticketRequest } from "./client";
type Detail = Awaited<ReturnType<typeof ticketDetail>>;
export function TicketActions({
  row,
  assignees,
}: {
  row: Detail;
  assignees: { id: string; name: string }[];
}) {
  const router = useRouter(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [body, setBody] = useState("");
  const opened = ["OPEN", "IN_PROGRESS", "WAITING"].includes(row.status);
  const transitions: [string, string][] = [
    ...(row.it && row.status === "OPEN"
      ? [["start", "Prendre en charge"] as [string, string]]
      : []),
    ...(row.it && row.status === "IN_PROGRESS"
      ? [["release", "Remettre dans la file"] as [string, string]]
      : []),
    ...(row.it && ["OPEN", "IN_PROGRESS"].includes(row.status)
      ? [["wait", "Mettre en attente"] as [string, string]]
      : []),
    ...(row.it && row.status === "WAITING"
      ? [["resume", "Reprendre"] as [string, string]]
      : []),
    ...(row.it && opened
      ? [["resolve", "Proposer une résolution"] as [string, string]]
      : []),
    ...(row.status === "RESOLVED"
      ? [
          ["confirm", "Confirmer la résolution"] as [string, string],
          ...(row.own
            ? [["dispute", "Contester et rouvrir"] as [string, string]]
            : []),
        ]
      : []),
    ...(row.it && ["RESOLVED", "CLOSED"].includes(row.status)
      ? [["reopen", "Rouvrir le ticket"] as [string, string]]
      : []),
  ];
  async function send(path: string, input: unknown, method = "POST") {
    setBusy(true);
    setError("");
    try {
      await ticketRequest("/api/tickets/" + row.id + path, input, method);
      setBody("");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Connexion interrompue.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-5 rounded-2xl border bg-card p-5 sm:p-8">
      <h2 className="text-lg font-semibold">Suivi du ticket</h2>
      {row.it && opened && (
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm">
            Priorité
            <select
              className="field mt-2"
              value={row.priority}
              disabled={busy}
              onChange={(e) =>
                void send(
                  "",
                  { priority: e.target.value, updatedAt: row.updatedAt },
                  "PATCH",
                )
              }
            >
              {ticketPriorities.map((v) => (
                <option key={v} value={v}>
                  {ticketPriorityLabels[v]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Assigné
            <select
              className="field mt-2"
              value={row.assignee?.id ?? ""}
              disabled={busy}
              onChange={(e) =>
                void send("/assignment", {
                  assigneeId: e.target.value || null,
                  updatedAt: row.updatedAt,
                })
              }
            >
              <option value="">Non assigné</option>
              {row.assignee &&
                !assignees.some((a) => a.id === row.assignee!.id) && (
                  <option value={row.assignee.id}>
                    {row.assignee.name} (indisponible)
                  </option>
                )}
              {assignees.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {!!transitions.length && (
        <>
          <label className="block text-sm">
            Commentaire public de suivi
            <textarea
              className="field mt-2 min-h-24"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              maxLength={10_000}
              disabled={busy}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            Obligatoire pour l’attente, la résolution, la contestation et la
            réouverture.
          </p>
          <div className="flex flex-wrap gap-2">
            {transitions.map(([action, label]) => (
              <Button
                key={action}
                variant={action === "confirm" ? "default" : "outline"}
                disabled={busy}
                onClick={() =>
                  void send("/transition", {
                    action,
                    body: body.trim() || undefined,
                    updatedAt: row.updatedAt,
                  })
                }
              >
                {label}
              </Button>
            ))}
          </div>
        </>
      )}
      {row.status === "CLOSED" && !row.it && (
        <p className="text-sm text-muted-foreground">
          Ce ticket est fermé. Seule l’équipe IT peut le rouvrir.
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-danger/10 p-3 text-sm text-danger"
        >
          {error}
        </p>
      )}
    </section>
  );
}
