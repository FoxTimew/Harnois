import { getDb } from "@/server/db";
import { ticketOptions } from "@/server/services/tickets";
import { ticketRead } from "@/server/tickets/http";
export const runtime = "nodejs";
export const GET = (request: Request) =>
  ticketRead(request, (actor) =>
    ticketOptions(
      getDb(),
      actor,
      new URL(request.url).searchParams.get("q") ?? "",
      new URL(request.url).searchParams.get("mode") === "filter"
        ? "filter"
        : "create",
    ),
  );
