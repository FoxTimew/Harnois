"use client";
import { useRouter } from "next/navigation";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  softwareFieldsSchema,
  planFieldsSchema,
  subscriptionFieldsSchema,
  accountFieldsSchema,
  cycleLabels,
} from "@/lib/software-validation";
import { softwareAction } from "@/app/(app)/software/actions";
import { FormPanel } from "@/components/forms/form-panel";
type Field = {
  name: string;
  label: string;
  type?: "checkbox" | "number" | "date" | "textarea";
  required?: boolean;
  options?: { value: string; label: string }[];
};
type Choice = { id: string; name: string };
const cycles = Object.entries(cycleLabels).map(([value, label]) => ({
  value,
  label,
}));
const schemas = {
  software: softwareFieldsSchema,
  plan: planFieldsSchema,
  subscription: subscriptionFieldsSchema,
  account: accountFieldsSchema,
};
export function DomainEditor({
  kind,
  initial,
  id,
  updatedAt,
  options = {},
  operation = "save",
  initialStatus = "ACTIVE",
}: {
  kind: keyof typeof schemas;
  initial: Record<string, unknown>;
  id?: string;
  updatedAt?: string;
  options?: Record<string, Choice[]>;
  operation?: "save" | "renew";
  initialStatus?: "ACTIVE" | "TRIAL";
}) {
  const router = useRouter();
  const form = useForm<Record<string, unknown>>({
    resolver: zodResolver(schemas[kind]) as unknown as Resolver<
      Record<string, unknown>
    >,
    defaultValues: initial,
  });
  const choices = (name: string) =>
    (options[name] ?? []).map((r) => ({ value: r.id, label: r.name }));
  const fields: Field[] =
    kind === "software"
      ? [
          { name: "name", label: "Nom du logiciel", required: true },
          { name: "vendor", label: "Éditeur" },
          { name: "category", label: "Catégorie" },
          { name: "website", label: "Site web" },
          {
            name: "supplierId",
            label: "Fournisseur",
            options: choices("suppliers"),
          },
          { name: "description", label: "Description", type: "textarea" },
        ]
      : kind === "plan"
        ? [
            { name: "name", label: "Nom de l’offre", required: true },
            {
              name: "billingCycle",
              label: "Cycle de facturation",
              options: cycles,
              required: true,
            },
            { name: "listPrice", label: "Prix catalogue par siège HT (€)" },
          ]
        : kind === "subscription"
          ? [
              {
                name: "planId",
                label: "Offre",
                options: choices("plans"),
                required: true,
              },
              {
                name: "organizationId",
                label: "Organisation (ventilation des coûts)",
                options: choices("organizations"),
              },
              {
                name: "seats",
                label: "Sièges achetés",
                type: "number",
                required: true,
              },
              {
                name: "unitPrice",
                label: "Prix réel par siège et par cycle HT (€)",
                required: true,
              },
              {
                name: "billingCycle",
                label: "Cycle de facturation",
                options: cycles,
                required: true,
              },
              {
                name: "startDate",
                label: "Date de début",
                type: "date",
                required: true,
              },
              {
                name: "renewalDate",
                label: "Date de renouvellement",
                type: "date",
              },
              { name: "endDate", label: "Date de fin (incluse)", type: "date" },
              {
                name: "autoRenew",
                label: "Renouvellement automatique",
                type: "checkbox",
              },
              { name: "contractRef", label: "Référence du contrat" },
              { name: "notes", label: "Notes", type: "textarea" },
            ]
          : [
              {
                name: "softwareId",
                label: "Logiciel",
                options: choices("software"),
                required: true,
              },
              {
                name: "identifier",
                label: "Identifiant sur la plateforme",
                required: true,
              },
              { name: "isShared", label: "Compte partagé", type: "checkbox" },
              {
                name: "mfaEnabled",
                label: "MFA activée sur la plateforme",
                type: "checkbox",
              },
              {
                name: "status",
                label: "Statut",
                options: [
                  { value: "ACTIVE", label: "Actif" },
                  { value: "SUSPENDED", label: "Suspendu" },
                  { value: "DELETED", label: "Archivé" },
                ],
                required: true,
              },
              { name: "url", label: "URL de connexion" },
              {
                name: "passwordManagerLocation",
                label: "Emplacement dans le gestionnaire de mots de passe",
              },
              { name: "notes", label: "Notes", type: "textarea" },
            ];
  return (
    <section className="rounded-2xl border bg-card p-5 sm:p-8">
      <FormPanel
        form={form}
        submitLabel={
          operation === "renew" ? "Renouveler l’abonnement" : "Enregistrer"
        }
        onSubmit={async (fields) => {
          const result = await softwareAction(kind, {
            ...(id ? { id, updatedAt } : {}),
            ...(kind !== "account" ? { operation } : {}),
            ...(kind === "subscription" ? { initialStatus } : {}),
            fields,
          });
          if (result.id) {
            router.push(
              kind === "plan"
                ? "/software/" + String(initial.softwareId)
                : `/${kind === "software" ? "software" : kind === "subscription" ? "subscriptions" : "accounts"}/${result.id}`,
            );
            router.refresh();
          }
          return result;
        }}
      >
        <div className="grid gap-5 sm:grid-cols-2">
          {fields.map((f) => (
            <label
              key={f.name}
              className={`space-y-2 text-sm ${f.type === "textarea" ? "sm:col-span-2" : ""}`}
            >
              <span className="block">
                {f.label}
                {f.required ? " *" : ""}
              </span>
              {f.options ? (
                <select
                  className="field"
                  {...form.register(f.name, {
                    setValueAs: (v) => (v === "" ? null : v),
                  })}
                >
                  <option value="">Choisir…</option>
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : f.type === "checkbox" ? (
                <input
                  type="checkbox"
                  className="size-4"
                  {...form.register(f.name)}
                />
              ) : f.type === "textarea" ? (
                <textarea
                  className="field min-h-24"
                  {...form.register(f.name, {
                    setValueAs: (v) => (v === "" ? null : v),
                  })}
                />
              ) : (
                <input
                  className="field"
                  type={f.type ?? "text"}
                  {...form.register(
                    f.name,
                    f.type === "number"
                      ? { valueAsNumber: true }
                      : f.required
                        ? {}
                        : { setValueAs: (v) => (v === "" ? null : v) },
                  )}
                />
              )}
              <span role="alert" className="block text-xs text-danger">
                {String(form.formState.errors[f.name]?.message ?? "")}
              </span>
              {kind === "account" && f.name === "notes" && (
                <span className="block text-xs text-muted-foreground">
                  Ne saisissez jamais de mot de passe ici.
                </span>
              )}
            </label>
          ))}
        </div>
        {kind === "subscription" && (
          <p className="text-xs text-muted-foreground">
            Saisissez 0 pour un essai gratuit. Sans échéance renseignée, la
            première échéance est calculée à partir du début plus un cycle. Les
            achats uniques n’ont ni renouvellement automatique ni date de
            renouvellement.
          </p>
        )}
      </FormPanel>
    </section>
  );
}
