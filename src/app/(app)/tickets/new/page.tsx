import { requirePageUser } from "@/server/auth/require-page-user";
import { getDb } from "@/server/db";
import { ticketOptions } from "@/server/services/tickets";
import { TicketForm } from "@/components/tickets/form";
import { PageHeading } from "@/components/layout/page-heading";
export default async function NewTicketPage() {
  const { user, session } = await requirePageUser("/tickets/new", {
    permission: { action: "create", resource: "tickets" },
  });
  const options = await ticketOptions(getDb(), {
    userId: user.id,
    sessionId: session.id,
  });
  return (
    <>
      <PageHeading
        title="Nouveau ticket"
        description="Décrivez votre besoin. L’équipe IT pourra suivre et traiter votre demande."
      />
      <TicketForm options={options} />
    </>
  );
}
