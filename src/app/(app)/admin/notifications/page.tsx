import { statusLabels } from "@/lib/notifications";
import Link from "next/link";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import {
  notificationList,
  notificationOperations,
} from "@/server/services/notifications";
import {
  NotificationRows,
  RetryButton,
} from "@/components/notifications/notifications";
import { formatDate } from "@/lib/format";
import { taskNames, taskLabels } from "@/server/scheduler/schedule";
export default async function AdminNotifications({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { user, session } = await requirePageUser(undefined, {
    permission: { action: "notifications:read-all", resource: "notifications" },
  });
  const actor = { userId: user.id, sessionId: session.id },
    db = getDb();
  const data = await notificationList(db, actor, await searchParams, true),
    operations = await notificationOperations(db, actor);
  const pageUrl = (page: number) =>
    `?${new URLSearchParams(
      Object.entries({ ...data.query, page })
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => [key, String(value)]),
    )}`;
  return (
    <div className="space-y-7">
      <div>
        <p className="text-xs tracking-widest text-muted-foreground">
          ADMINISTRATION
        </p>
        <h1 className="mt-2 text-3xl font-semibold">Notifications et tâches</h1>
        <p className="mt-2 text-muted-foreground">
          Suivez les envois et les traitements automatiques.
        </p>
      </div>
      <section className="rounded-2xl border bg-card p-5">
        <h2 className="text-lg font-semibold">État du worker</h2>
        <p className="mt-2">
          {
            {
              running: "En fonctionnement",
              never: "Jamais démarré",
              draining: "En arrêt",
              stopped: "Arrêté",
            }[operations.health]
          }
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          Dernier signal : {formatDate(operations.workers[0]?.lastSeenAt)}
        </p>
      </section>
      <section className="rounded-2xl border bg-card p-5">
        <h2 className="mb-4 text-lg font-semibold">Tâches planifiées</h2>
        <div className="grid gap-3 lg:grid-cols-2">
          {taskNames.map((name) => {
            const task = operations.tasks.find((t) => t.key === name);
            return (
              <div
                className="min-w-0 rounded-lg bg-muted/40 p-3 text-sm"
                key={name}
              >
                <p className="font-medium break-all">{taskLabels[name]}</p>
                <p>
                  {task
                    ? {
                        PENDING: "En attente",
                        RUNNING: "En cours",
                        SUCCEEDED: "Réussie",
                        FAILED: "Échec",
                      }[task.status]
                    : "Jamais exécutée"}
                </p>
                <p className="text-muted-foreground">
                  Dernier succès : {formatDate(task?.lastSuccessAt)}
                </p>
                {task?.errorCode && <p>{task.errorCode}</p>}
              </div>
            );
          })}
        </div>
      </section>
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Historique des envois</h2>
          <RetryButton batch />
        </div>
        <form className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            État
            <select
              name="status"
              defaultValue={data.query.status ?? ""}
              className="mt-1 block rounded-lg border bg-background p-3"
            >
              <option value="">Tous</option>
              {Object.entries(statusLabels).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Canal
            <select
              name="channel"
              defaultValue={data.query.channel ?? ""}
              className="mt-1 block rounded-lg border bg-background p-3"
            >
              <option value="">Tous</option>
              <option value="EMAIL">Email</option>
              <option value="IN_APP">Dans l’application</option>
              {data.smsEnabled && <option value="SMS">SMS</option>}
            </select>
          </label>
          <button className="rounded-lg bg-primary px-4 py-3 text-sm text-primary-foreground">
            Filtrer
          </button>
          <Link
            className="p-3 text-sm underline"
            href="?status=FAILED&error=SMTP_NOT_CONFIGURED"
          >
            SMTP non configuré
          </Link>
        </form>
        <NotificationRows data={data} admin />
        <nav className="flex justify-between text-sm" aria-label="Pagination">
          {data.query.page > 1 ? (
            <Link href={pageUrl(data.query.page - 1)}>Précédent</Link>
          ) : (
            <span />
          )}
          <span>{data.total} notification(s)</span>
          {data.query.page * 25 < data.total ? (
            <Link href={pageUrl(data.query.page + 1)}>Suivant</Link>
          ) : (
            <span />
          )}
        </nav>
      </section>
    </div>
  );
}
