import { getDb } from "@/server/db";
import { addTicketComment } from "@/server/services/tickets";
import { ticketCommentSchema } from "@/lib/ticket-validation";
import { ticketMutation } from "@/server/tickets/http";
export const runtime = "nodejs";
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return ticketMutation(request, ticketCommentSchema, async (actor, input) =>
    addTicketComment(getDb(), actor, (await context.params).id, input),
  );
}
