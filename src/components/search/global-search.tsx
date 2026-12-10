"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import { Search, X, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { searchTypeLabels, type SearchResult } from "@/lib/global-search";
export function GlobalSearch() {
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState("");
  const [reply, setReply] = useState<{
    query: string;
    data?: SearchResult;
    error?: string;
  }>();
  const router = useRouter();
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    if (!open || query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ q: query }),
          signal: controller.signal,
          cache: "no-store",
        });
        const data = await response.json();
        if (!controller.signal.aborted)
          setReply(
            response.ok
              ? { query, data }
              : {
                  query,
                  error: data.message ?? "Recherche indisponible. Réessayez.",
                },
          );
      } catch {
        if (!controller.signal.aborted)
          setReply({ query, error: "Recherche indisponible. Réessayez." });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);
  const current = reply?.query === query ? reply : undefined;
  const close = () => {
    setOpen(false);
    setQuery("");
    setReply(undefined);
  };
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => (v ? setOpen(true) : close())}
    >
      <Dialog.Trigger asChild>
        <Button
          variant="outline"
          aria-label="Recherche globale"
          className="ml-auto gap-2"
        >
          <Search className="size-4" />
          <span className="hidden lg:inline">Rechercher…</span>
          <kbd className="hidden rounded border px-1 text-[10px] lg:inline">
            Ctrl K
          </kbd>
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/45 backdrop-blur-sm" />
        <Dialog.Content className="fixed top-[8vh] left-1/2 z-50 max-h-[84vh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 overflow-y-auto rounded-2xl border bg-card p-5 shadow-2xl">
          <Dialog.Title className="pr-10 text-lg font-semibold">
            Recherche globale
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-xs text-muted-foreground">
            Vos résultats accessibles, sans accents. Entrée ouvre un numéro
            d’inventaire exact.
          </Dialog.Description>
          <Dialog.Close asChild>
            <Button
              variant="ghost"
              className="absolute top-3 right-3"
              aria-label="Fermer la recherche"
            >
              <X className="size-4" />
            </Button>
          </Dialog.Close>
          <form
            className="mt-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (current?.data?.exactHref) {
                if (location.pathname === "/scan")
                  location.assign(current.data.exactHref);
                else router.push(current.data.exactHref);
                close();
              }
            }}
          >
            <label className="sr-only" htmlFor="global-search-input">
              Rechercher dans Harnois
            </label>
            <input
              id="global-search-input"
              type="search"
              className="field"
              value={query}
              maxLength={100}
              autoComplete="off"
              placeholder="Employé, matériel, logiciel…"
              onChange={(e) => setQuery(e.target.value)}
            />
          </form>
          <p className="my-4 text-sm text-muted-foreground" role="status">
            {query.trim().length < 2
              ? "Saisissez au moins 2 caractères."
              : !current
                ? "Recherche…"
                : (current.error ??
                  (current.data?.results.length
                    ? `${current.data.results.length} résultat(s) · 5 au maximum par catégorie`
                    : "Aucun résultat accessible."))}
          </p>
          {current?.data &&
            Object.entries(searchTypeLabels).map(([type, label]) => {
              const rows = current.data!.results.filter((r) => r.type === type);
              return rows.length ? (
                <section key={type} className="mb-5">
                  <h2 className="mb-2 text-[10px] font-semibold tracking-widest text-muted-foreground uppercase">
                    {label}
                  </h2>
                  <ul className="space-y-1">
                    {rows.map((r) => (
                      <li key={r.id}>
                        <Link
                          prefetch={false}
                          href={r.href}
                          onClick={close}
                          className="flex items-center justify-between gap-3 rounded-lg px-3 py-3 hover:bg-accent focus:bg-accent"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium">
                              {r.label}
                            </span>
                            {r.detail && (
                              <span className="block truncate text-xs text-muted-foreground">
                                {r.detail}
                              </span>
                            )}
                          </span>
                          <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null;
            })}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
