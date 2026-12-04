"use client";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  launchChecklistSchema,
  checklistTypeLabels,
} from "@/lib/checklist-validation";
import type { checklistLaunchOptions } from "@/server/services/checklists";
import { checklistAction } from "@/app/(app)/checklists/actions";
import { actionMessage } from "@/lib/action-result";
import { Button } from "@/components/ui/button";
export function LaunchForm({
  options,
  employeeId = "",
  type,
}: {
  options: Awaited<ReturnType<typeof checklistLaunchOptions>>;
  employeeId?: string;
  type?: string;
}) {
  const router = useRouter(),
    [message, setMessage] = useState("");
  const form = useForm<z.infer<typeof launchChecklistSchema>>({
    resolver: zodResolver(launchChecklistSchema),
    defaultValues: {
      employeeId,
      templateId: options.templates.find((t) => t.type === type)?.id ?? "",
    },
  });
  const templateId = useWatch({ control: form.control, name: "templateId" }),
    other =
      options.templates.find((t) => t.id === templateId)?.type === "OTHER";
  const input = "mt-2 w-full rounded-lg border bg-background px-3 py-2";
  return (
    <form
      className="max-w-2xl space-y-5 rounded-2xl border bg-card p-5 sm:p-8"
      onSubmit={form.handleSubmit(
        async (data) => {
          const result = await checklistAction("launch", {
            ...data,
            ...(!other ? { referenceDate: undefined } : {}),
          });
          if (result.error) setMessage(actionMessage(result.error));
          else {
            router.push("/checklists/" + result.id);
            router.refresh();
          }
        },
        () => setMessage("Sélectionnez un employé et un modèle."),
      )}
    >
      <label className="block text-sm">
        Employé
        <select className={input} {...form.register("employeeId")} required>
          <option value="">Choisir un employé</option>
          {options.employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.firstName} {e.lastName}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        Modèle
        <select className={input} {...form.register("templateId")} required>
          <option value="">Choisir un modèle actif</option>
          {options.templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} · {checklistTypeLabels[t.type]}
            </option>
          ))}
        </select>
      </label>
      {other && (
        <label className="block text-sm">
          Date de référence (facultative)
          <input
            type="date"
            className={input}
            {...form.register("referenceDate", {
              setValueAs: (v) => v || null,
            })}
          />
        </label>
      )}
      <p className="text-sm text-muted-foreground">
        Les échéances d’arrivée ou de départ viennent de la fiche employé. Si la
        date manque, les tâches restent à planifier.
      </p>
      {!options.templates.length && (
        <p role="status">
          Aucun modèle actif. Un administrateur ou responsable IT doit en créer
          un.
        </p>
      )}
      {message && (
        <p role="alert" className="text-sm text-danger">
          {message}
        </p>
      )}
      <Button
        disabled={form.formState.isSubmitting || !options.templates.length}
      >
        Lancer la checklist
      </Button>
    </form>
  );
}
