import { imageAccept } from "@/lib/attachment-validation";
export const ticketFileAccept = "application/pdf," + imageAccept;
export async function ticketRequest(
  url: string,
  input: unknown,
  method = "POST",
) {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message ?? "L’opération a échoué.");
  return result as { id: string; number?: number };
}
export async function uploadTicketFiles(
  kind: "ticket" | "ticketComment",
  id: string,
  files: File[],
) {
  for (let i = 0; i < files.length; i++) {
    try {
      if (files[i].size > 10_000_000)
        throw new Error("Un fichier dépasse la limite de 10 Mo.");
      const response = await fetch(
        "/api/attachments/upload/" + kind + "/" + id,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/octet-stream",
            "X-File-Name": encodeURIComponent(files[i].name),
          },
          body: files[i],
        },
      );
      if (!response.ok) {
        const result = await response.json();
        return {
          remaining: files.slice(i),
          error: result.message ?? "Envoi interrompu. Réessayez.",
        };
      }
    } catch {
      return {
        remaining: files.slice(i),
        error:
          "Envoi impossible. Vérifiez la connexion et la limite de 10 Mo par fichier, puis réessayez.",
      };
    }
  }
  return { remaining: [] as File[], error: "" };
}
export function ticketDate(value: string | null) {
  return value
    ? new Intl.DateTimeFormat("fr-FR", {
        timeZone: "Europe/Paris",
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value))
    : "—";
}
