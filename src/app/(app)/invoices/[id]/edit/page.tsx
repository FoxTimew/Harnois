import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { invoiceDetail, invoiceOptions } from "@/server/services/invoices";
import { invoiceFieldsSchema } from "@/lib/invoice-validation";
import { pageRecord } from "@/server/page-record";
import { InvoiceEditor } from "@/components/invoices/editor";
import { PageHeading } from "@/components/layout/page-heading";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params,
    { user, session } = await requirePageUser(`/invoices/${id}/edit`, {
      permission: { action: "update", resource: "invoices" },
    });
  const actor = { userId: user.id, sessionId: session.id },
    r = await pageRecord(() => invoiceDetail(getDb(), actor, id)),
    options = await invoiceOptions(getDb(), actor);
  const fields = invoiceFieldsSchema.parse({
    number: r.number,
    supplierId: r.supplierId,
    issueDate: r.issueDate,
    dueDate: r.dueDate,
    amountExclTax: r.amountExclTax,
    taxAmount: r.taxAmount,
    amountInclTax: r.amountInclTax,
    currency: r.currency,
    externalUrl: r.externalUrl,
    notes: r.notes,
    equipmentIds: r.equipments.map((e) => e.id),
    subscriptionIds: r.subscriptions.map((s) => s.id),
  });
  return (
    <section className="max-w-4xl">
      <PageHeading
        eyebrow="FINANCES / MODIFICATION"
        title={r.number}
        description={r.supplier.name}
      />
      <InvoiceEditor
        initial={fields}
        options={options}
        id={id}
        updatedAt={r.updatedAt}
        locked={r.status !== "PENDING"}
      />
    </section>
  );
}
