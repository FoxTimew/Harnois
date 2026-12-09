import { requirePageUser } from "@/server/auth/require-page-user";
import { visibleNavigation } from "@/server/auth/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { getServerEnv } from "@/server/env";
import { NotificationWarnings } from "@/components/notifications/warnings";
import { notificationOperations } from "@/server/services/notifications";
import { getDb } from "@/server/db";
import { ProxyWarning } from "@/components/layout/proxy-warning";
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, session } = await requirePageUser();
  const operations =
    user.role === "ADMIN"
      ? await notificationOperations(getDb(), {
          userId: user.id,
          sessionId: session.id,
        })
      : null;
  return (
    <AppShell
      {...visibleNavigation(user)}
      user={{ name: user.name, role: user.role }}
    >
      {user.role === "ADMIN" &&
        getServerEnv().TRUSTED_PROXY_IP_HEADER === "none" && <ProxyWarning />}
      {operations && <NotificationWarnings {...operations} />}
      {children}
    </AppShell>
  );
}
