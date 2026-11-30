"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { licenseKeySchema } from "@/lib/software-validation";
import { softwareAction } from "@/app/(app)/software/actions";
import { mfaRequest, type MfaStatus } from "@/lib/mfa-client";
import { RecentVerification } from "@/components/mfa/verification";
import { FormPanel } from "@/components/forms/form-panel";
import { Button } from "@/components/ui/button";
export function LicenseKey({
  id,
  updatedAt,
  hasKey,
  initialMfa,
}: {
  id: string;
  updatedAt: string;
  hasKey: boolean;
  initialMfa: MfaStatus;
}) {
  const router = useRouter(),
    [mfa, setMfa] = useState(initialMfa),
    [value, setValue] = useState<string | null>(null),
    [message, setMessage] = useState(""),
    [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    generation = useRef(0);
  const invalidate = useCallback(() => {
    generation.current++;
    request.current?.abort();
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const clear = useCallback(() => {
    invalidate();
    setValue(null);
    setLoading(false);
  }, [invalidate]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) clear();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", clear);
    return () => {
      invalidate();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", clear);
    };
  }, [clear, invalidate]);
  const form = useForm<z.infer<typeof licenseKeySchema>>({
    resolver: zodResolver(licenseKeySchema),
    defaultValues: { id, updatedAt, value: "" },
  });
  return (
    <section className="rounded-2xl border bg-card p-5 sm:p-8">
      <h2 className="text-lg font-semibold">Clé de licence</h2>
      <p className="my-3 text-sm text-muted-foreground">
        Consultation journalisée. Masquage automatique après 20 secondes ou dès
        que vous quittez cet onglet.
      </p>
      {!mfa.recent && (
        <RecentVerification
          status={mfa}
          onVerified={async () => setMfa(await mfaRequest("status"))}
        />
      )}
      <div className="my-5 rounded-xl bg-muted p-5">
        <p aria-label="Clé de licence" className="font-mono break-all">
          {value ?? (hasKey ? "•••• •••• •••• ••••" : "Aucune clé enregistrée")}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {hasKey && (
            <Button
              disabled={!mfa.recent || loading}
              onClick={async () => {
                clear();
                setMessage("");
                setLoading(true);
                const version = generation.current,
                  controller = new AbortController();
                request.current = controller;
                try {
                  const response = await fetch(
                    `/api/licenses/${id}/reveal-key`,
                    {
                      method: "POST",
                      cache: "no-store",
                      signal: controller.signal,
                    },
                  );
                  const result = await response.json();
                  if (version !== generation.current || document.hidden) return;
                  if (!response.ok) {
                    setMessage(result.error ?? "Consultation refusée.");
                    if (result.code === "REAUTHENTICATION_REQUIRED")
                      setMfa((current) => ({ ...current, recent: false }));
                    return;
                  }
                  setValue(result.value);
                  timer.current = setTimeout(clear, 20000);
                } catch {
                  if (!controller.signal.aborted)
                    setMessage("La consultation a échoué.");
                } finally {
                  if (version === generation.current) setLoading(false);
                }
              }}
            >
              Afficher la clé
            </Button>
          )}
          {value && (
            <>
              <Button
                variant="outline"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(value);
                    setMessage(
                      "Clé copiée. Effacez votre presse-papiers après utilisation.",
                    );
                  } catch {
                    setMessage("Copie indisponible dans ce navigateur.");
                  }
                }}
              >
                Copier
              </Button>
              <Button variant="ghost" onClick={clear}>
                Masquer
              </Button>
            </>
          )}
        </div>
      </div>
      {message && (
        <p role="status" className="mb-4 text-sm">
          {message}
        </p>
      )}
      <FormPanel
        form={form}
        disabled={!mfa.recent}
        submitLabel={hasKey ? "Remplacer la clé" : "Enregistrer la clé"}
        onSubmit={async (fields) => {
          clear();
          const result = await softwareAction("key", fields);
          if (result.error === "REAUTHENTICATION_REQUIRED")
            setMfa((current) => ({ ...current, recent: false }));
          if (!result.error) {
            form.reset({ ...fields, value: "" });
            router.refresh();
          }
          return result;
        }}
      >
        <label className="block text-sm">
          {hasKey ? "Nouvelle clé" : "Clé facultative"}
          <input
            className="field mt-2"
            type="password"
            autoComplete="off"
            spellCheck={false}
            {...form.register("value")}
          />
        </label>
        <p role="alert" className="text-xs text-danger">
          {form.formState.errors.value?.message}
        </p>
      </FormPanel>
    </section>
  );
}
