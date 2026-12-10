"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  retentionDecisionSchema,
  privacyError,
} from "@/lib/privacy-validation";
import { RecentVerification } from "@/components/mfa/verification";
import { mfaRequest, type MfaStatus } from "@/lib/mfa-client";
import { Button } from "@/components/ui/button";
export function RetentionForm({
  initialMfa,
  employees,
}: {
  initialMfa: MfaStatus;
  employees: { id: string; firstName: string; lastName: string }[];
}) {
  const [mfa, setMfa] = useState(initialMfa),
    [error, setError] = useState("");
  const router = useRouter();
  const form = useForm<z.input<typeof retentionDecisionSchema>>({
    resolver: zodResolver(retentionDecisionSchema),
    defaultValues: { scope: "BUSINESS_ARCHIVE", decision: "RETAIN" },
  });
  const scope = useWatch({ control: form.control, name: "scope" });
  return (
    <form
      className="space-y-4 rounded-xl border bg-card p-5"
      onSubmit={form.handleSubmit(async (data) => {
        setError("");
        try {
          const response = await fetch("/api/privacy/retention", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          });
          if (!response.ok) {
            const result = await response.json();
            if (result.code === "REAUTHENTICATION_REQUIRED")
              setMfa((v) => ({ ...v, recent: false }));
            throw new Error(privacyError(result.code));
          }
          router.refresh();
          form.reset({ scope: "BUSINESS_ARCHIVE", decision: "RETAIN" });
        } catch (e) {
          setError(e instanceof Error ? e.message : "Décision impossible.");
        }
      })}
    >
      <h2 className="text-lg font-semibold">
        Tracer une décision de conservation
      </h2>
      <p className="text-sm text-muted-foreground">
        Un gel suspend la purge du journal entier ou de toutes les
        notifications. Il ne se lève jamais automatiquement. Les archives métier
        ne sont pas purgées ; leur nécessité doit être revue chaque année. Aucun
        effacement de personne n’est exécuté ici.
      </p>
      {!mfa.recent && (
        <RecentVerification
          status={mfa}
          onVerified={async () => setMfa(await mfaRequest("status"))}
        />
      )}
      <label className="block text-sm">
        Périmètre
        <select
          className="field mt-1 min-h-11"
          {...form.register("scope", {
            onChange: () => form.setValue("employeeId", undefined),
          })}
        >
          <option value="BUSINESS_ARCHIVE">Archive d’un employé parti</option>
          <option value="AUDIT">Journal d’audit entier</option>
          <option value="NOTIFICATIONS">Toutes les notifications</option>
        </select>
      </label>
      {scope === "BUSINESS_ARCHIVE" && (
        <label className="block text-sm">
          Employé (page courante)
          <select
            className="field mt-1 min-h-11"
            {...form.register("employeeId")}
          >
            <option value="">Choisir</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.firstName} {e.lastName}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="block text-sm">
        Décision
        <select className="field mt-1 min-h-11" {...form.register("decision")}>
          <option value="RETAIN">Conserver avec justification</option>
          {scope === "BUSINESS_ARCHIVE" && (
            <option value="REFER_FOR_ERASURE">
              Soumettre à une future revue d’effacement
            </option>
          )}
          <option value="RELEASE">Lever la conservation justifiée</option>
        </select>
      </label>
      <label className="block text-sm">
        Justification (sans détail personnel inutile)
        <textarea
          className="field mt-1 min-h-24"
          {...form.register("reason")}
          minLength={15}
          maxLength={2000}
        />
      </label>
      <label className="block text-sm">
        Prochain examen (demain à un an)
        <input
          type="date"
          className="field mt-1 min-h-11"
          {...form.register("reviewDate")}
        />
      </label>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" {...form.register("confirmed")} />
        Je confirme cette décision et sa portée.
      </label>
      {(error || Object.keys(form.formState.errors).length > 0) && (
        <p role="alert" className="text-sm text-danger">
          {error ||
            "Complétez le périmètre, la justification, la date et la confirmation."}
        </p>
      )}
      <Button disabled={!mfa.recent || form.formState.isSubmitting}>
        Enregistrer la décision
      </Button>
    </form>
  );
}
