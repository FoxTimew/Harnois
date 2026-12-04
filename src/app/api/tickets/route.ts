import { getDb } from "@/server/db";
import { createTicket, listTickets } from "@/server/services/tickets";
import { ticketCreateSchema } from "@/lib/ticket-validation";
import { ticketRead, ticketMutation } from "@/server/tickets/http";
export const runtime = "nodejs";
export const GET = (request: Request) =>
  ticketRead(request, (actor) =>
    listTickets(
      getDb(),
      actor,
      Object.fromEntries(new URL(request.url).searchParams),
    ),
  );
export const POST = (request: Request) =>
  ticketMutation(request, ticketCreateSchema, (actor, input) =>
    createTicket(getDb(), actor, input),
  );
