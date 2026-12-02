import { getDb } from "@/server/db";
import { assignTicket } from "@/server/services/tickets";
import { ticketAssignmentSchema } from "@/lib/ticket-validation";
import { ticketMutation } from "@/server/tickets/http";
export const runtime = "nodejs";
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return ticketMutation(request, ticketAssignmentSchema, async (actor, input) =>
    assignTicket(getDb(), actor, (await context.params).id, input),
  );
}
