"use client";
import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
export function DashboardRefresh() {
  const router = useRouter(),
    [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() => startTransition(() => router.refresh())}
    >
      <RefreshCw className={`size-4 ${pending ? "animate-spin" : ""}`} />
      Actualiser
    </Button>
  );
}

// Keep this listener in the persistent shell: the dashboard is unmounted when
// popstate fires from another page. Next reuses its client cache on back/forward.
export function DashboardNavigationRefresh() {
  const router = useRouter();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      if (window.location.pathname !== "/dashboard") return;
      clearTimeout(timer);
      // Let Next process its history restore before refreshing the restored URL.
      timer = setTimeout(() => router.refresh(), 0);
    };
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    window.addEventListener("popstate", refresh);
    window.addEventListener("pageshow", restored);
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("popstate", refresh);
      window.removeEventListener("pageshow", restored);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [router]);
  return null;
}
