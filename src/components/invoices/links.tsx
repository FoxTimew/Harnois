"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { invoiceLinkAction } from "@/app/(app)/invoices/actions";
import { actionMessage } from "@/lib/action-result";
import { formatCost } from "@/lib/subscription-costs";
import { Button } from "@/components/ui/button";
import type { invoiceLinks } from "@/server/services/invoices";
export function InvoiceLinks({
  result,
  kind,
  parentId,
}: {
  result: Awaited<ReturnType<typeof invoiceLinks>>;
  kind: "equipment" | "subscription";
  parentId: string;
}) {
  const [selected, setSelected] = useState(""),
    [message, setMessage] = useState(""),
    [pending, start] = useTransition(),
    router = useRouter();
  const change = (invoiceId: string, updatedAt: string, link: boolean) =>
    start(async () => {
      const r = await invoiceLinkAction({
        invoiceId,
        updatedAt,
        kind,
        parentId,
        link,
      });
      setMessage(r.error ? actionMessage(r.error) : "Rattachement enregistré.");
      if (!r.error) {
        setSelected("");
        router.refresh();
      }
    });
  return (
    <section className="rounded-2xl border bg-card p-5 sm:p-8">
      <h2 className="mb-4 text-lg font-semibold">Factures rattachées</h2>
      <ul className="space-y-3">
        {result.linked.map((r) => (
          <li
            key={r.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3"
          >
            <Link
              className="text-sm font-medium text-primary"
              href={`/invoices/${r.id}`}
            >
              {r.number} · {r.supplier.name}
              <span className="mt-1 block text-xs text-muted-foreground">
                {formatCost(r.amountInclTax)} TTC
              </span>
            </Link>
            <Button
              variant="ghost"
              disabled={pending}
              onClick={() => change(r.id, r.updatedAt, false)}
            >
              Détacher
            </Button>
          </li>
        ))}
      </ul>
      {!result.linked.length && (
        <p className="text-sm text-muted-foreground">
          Aucune facture rattachée.
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 text-sm">
          Rattacher une facture
          <select
            className="field mt-2"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="">Choisir…</option>
            {result.available.map((r) => (
              <option key={r.id} value={r.id}>
                {r.number} · {r.supplier.name}
              </option>
            ))}
          </select>
        </label>
        <Button
          disabled={pending || !selected}
          onClick={() => {
            const r = result.available.find((r) => r.id === selected);
            if (r) change(r.id, r.updatedAt, true);
          }}
        >
          Rattacher
        </Button>
      </div>
      {message && (
        <p role="status" className="mt-3 text-sm">
          {message}
        </p>
      )}
    </section>
  );
}
