import { getDb } from "@/server/db";
import { ticketDetail, changeTicketPriority } from "@/server/services/tickets";
import { ticketPrioritySchema } from "@/lib/ticket-validation";
import { ticketRead, ticketMutation } from "@/server/tickets/http";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, context: Context) {
  return ticketRead(request, async (actor) =>
    ticketDetail(getDb(), actor, (await context.params).id),
  );
}
export async function PATCH(request: Request, context: Context) {
  return ticketMutation(request, ticketPrioritySchema, async (actor, input) =>
    changeTicketPriority(getDb(), actor, (await context.params).id, input),
  );
}
