import Link from "next/link";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { notificationList } from "@/server/services/notifications";
import { NotificationRows } from "@/components/notifications/notifications";
export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { user, session } = await requirePageUser();
  const data = await notificationList(
    getDb(),
    { userId: user.id, sessionId: session.id },
    await searchParams,
  );
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs tracking-widest text-muted-foreground">
            MON ESPACE
          </p>
          <h1 className="mt-2 text-3xl font-semibold">Notifications</h1>
        </div>
        <Link className="text-sm underline" href="/profile/notifications">
          Mes préférences
        </Link>
      </div>
      <NotificationRows data={data} />
      <nav aria-label="Pagination" className="flex justify-between text-sm">
        {data.query.page > 1 ? (
          <Link href={`?page=${data.query.page - 1}`}>Précédent</Link>
        ) : (
          <span />
        )}
        <span>{data.total} notification(s)</span>
        {data.query.page * 25 < data.total ? (
          <Link href={`?page=${data.query.page + 1}`}>Suivant</Link>
        ) : (
          <span />
        )}
      </nav>
    </div>
  );
}
