"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { invoiceAction } from "@/app/(app)/invoices/actions";
import { actionMessage } from "@/lib/action-result";
import { todayInParis } from "@/lib/date-only";
import { Button } from "@/components/ui/button";
export function InvoiceStatusActions({
  id,
  updatedAt,
  status,
}: {
  id: string;
  updatedAt: string;
  status: string;
}) {
  const [pending, start] = useTransition(),
    [message, setMessage] = useState(""),
    [paidAt, setPaidAt] = useState(todayInParis()),
    router = useRouter();
  const change = (operation: "pay" | "reopen" | "cancel") => {
    if (
      operation !== "pay" &&
      !window.confirm(
        operation === "cancel"
          ? "Annuler définitivement cette facture ?"
          : "Corriger le paiement et remettre cette facture à payer ?",
      )
    )
      return;
    start(async () => {
      const r = await invoiceAction({
        id,
        updatedAt,
        operation,
        paidAt: operation === "pay" ? paidAt : null,
      });
      setMessage(r.error ? actionMessage(r.error) : "Statut enregistré.");
      if (!r.error) router.refresh();
    });
  };
  if (status === "CANCELLED") return null;
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-end gap-3">
        {status === "PENDING" ? (
          <>
            <label className="text-sm">
              Date de paiement
              <input
                className="field mt-2"
                type="date"
                value={paidAt}
                max={todayInParis()}
                onChange={(e) => setPaidAt(e.target.value)}
              />
            </label>
            <Button disabled={pending} onClick={() => change("pay")}>
              Marquer comme payée
            </Button>
            <Button
              disabled={pending}
              variant="outline"
              onClick={() => change("cancel")}
            >
              Annuler la facture
            </Button>
          </>
        ) : (
          <Button
            disabled={pending}
            variant="outline"
            onClick={() => change("reopen")}
          >
            Corriger le paiement
          </Button>
        )}
      </div>
      {message && (
        <p role="status" className="mt-3 text-sm">
          {message}
        </p>
      )}
    </div>
  );
}
