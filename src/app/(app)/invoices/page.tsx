import Link from "next/link";
import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { listInvoices, invoiceOptions } from "@/server/services/invoices";
import { InvoiceTable } from "@/components/invoices/table";
import { PageHeading } from "@/components/layout/page-heading";
import { buttonVariants } from "@/components/ui/button";
import type { SearchParams } from "@/lib/table-query";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, session } = await requirePageUser("/invoices", {
    permission: { action: "read", resource: "invoices" },
  });
  const actor = { userId: user.id, sessionId: session.id },
    db = getDb();
  const [result, options] = await Promise.all([
    listInvoices(db, actor, await searchParams),
    invoiceOptions(db, actor),
  ]);
  return (
    <section>
      <PageHeading
        eyebrow="FINANCES"
        title="Factures"
        description="Suivez les paiements, retrouvez les documents et préparez votre export comptable."
      >
        <Link className={buttonVariants()} href="/invoices/new">
          Ajouter une facture
        </Link>
      </PageHeading>
      <InvoiceTable result={result} suppliers={options.suppliers} />
    </section>
  );
}
