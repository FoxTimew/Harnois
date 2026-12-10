"use client";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  confirmErasureSchema,
  erasureLabels,
  erasureKindLabels,
} from "@/lib/privacy-erasure";
import { privacyError } from "@/lib/privacy-validation";
import { RecentVerification } from "@/components/mfa/verification";
import { mfaRequest, type MfaStatus } from "@/lib/mfa-client";
import { Button } from "@/components/ui/button";
import type { previewErasure } from "@/server/services/privacy-erasure";
type Preview = Awaited<ReturnType<typeof previewErasure>>;
type Status = {
  status: keyof typeof erasureLabels;
  _count?: { items: number };
};
export function ErasureReview({
  employeeId,
  initialMfa,
}: {
  employeeId: string;
  initialMfa: MfaStatus;
}) {
  const [mfa, setMfa] = useState(initialMfa),
    [preview, setPreview] = useState<Preview | null>(null),
    [status, setStatus] = useState<Status | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const form = useForm<z.input<typeof confirmErasureSchema>>({
    resolver: zodResolver(confirmErasureSchema),
    defaultValues: { employeeId },
  });
  async function request(path: string, input: unknown) {
    const response = await fetch(`/api/privacy/erasure/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const result = await response.json();
    if (!response.ok) {
      if (result.code === "REAUTHENTICATION_REQUIRED")
        setMfa((v) => ({ ...v, recent: false }));
      throw new Error(privacyError(result.code));
    }
    return result;
  }
  async function perform(work: () => Promise<void>) {
    setError("");
    setBusy(true);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Opération impossible.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mt-8 space-y-4 rounded-xl border border-danger/40 bg-card p-5">
      <h2 className="text-xl font-semibold">
        Effacer les données identifiantes
      </h2>
      <p className="text-sm leading-6">
        Opération irréversible. Les textes et fichiers du périmètre examiné
        seront supprimés. Les faits, dates, identifiants techniques et montants
        restent conservés dans une archive réservée à ADMIN : ils restent des
        données personnelles. Le compte ne pourra plus être réactivé.
      </p>
      {!mfa.recent && (
        <RecentVerification
          status={mfa}
          onVerified={async () => setMfa(await mfaRequest("status"))}
        />
      )}
      <div className="flex flex-wrap gap-3">
        <Button
          disabled={busy || !mfa.recent || !!status}
          onClick={() =>
            perform(async () => {
              const p = await request("preview", { employeeId });
              setPreview(p);
              form.reset({ employeeId, proof: p.proof });
            })
          }
        >
          Préparer l’aperçu d’effacement
        </Button>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() =>
            perform(async () =>
              setStatus(await request("status", { employeeId })),
            )
          }
        >
          Actualiser le traitement
        </Button>
      </div>
      {status && (
        <p role="status" className="rounded-lg border p-4">
          {erasureLabels[status.status]}
          {status._count
            ? ` · ${status._count.items} élément(s) restant(s)`
            : ""}
          . Les échecs sont repris automatiquement par le worker ; aucune
          suppression n’est déclarée terminée avant vérification du stockage.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {preview && !status && (
        <>
          <p className="rounded-lg border p-3 break-words">
            <strong>Dossier de {preview.subject.name}</strong>
            <br />
            {preview.subject.email}
          </p>
          {!!preview.blockers.length && (
            <div
              role="alert"
              className="rounded-lg border border-amber-500 p-4"
            >
              <h3 className="font-semibold">Conditions non remplies</h3>
              <ul className="list-inside list-disc">
                {preview.blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
          )}
          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer font-medium">
              Périmètre et nombre d’éléments
            </summary>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
              {Object.entries(preview.counts).map(([k, v]) => (
                <div key={k}>
                  <dt>{erasureKindLabels[k] ?? "Autres éléments"}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </details>
          <h3 className="font-semibold">Textes et fichiers à examiner</h3>
          <p className="text-sm">
            Tous les textes ci-dessous seront effacés, et tous les fichiers
            listés supprimés. Vérifiez aussi les mentions dans les référentiels,
            factures et dossiers d’autres personnes. Les comptes partagés ne
            sont pas effacés automatiquement : retirez manuellement toute
            mention de la personne avant confirmation.
          </p>
          <div className="max-h-96 space-y-2 overflow-auto rounded-lg border p-3">
            {preview.reviewItems.map((item) => (
              <details key={item.key}>
                <summary className="cursor-pointer text-sm">
                  {item.field} · {item.section}
                </summary>
                <p className="p-2 text-sm break-words whitespace-pre-wrap">
                  {item.value}
                </p>
              </details>
            ))}
            {preview.authoredElsewhere.map((c) => (
              <details key={c.id}>
                <summary>Commentaire dans un autre dossier</summary>
                <p className="p-2 text-sm whitespace-pre-wrap">{c.body}</p>
              </details>
            ))}
            {preview.files.map((f) => (
              <p key={f.id} className="text-sm break-words">
                Fichier : {f.name} · {f.bytes} octets
              </p>
            ))}
            {preview.tasksElsewhere.map((t) => (
              <details key={t.id}>
                <summary>
                  Tâche validée dans un autre dossier : {t.label}
                </summary>
                <p>{t.description}</p>
                <p>{t.comment}</p>
              </details>
            ))}
            {preview.sharedAccounts.map((a) => (
              <p key={a.id} className="text-sm break-words">
                Compte à nettoyer manuellement : {a.identifier}
                {a.notes ? ` · ${a.notes}` : ""}
              </p>
            ))}
          </div>
          <form
            className="space-y-4"
            onSubmit={form.handleSubmit((data) =>
              perform(async () => {
                setStatus(await request("confirm", data));
                setPreview(null);
              }),
            )}
          >
            <label className="flex min-h-11 items-start gap-3 text-sm">
              <input
                className="mt-1"
                type="checkbox"
                {...form.register("reviewedElsewhere")}
              />
              J’ai examiné tous les textes et fichiers, retiré les mentions
              personnelles dans les autres dossiers et vérifié l’absence de
              nécessité de conservation.
            </label>
            <label className="flex min-h-11 items-start gap-3 text-sm">
              <input
                className="mt-1"
                type="checkbox"
                {...form.register("reviewedSharedAccounts")}
              />
              J’ai vérifié et nettoyé les comptes partagés, sans supprimer les
              données nécessaires aux autres personnes.
            </label>
            <label className="block text-sm">
              Saisissez EFFACER pour confirmer
              <input
                className="field mt-1"
                autoComplete="off"
                {...form.register("confirmation")}
              />
            </label>
            {!!Object.keys(form.formState.errors).length && (
              <p role="alert" className="text-sm text-danger">
                Examinez le périmètre, cochez les deux confirmations et
                saisissez EFFACER.
              </p>
            )}
            <Button
              type="submit"
              className="bg-red-700 text-white hover:bg-red-800"
              disabled={busy || !mfa.recent || !!preview.blockers.length}
            >
              Confirmer l’effacement irréversible
            </Button>
          </form>
        </>
      )}
    </section>
  );
}
