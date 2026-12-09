"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
export function NotificationWarnings({
  health: initialHealth,
  smtpConfigured: initialSmtp,
}: {
  health: string;
  smtpConfigured: boolean;
}) {
  const [status, setStatus] = useState({
    health: initialHealth,
    smtpConfigured: initialSmtp,
  });
  const { health, smtpConfigured } = status;
  useEffect(() => {
    const refresh = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await fetch("/api/notifications/health", {
          cache: "no-store",
        });
        if (r.ok) setStatus(await r.json());
      } catch {
        /* next visible poll */
      }
    };
    const timer = setInterval(() => void refresh(), 30000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  const path = usePathname();
  if (path !== "/dashboard" && !path.startsWith("/admin")) return null;
  return (
    <div className="mb-5 space-y-3">
      {!smtpConfigured && (
        <aside
          role="status"
          className="rounded-lg border border-amber-500 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100"
        >
          Envoi d’emails non configuré. Voir docs/SELF-HOSTING.md.
        </aside>
      )}
      {health !== "running" && (
        <aside
          role="status"
          className="rounded-lg border border-amber-500 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100"
        >
          {health === "never"
            ? "Le worker de notifications n’a jamais démarré."
            : health === "draining"
              ? "Le worker de notifications est en arrêt."
              : "Le worker de notifications est arrêté ou sans battement de cœur depuis plus de 5 minutes."}{" "}
          Voir docs/SELF-HOSTING.md.
        </aside>
      )}
    </div>
  );
}
