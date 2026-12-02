import { requirePageUser } from "@/server/auth/require-page-user";
import { visibleNavigation } from "@/server/auth/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { getServerEnv } from "@/server/env";
import { ProxyWarning } from "@/components/layout/proxy-warning";
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user } = await requirePageUser();
  return (
    <AppShell
      {...visibleNavigation(user)}
      user={{ name: user.name, role: user.role }}
    >
      {user.role === "ADMIN" &&
        getServerEnv().TRUSTED_PROXY_IP_HEADER === "none" && <ProxyWarning />}
      {children}
    </AppShell>
  );
}
