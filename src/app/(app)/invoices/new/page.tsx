import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { invoiceOptions } from "@/server/services/invoices";
import { todayInParis } from "@/lib/date-only";
import { InvoiceEditor } from "@/components/invoices/editor";
import { PageHeading } from "@/components/layout/page-heading";
export default async function Page() {
  const { user, session } = await requirePageUser("/invoices/new", {
    permission: { action: "create", resource: "invoices" },
  });
  const options = await invoiceOptions(getDb(), {
    userId: user.id,
    sessionId: session.id,
  });
  return (
    <section className="max-w-4xl">
      <PageHeading
        eyebrow="FINANCES / NOUVELLE FACTURE"
        title="Ajouter une facture"
        description="Saisissez les montants du document. Vous pourrez joindre les fichiers après l’enregistrement."
      />
      <InvoiceEditor
        options={options}
        initial={{
          number: "",
          supplierId: "",
          issueDate: todayInParis(),
          dueDate: null,
          amountExclTax: "0.00",
          taxAmount: "0.00",
          amountInclTax: "0.00",
          currency: "EUR",
          notes: null,
          externalUrl: null,
          equipmentIds: [],
          subscriptionIds: [],
        }}
      />
    </section>
  );
}
