"use client";
import { usePathname } from "next/navigation";
export function ProxyWarning() {
  const path = usePathname();
  if (path !== "/dashboard" && !path.startsWith("/admin")) return null;
  return (
    <aside
      role="status"
      className="mb-5 rounded-lg border border-amber-500 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100"
    >
      Adresse IP des visiteurs non configurée : la limitation de débit est
      globale. Voir docs/SELF-HOSTING.md.
    </aside>
  );
}
