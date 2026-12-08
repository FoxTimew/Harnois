import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { notificationPreferences } from "@/server/services/notifications";
import { NotificationPreferencesForm } from "@/components/notifications/notifications";
export default async function PreferencesPage() {
  const { user, session } = await requirePageUser();
  const data = await notificationPreferences(getDb(), {
    userId: user.id,
    sessionId: session.id,
  });
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold">Mes notifications</h1>
      <p className="text-muted-foreground">
        Choisissez les informations que vous souhaitez recevoir.
      </p>
      <NotificationPreferencesForm data={data} />
    </div>
  );
}
