"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { invoiceFieldsSchema } from "@/lib/invoice-validation";
import { calculateInvoiceVat, vatRates } from "@/lib/invoice-amounts";
import { todayInParis } from "@/lib/date-only";
import type { invoiceOptions } from "@/server/services/invoices";
import { invoiceAction } from "@/app/(app)/invoices/actions";
import { FormPanel } from "@/components/forms/form-panel";
import { Button } from "@/components/ui/button";
type Fields = z.infer<typeof invoiceFieldsSchema>;
export function InvoiceEditor({
  initial,
  options,
  id,
  updatedAt,
  locked = false,
}: {
  initial: Fields;
  options: Awaited<ReturnType<typeof invoiceOptions>>;
  id?: string;
  updatedAt?: string;
  locked?: boolean;
}) {
  const router = useRouter();
  const form = useForm<Fields>({
    resolver: zodResolver(invoiceFieldsSchema) as Resolver<Fields>,
    defaultValues: initial,
  });
  const [rate, setRate] = useState("20"),
    [vatError, setVatError] = useState(""),
    [paid, setPaid] = useState(false),
    [paidAt, setPaidAt] = useState(todayInParis());
  const error = (key: keyof Fields) => (
    <span role="alert" className="mt-1 block text-xs text-danger">
      {form.formState.errors[key]?.message}
    </span>
  );
  return (
    <section className="rounded-2xl border bg-card p-5 sm:p-8">
      <FormPanel
        form={form}
        onSubmit={async (fields) => {
          const result = await invoiceAction({
            id,
            updatedAt,
            fields,
            initialStatus: paid ? "PAID" : "PENDING",
            paidAt: paid ? paidAt : null,
          });
          if (result.id) {
            router.push(`/invoices/${result.id}`);
            router.refresh();
          }
          return result;
        }}
      >
        {locked && (
          <p className="rounded-lg bg-muted p-3 text-sm">
            Les champs financiers sont verrouillés. Les notes et les
            rattachements restent modifiables.
          </p>
        )}
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="text-sm">
            Numéro de facture *
            <input
              className="field mt-2"
              readOnly={locked}
              {...form.register("number")}
            />
            {error("number")}
          </label>
          <label className="text-sm">
            Fournisseur *
            <select
              className="field mt-2"
              aria-disabled={locked}
              {...form.register("supplierId")}
              onChange={(e) => {
                if (!locked) form.setValue("supplierId", e.target.value);
                else e.target.value = initial.supplierId;
              }}
            >
              <option value="">Choisir…</option>
              {options.suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            {error("supplierId")}
          </label>
          <label className="text-sm">
            Date d’émission *
            <input
              className="field mt-2"
              type="date"
              readOnly={locked}
              {...form.register("issueDate")}
            />
            {error("issueDate")}
          </label>
          <label className="text-sm">
            Échéance
            <input
              className="field mt-2"
              type="date"
              readOnly={locked}
              {...form.register("dueDate", { setValueAs: (v) => v || null })}
            />
            {error("dueDate")}
          </label>
        </div>
        <div className="rounded-xl bg-muted/40 p-4 sm:p-5">
          <h2 className="mb-4 font-semibold">Montants en euros</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {(
              [
                ["amountExclTax", "Montant HT (€)"],
                ["taxAmount", "TVA (€)"],
                ["amountInclTax", "Montant TTC (€)"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="text-sm">
                {label}
                <input
                  className="field mt-2"
                  inputMode="decimal"
                  readOnly={locked}
                  {...form.register(key)}
                />
                {error(key)}
              </label>
            ))}
          </div>
          {!locked && (
            <div className="mt-5 flex flex-wrap items-end gap-3">
              <label className="text-sm">
                Taux de TVA
                <select
                  aria-label="Taux de TVA"
                  className="field mt-2"
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                >
                  {vatRates.map((r) => (
                    <option key={r} value={r}>
                      {r.replace(".", ",")} %
                    </option>
                  ))}
                </select>
              </label>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  try {
                    const v = calculateInvoiceVat(
                      form.getValues("amountExclTax"),
                      rate,
                    );
                    form.setValue("taxAmount", v.taxAmount);
                    form.setValue("amountInclTax", v.amountInclTax);
                    setVatError("");
                  } catch {
                    setVatError("Renseignez un montant HT valide.");
                  }
                }}
              >
                Calculer la TVA et le TTC
              </Button>
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            Facture à plusieurs taux : saisissez directement la TVA et le TTC
            figurant sur le document. HT + TVA doit être égal au TTC.
          </p>
          {vatError && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {vatError}
            </p>
          )}
        </div>
        {!id && (
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={paid}
                onChange={(e) => setPaid(e.target.checked)}
              />
              Facture déjà payée
            </label>
            {paid && (
              <label className="text-sm">
                Date de paiement
                <input
                  className="field mt-2"
                  type="date"
                  value={paidAt}
                  max={todayInParis()}
                  onChange={(e) => setPaidAt(e.target.value)}
                  required
                />
              </label>
            )}
          </div>
        )}
        <div className="grid gap-5 sm:grid-cols-2">
          {(
            [
              [
                "equipmentIds",
                "Équipements",
                options.equipments.map((e) => ({
                  id: e.id,
                  label: `${e.inventoryNumber} · ${e.name}`,
                })),
              ],
              [
                "subscriptionIds",
                "Abonnements",
                options.subscriptions.map((s) => ({
                  id: s.id,
                  label: `${s.plan.software.name} · ${s.plan.name}`,
                })),
              ],
            ] as const
          ).map(([key, label, choices]) => (
            <fieldset key={key} className="min-w-0 rounded-xl border p-4">
              <legend className="px-2 text-sm font-medium">{label}</legend>
              <div className="max-h-48 space-y-3 overflow-y-auto">
                {choices.length ? (
                  choices.map((c) => (
                    <label
                      key={c.id}
                      className="flex items-start gap-2 text-sm"
                    >
                      <input
                        className="mt-1"
                        type="checkbox"
                        value={c.id}
                        {...form.register(key)}
                      />
                      <span className="break-words">{c.label}</span>
                    </label>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Aucun élément disponible.
                  </p>
                )}
              </div>
            </fieldset>
          ))}
        </div>
        <label className="block text-sm">
          Lien externe
          <input
            type="url"
            className="field mt-2"
            {...form.register("externalUrl", { setValueAs: (v) => v || null })}
          />
          {error("externalUrl")}
        </label>
        <label className="block text-sm">
          Notes
          <textarea
            className="field mt-2 min-h-24"
            {...form.register("notes", { setValueAs: (v) => v || null })}
          />
          {error("notes")}
        </label>
      </FormPanel>
    </section>
  );
}
