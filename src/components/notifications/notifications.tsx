"use client";
import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Bell, CheckCheck, Mail, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import {
  eventLabels,
  preferenceInputSchema,
  statusLabels,
} from "@/lib/notifications";
import { formatDate } from "@/lib/format";
import type {
  notificationList,
  notificationPreferences,
} from "@/server/services/notifications";
type List = Awaited<ReturnType<typeof notificationList>>;
type Preferences = Awaited<ReturnType<typeof notificationPreferences>>;
const channelLabels = {
  IN_APP: "Dans l’application",
  EMAIL: "Email",
  SMS: "SMS",
};
async function mutate(operation: string, data: unknown) {
  const response = await fetch("/api/notifications", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation, data }),
  });
  const body = await response.json();
  if (!response.ok)
    throw new Error(
      body.code === "MFA_RECENT_REQUIRED" ||
        body.code === "RECENT_VERIFICATION_REQUIRED"
        ? "Vérifiez à nouveau votre identité dans Sécurité, puis réessayez."
        : (body.message ?? "Opération impossible."),
    );
  return body;
}
export function NotificationRows({
  data,
  admin = false,
  refresh,
}: {
  data: List;
  admin?: boolean;
  refresh?: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function read(id?: string) {
    setBusy(true);
    try {
      await mutate("read", { id });
      refresh?.();
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      {!admin && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {data.unread} non lue(s)
          </p>
          <Button
            variant="outline"
            disabled={busy || !data.unread}
            onClick={() => void read()}
          >
            <CheckCheck className="size-4" />
            Tout marquer comme lu
          </Button>
        </div>
      )}
      {!data.rows.length && (
        <div className="rounded-2xl border border-dashed p-10 text-center text-muted-foreground">
          Aucune notification.
        </div>
      )}
      {data.rows.map((row) => (
        <article
          key={row.id}
          className={`rounded-2xl border bg-card p-5 ${!admin && !row.readAt ? "border-l-4 border-l-primary" : ""}`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="mb-2 text-xs text-muted-foreground">
                {formatDate(row.createdAt)} · {channelLabels[row.channel]}
              </p>
              <p className="text-sm leading-6 whitespace-pre-line">
                {row.body}
              </p>
            </div>
            <span className="rounded-full bg-muted px-3 py-1 text-xs">
              {statusLabels[row.status]}
            </span>
          </div>
          {admin && (
            <p className="mt-3 text-xs break-all text-muted-foreground">
              Tentatives : {row.attempts} · Cycle : {row.retryCycle}
              {row.error ? ` · ${row.error}` : ""}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-3">
            <Link
              className="text-sm font-medium underline underline-offset-4"
              href={row.href}
            >
              Consulter
            </Link>
            {!admin && !row.readAt && (
              <button
                className="text-sm underline"
                disabled={busy}
                onClick={() => void read(row.id)}
              >
                Marquer comme lu
              </button>
            )}
            {admin && ["FAILED", "UNCERTAIN"].includes(row.status) && (
              <RetryButton id={row.id} version={row.version} />
            )}
          </div>
        </article>
      ))}
    </div>
  );
}
export function RetryButton({
  id,
  version,
  batch = false,
}: {
  id?: string;
  version?: string;
  batch?: boolean;
}) {
  const [confirm, setConfirm] = useState(false),
    [busy, setBusy] = useState(false);
  const router = useRouter();
  async function retry() {
    setBusy(true);
    try {
      const result = await mutate("retry", {
        id,
        version,
        smtpMissingBatch: batch,
        confirm: true,
      });
      toast.success(`${result.count} notification(s) remise(s) en file.`);
      setConfirm(false);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button variant="outline" onClick={() => setConfirm(true)}>
        {batch ? "Renvoyer les échecs de configuration (100 max.)" : "Renvoyer"}
      </Button>
      <Sheet
        open={confirm}
        onOpenChange={setConfirm}
        title="Confirmer le renvoi"
      >
        <div className="space-y-5">
          <p>
            Un précédent envoi peut avoir été accepté. Le destinataire pourrait
            recevoir un doublon. Une vérification récente de votre identité est
            nécessaire.
          </p>
          <Link className="underline" href="/profile/security">
            Vérifier mon identité
          </Link>
          <Button disabled={busy} onClick={() => void retry()}>
            Je confirme le risque de doublon
          </Button>
        </div>
      </Sheet>
    </>
  );
}
export function NotificationBell() {
  const [data, setData] = useState<List | null>(null),
    [open, setOpen] = useState(false);
  const refresh = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const r = await fetch("/api/notifications", { cache: "no-store" });
      if (r.ok) setData(await r.json());
      else setData(null);
    } catch {
      /* retry on next visible poll */
    }
  }, []);
  useEffect(() => {
    const initial = setTimeout(() => void refresh(), 0);
    const timer = setInterval(() => void refresh(), 30000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      clearTimeout(initial);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refresh]);
  return (
    <>
      <Button
        variant="ghost"
        className="relative shrink-0 px-2"
        aria-label={`Notifications${data?.unread ? `, ${data.unread} non lues` : ""}`}
        onClick={() => {
          setOpen(true);
          void refresh();
        }}
      >
        <Bell className="size-5" />
        {!!data?.unread && (
          <span className="absolute -top-1 -right-1 rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">
            {data.unread > 99 ? "99+" : data.unread}
          </span>
        )}
      </Button>
      <Sheet open={open} onOpenChange={setOpen} title="Notifications">
        <div className="space-y-5">
          <div className="flex flex-wrap gap-4 text-sm underline">
            <Link onClick={() => setOpen(false)} href="/notifications">
              Tout consulter
            </Link>
            <Link onClick={() => setOpen(false)} href="/profile/notifications">
              Mes préférences
            </Link>
          </div>
          {data ? (
            <NotificationRows
              data={{ ...data, rows: data.rows.slice(0, 5) }}
              refresh={() => void refresh()}
            />
          ) : (
            <p>Chargement des notifications…</p>
          )}
        </div>
      </Sheet>
    </>
  );
}
export function NotificationPreferencesForm({ data }: { data: Preferences }) {
  const form = useForm<z.infer<typeof preferenceInputSchema>>({
    resolver: zodResolver(preferenceInputSchema),
    defaultValues: { ...data.settings, preferences: data.preferences },
  });
  const quietStart = useWatch({ control: form.control, name: "smsQuietStart" });
  const quietEnd = useWatch({ control: form.control, name: "smsQuietEnd" });
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="max-w-3xl space-y-6"
      onSubmit={form.handleSubmit(async (values) => {
        setBusy(true);
        try {
          await mutate("preferences", values);
          toast.success("Préférences enregistrées.");
        } catch (e) {
          toast.error((e as Error).message);
        } finally {
          setBusy(false);
        }
      })}
    >
      <aside className="flex gap-3 rounded-2xl border bg-muted/40 p-5 text-sm">
        <ShieldCheck className="size-5 shrink-0" />
        <p>
          Les invitations et alertes de sécurité sont obligatoires. Elles ne
          peuvent pas être désactivées.
        </p>
      </aside>
      {data.role !== "EMPLOYEE" && (
        <label className="block rounded-2xl border bg-card p-5">
          <span className="mb-3 block font-medium">
            Emails des tickets créés
          </span>
          <select
            className="w-full rounded-lg border bg-background p-3"
            {...form.register("ticketCreatedEmail")}
          >
            <option value="HIGH_URGENT">
              Priorités haute et urgente uniquement
            </option>
            <option value="ALL">Toutes les priorités</option>
            <option value="NONE">Aucun email</option>
          </select>
        </label>
      )}
      <div className="divide-y rounded-2xl border bg-card">
        {[...new Set(data.preferences.map((p) => p.event))].map((event) => (
          <fieldset key={event} className="p-5">
            <legend className="float-left mb-3 w-full font-medium">
              {eventLabels[event]}
            </legend>
            <div className="clear-both flex flex-wrap gap-5">
              {data.preferences.map((p, i) =>
                p.event !== event ||
                (event === "TICKET_CREATED" && p.channel === "EMAIL") ? null : (
                  <label
                    className="flex min-h-10 items-center gap-2 text-sm"
                    key={`${event}-${p.channel}`}
                  >
                    <input
                      type="checkbox"
                      {...form.register(`preferences.${i}.enabled`)}
                    />
                    {channelLabels[p.channel]}
                  </label>
                ),
              )}
            </div>
          </fieldset>
        ))}
      </div>
      {data.smsEnabled && (
        <fieldset className="space-y-4 rounded-2xl border p-5">
          <legend className="px-2 font-medium">
            Plage silencieuse SMS (Europe/Paris)
          </legend>
          <label className="flex gap-2">
            <input type="checkbox" {...form.register("smsQuietEnabled")} />
            Activer la plage silencieuse
          </label>
          <div className="flex flex-wrap gap-5">
            {(["smsQuietStart", "smsQuietEnd"] as const).map((field, i) => (
              <label key={field}>
                {i ? "Fin" : "Début"}
                <input
                  className="ml-3 rounded-lg border bg-background p-2"
                  type="time"
                  value={`${String(Math.floor((field === "smsQuietStart" ? quietStart : quietEnd) / 60)).padStart(2, "0")}:${String((field === "smsQuietStart" ? quietStart : quietEnd) % 60).padStart(2, "0")}`}
                  onChange={(e) => {
                    const [h, m] = e.target.value.split(":").map(Number);
                    form.setValue(field, h * 60 + m);
                  }}
                />
              </label>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            Un numéro E.164 doit être renseigné sur votre fiche employé. Une
            alerte devenue obsolète n’est pas envoyée à la reprise.
          </p>
        </fieldset>
      )}
      <Button disabled={busy} type="submit">
        <Mail className="size-4" />
        Enregistrer mes préférences
      </Button>
    </form>
  );
}
