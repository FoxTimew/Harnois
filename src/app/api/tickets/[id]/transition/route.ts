import { getDb } from "@/server/db";
import { transitionTicket } from "@/server/services/tickets";
import { ticketTransitionSchema } from "@/lib/ticket-validation";
import { ticketMutation } from "@/server/tickets/http";
export const runtime = "nodejs";
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return ticketMutation(request, ticketTransitionSchema, async (actor, input) =>
    transitionTicket(getDb(), actor, (await context.params).id, input),
  );
}
