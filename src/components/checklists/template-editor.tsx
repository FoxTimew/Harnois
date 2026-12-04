"use client";
import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { useForm, useFieldArray, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2 } from "lucide-react";
import {
  templateSchema,
  checklistTypes,
  checklistTypeLabels,
  checklistActionKeys,
  checklistActionLabels,
} from "@/lib/checklist-validation";
import { checklistAction } from "@/app/(app)/checklists/actions";
import { actionMessage } from "@/lib/action-result";
import { Button } from "@/components/ui/button";
type Fields = z.input<typeof templateSchema>;
export function TemplateEditor({ initial }: { initial?: Fields }) {
  const router = useRouter(),
    [message, setMessage] = useState(""),
    [announcement, setAnnouncement] = useState(""),
    [reordering, setReordering] = useState(false),
    drag = useRef<number | null>(null);
  const form = useForm<Fields, unknown, z.output<typeof templateSchema>>({
    resolver: zodResolver(templateSchema),
    defaultValues: initial ?? {
      name: "",
      type: "ONBOARDING",
      description: "",
      isActive: true,
      items: [
        {
          label: "",
          description: "",
          isRequired: true,
          isActive: true,
          dueOffsetDays: 0,
          defaultAssigneeRole: "TECHNICIAN",
          actionKey: null,
        },
      ],
    },
  });
  const { fields, append, remove, move } = useFieldArray({
    control: form.control,
    name: "items",
    keyName: "fieldId",
  });
  const currentItems = useWatch({ control: form.control, name: "items" });
  function reorder(from: number, to: number) {
    if (from === to || to < 0 || to >= fields.length) return;
    move(from, to);
    setAnnouncement(
      `Tâche déplacée en position ${to + 1} sur ${fields.length}.`,
    );
  }
  const input = "mt-2 w-full rounded-lg border bg-background px-3 py-2 text-sm";
  return (
    <form
      className="space-y-6"
      onSubmit={form.handleSubmit(
        async (data) => {
          setMessage("");
          const result = await checklistAction("template", data);
          if (result.error) setMessage(actionMessage(result.error));
          else {
            router.push("/checklists/templates");
            router.refresh();
          }
        },
        () =>
          setMessage(
            "Vérifiez les champs. Un modèle exige au moins une tâche active obligatoire.",
          ),
      )}
    >
      <section className="grid gap-5 rounded-2xl border bg-card p-5 sm:grid-cols-2 sm:p-8">
        <label className="text-sm font-medium">
          Nom du modèle
          <input
            className={input}
            {...form.register("name")}
            required
            maxLength={120}
          />
        </label>
        <label className="text-sm font-medium">
          Type
          <select className={input} {...form.register("type")}>
            {checklistTypes.map((t) => (
              <option key={t} value={t}>
                {checklistTypeLabels[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm sm:col-span-2">
          Description
          <textarea
            className={input}
            {...form.register("description")}
            maxLength={4000}
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" {...form.register("isActive")} />
          Modèle actif
        </label>
      </section>
      <div>
        <h2 className="text-lg font-semibold">Ordre des tâches</h2>
        <Button
          type="button"
          variant="outline"
          className="mt-3"
          onClick={() => setReordering(!reordering)}
          aria-pressed={reordering}
        >
          {reordering ? "Modifier les champs" : "Réordonner les tâches"}
        </Button>
        <p className="mt-2 text-sm text-muted-foreground">
          Déplacez la poignée ou utilisez Monter / Descendre au clavier ou au
          toucher. Les checklists déjà lancées conservent leur copie.
        </p>
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
      <ol className="space-y-4">
        {fields.map((field, index) => (
          <li
            key={field.fieldId}
            data-testid="template-item"
            className="rounded-2xl border bg-card p-4 sm:p-6"
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (drag.current !== null) reorder(drag.current, index);
              drag.current = null;
            }}
          >
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                draggable
                onDragStart={(e) => {
                  drag.current = index;
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", String(index));
                }}
                onDragEnd={() => {
                  drag.current = null;
                }}
                aria-label={`Déplacer la tâche ${index + 1}`}
                className="cursor-grab rounded-lg border p-2"
              >
                <GripVertical className="pointer-events-none size-4" />
              </button>
              <span className="mr-auto min-w-0 flex-1 text-sm font-medium break-words">
                {index + 1}. {currentItems[index]?.label || "Sans libellé"}
              </span>
              <Button
                type="button"
                variant="outline"
                disabled={index === 0}
                onClick={() => reorder(index, index - 1)}
                aria-label={`Monter la tâche ${index + 1}`}
              >
                <ArrowUp className="size-4" />
                <span className="sr-only sm:not-sr-only">Monter</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={index === fields.length - 1}
                onClick={() => reorder(index, index + 1)}
                aria-label={`Descendre la tâche ${index + 1}`}
              >
                <ArrowDown className="size-4" />
                <span className="sr-only sm:not-sr-only">Descendre</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                aria-label={`Retirer la tâche ${index + 1}`}
                disabled={fields.length === 1}
                onClick={() => remove(index)}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
            <div
              className={reordering ? "hidden" : "grid gap-4 sm:grid-cols-2"}
            >
              <label className="text-sm sm:col-span-2">
                Libellé
                <input
                  className={input}
                  {...form.register(`items.${index}.label`)}
                  required
                  maxLength={200}
                />
              </label>
              <label className="text-sm sm:col-span-2">
                Consignes
                <textarea
                  className={input}
                  {...form.register(`items.${index}.description`)}
                  maxLength={4000}
                />
              </label>
              <label className="text-sm">
                Action liée
                <select
                  className={input}
                  {...form.register(`items.${index}.actionKey`, {
                    setValueAs: (v) => v || null,
                  })}
                >
                  <option value="">Tâche manuelle</option>
                  {checklistActionKeys.map((k) => (
                    <option value={k} key={k}>
                      {checklistActionLabels[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                Rôle proposé
                <select
                  className={input}
                  {...form.register(`items.${index}.defaultAssigneeRole`, {
                    setValueAs: (v) => v || null,
                  })}
                >
                  <option value="">Non attribué</option>
                  <option value="ADMIN">Administrateur</option>
                  <option value="IT_MANAGER">Responsable IT</option>
                  <option value="TECHNICIAN">Technicien</option>
                </select>
              </label>
              <label className="text-sm">
                Décalage (jours)
                <input
                  className={input}
                  type="number"
                  min={-3650}
                  max={3650}
                  {...form.register(`items.${index}.dueOffsetDays`, {
                    setValueAs: (v) => (v === "" ? null : Number(v)),
                  })}
                />
                <span className="mt-1 block text-xs text-muted-foreground">
                  Ex. −7 : une semaine avant. Vide : sans échéance.
                </span>
              </label>
              <div className="flex flex-wrap items-center gap-4 text-sm">
                <label>
                  <input
                    type="checkbox"
                    {...form.register(`items.${index}.isRequired`)}
                  />{" "}
                  Obligatoire
                </label>
                <label>
                  <input
                    type="checkbox"
                    {...form.register(`items.${index}.isActive`)}
                  />{" "}
                  Active
                </label>
              </div>
            </div>
          </li>
        ))}
      </ol>
      <Button
        type="button"
        variant="outline"
        onClick={() =>
          append({
            label: "",
            description: "",
            isRequired: true,
            isActive: true,
            dueOffsetDays: 0,
            defaultAssigneeRole: null,
            actionKey: null,
          })
        }
      >
        <Plus className="size-4" />
        Ajouter une tâche
      </Button>
      {message && (
        <p
          role="alert"
          className="rounded-lg bg-danger/10 p-3 text-sm text-danger"
        >
          {message}
        </p>
      )}
      <div>
        <Button disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting
            ? "Enregistrement…"
            : "Enregistrer le modèle"}
        </Button>
      </div>
    </form>
  );
}
