"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { RecentVerification } from "@/components/mfa/verification";
import { mfaRequest, type MfaStatus } from "@/lib/mfa-client";
import {
  privacyError,
  exclusionLabels,
  type PrivacyProjection,
  type PrivacyReview,
} from "@/lib/privacy-validation";
type Preview = PrivacyProjection & { proof: string };
export function ExportReview({
  employeeId,
  initialMfa,
}: {
  employeeId: string;
  initialMfa: MfaStatus;
}) {
  const [mfa, setMfa] = useState(initialMfa),
    [preview, setPreview] = useState<Preview | null>(null),
    [reviews, setReviews] = useState<
      Record<string, PrivacyReview["reviews"][number]>
    >({}),
    [confirmed, setConfirmed] = useState(false),
    [page, setPage] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function request(path: string, data: unknown) {
    const response = await fetch(`/api/privacy/export/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      cache: "no-store",
    });
    if (!response.ok) {
      const result = await response.json();
      if (result.code === "REAUTHENTICATION_REQUIRED")
        setMfa((v) => ({ ...v, recent: false }));
      if (result.code === "PRIVACY_STALE") {
        setPreview(null);
        setReviews({});
        setConfirmed(false);
      }
      throw new Error(privacyError(result.code));
    }
    return response;
  }
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Opération impossible.");
    } finally {
      setBusy(false);
    }
  }
  async function download(
    format: "json" | "pdf" | "attachment",
    attachmentId?: string,
  ) {
    await run(async () => {
      const response = await request("download", {
        employeeId,
        proof: preview!.proof,
        reviews: Object.values(reviews),
        confirmed,
        format,
        ...(attachmentId ? { attachmentId } : {}),
      });
      const blob = await response.blob(),
        url = URL.createObjectURL(blob),
        anchor = document.createElement("a");
      anchor.href = url;
      anchor.download =
        response.headers
          .get("content-disposition")
          ?.match(/filename="([a-z0-9.-]+)"/)?.[1] ??
        (format === "attachment"
          ? "piece-jointe"
          : `harnois-donnees-personnelles.${format}`);
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  const complete =
    preview &&
    preview.reviewItems.every(
      (item) =>
        reviews[item.key] &&
        (reviews[item.key].decision === "include" ||
          (reviews[item.key].reason &&
            (reviews[item.key].decision !== "replace" ||
              reviews[item.key].replacement?.trim()))),
    );
  return (
    <div className="space-y-6">
      <p className="rounded-xl border bg-card p-4 text-sm leading-6">
        Examinez chaque texte et pièce jointe. Retirez les données de tiers non
        nécessaires ; une note interne n’est pas exclue par principe. Aucun
        fichier d’export n’est conservé sur le serveur. La revue expire après 30
        minutes ou si le dossier change.
      </p>
      {!mfa.recent && (
        <RecentVerification
          status={mfa}
          onVerified={async () => setMfa(await mfaRequest("status"))}
        />
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <Button
        disabled={busy || !mfa.recent}
        onClick={() =>
          run(async () => {
            const data = await (
              await request("preview", { employeeId })
            ).json();
            setPreview(data);
            setReviews({});
            setConfirmed(false);
            setPage(0);
          })
        }
      >
        {preview ? "Recommencer la revue" : "Préparer l’export"}
      </Button>
      {preview && (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            {preview.sections.map((s) => (
              <p key={s.key} className="rounded-lg border p-3 text-sm">
                {s.title} : <strong>{s.records.length}</strong>
              </p>
            ))}
          </div>
          <h2 className="text-xl font-semibold">
            Revue des textes et fichiers
          </h2>
          <p className="text-sm">
            {Object.keys(reviews).length} / {preview.reviewItems.length}{" "}
            décisions renseignées. Les décisions restent dans cet onglet
            uniquement.
          </p>
          {preview.reviewItems.slice(page * 20, (page + 1) * 20).map((item) => {
            const r = reviews[item.key];
            const update = (
              patch: Partial<PrivacyReview["reviews"][number]>,
            ) => {
              setConfirmed(false);
              setReviews((v) => ({
                ...v,
                [item.key]: {
                  ...(v[item.key] ?? {
                    key: item.key,
                    decision: "exclude" as const,
                  }),
                  ...patch,
                },
              }));
            };
            return (
              <fieldset
                key={item.key}
                className="min-w-0 space-y-3 rounded-xl border bg-card p-4"
              >
                <legend className="max-w-full px-1 text-sm font-medium break-all">
                  {item.kind === "file" ? "Copie du fichier" : item.field} ·{" "}
                  {item.recordId}
                </legend>
                <p className="max-h-64 overflow-auto text-sm break-words whitespace-pre-wrap">
                  {item.value}
                </p>
                {item.kind === "file" && (
                  <a
                    className="text-sm text-primary underline"
                    href={`/api/attachments/${item.recordId}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Examiner le fichier original (ADMIN)
                  </a>
                )}
                <label className="block text-sm">
                  Décision
                  <select
                    className="field mt-1 min-h-11"
                    aria-label={`Décision ${item.key}`}
                    value={r?.decision ?? ""}
                    onChange={(e) =>
                      update({
                        decision: e.target
                          .value as PrivacyReview["reviews"][number]["decision"],
                      })
                    }
                  >
                    <option value="" disabled>
                      Choisir explicitement
                    </option>
                    <option value="include">Inclure après examen</option>
                    {item.kind === "text" && (
                      <option value="replace">
                        Remplacer par un extrait minimisé
                      </option>
                    )}
                    <option value="exclude">Exclure avec motif</option>
                  </select>
                </label>
                {r?.decision === "replace" && (
                  <label className="block text-sm">
                    Texte à remettre
                    <textarea
                      className="field mt-1 min-h-24"
                      value={r.replacement ?? ""}
                      maxLength={100000}
                      onChange={(e) => update({ replacement: e.target.value })}
                    />
                  </label>
                )}
                {r && r.decision !== "include" && (
                  <label className="block text-sm">
                    Motif
                    <select
                      className="field mt-1 min-h-11"
                      value={r.reason ?? ""}
                      onChange={(e) =>
                        update({
                          reason: e.target
                            .value as keyof typeof exclusionLabels,
                        })
                      }
                    >
                      <option value="" disabled>
                        Choisir un motif
                      </option>
                      {Object.entries(exclusionLabels).map(([k, v]) => (
                        <option value={k} key={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </fieldset>
            );
          })}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              disabled={!page}
              onClick={() => setPage((v) => v - 1)}
            >
              Précédent
            </Button>
            <span>
              Page {page + 1} /{" "}
              {Math.max(1, Math.ceil(preview.reviewItems.length / 20))}
            </span>
            <Button
              variant="outline"
              disabled={(page + 1) * 20 >= preview.reviewItems.length}
              onClick={() => setPage((v) => v + 1)}
            >
              Suivant
            </Button>
          </div>
          <label className="flex min-h-11 items-start gap-3 rounded-xl border p-4 text-sm">
            <input
              className="mt-1"
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            J’ai examiné les textes, les fichiers et les données de tiers. Je
            confirme le périmètre à remettre à la personne concernée.
          </label>
          <div className="flex flex-wrap gap-3">
            <Button
              disabled={!complete || !confirmed || busy || !mfa.recent}
              onClick={() => download("json")}
            >
              Télécharger le JSON
            </Button>
            <Button
              variant="outline"
              disabled={!complete || !confirmed || busy || !mfa.recent}
              onClick={() => download("pdf")}
            >
              Télécharger le PDF
            </Button>
          </div>
          {preview.sections
            .find((s) => s.key === "files")
            ?.records.map((r) => (
              <Button
                className="mr-2 mb-2"
                variant="outline"
                key={r.id}
                disabled={
                  !complete ||
                  !confirmed ||
                  busy ||
                  !mfa.recent ||
                  reviews[`files/${r.id}/copy`]?.decision !== "include"
                }
                onClick={() => download("attachment", r.id)}
              >
                Copie : {String(r.fields.Nom)}
              </Button>
            ))}
        </>
      )}
    </div>
  );
}
