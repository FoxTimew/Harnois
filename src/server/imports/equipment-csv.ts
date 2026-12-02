import "server-only";
import { ServiceError } from "@/server/services/errors";
import { readCsv } from "./csv";
import { csvRow } from "@/lib/csv";
export const equipmentCsvColumns = [
  "numero_inventaire",
  "designation",
  "categorie",
  "marque",
  "modele",
  "numero_serie",
  "statut",
  "etat",
  "date_achat",
  "prix_achat_ht",
  "fin_garantie",
  "amortissement_mois",
  "fournisseur",
  "site",
  "employe_email",
  "retour_prevu",
] as const;
export function readEquipmentCsv(bytes: Uint8Array, options: unknown = {}) {
  const result = readCsv(
    bytes,
    [...equipmentCsvColumns, "prix_achat"] as const,
    ["designation", "categorie"],
    options,
  );
  for (const row of result.records) {
    if ("prix_achat" in row.cells && "prix_achat_ht" in row.cells)
      throw new ServiceError("INVALID_CSV");
    if ("prix_achat" in row.cells) {
      row.cells.prix_achat_ht = row.cells.prix_achat;
      delete row.cells.prix_achat;
    }
  }
  return result;
}
export function equipmentCsvTemplate() {
  return (
    "\uFEFF" +
    csvRow([...equipmentCsvColumns]) +
    csvRow([
      "",
      "Ordinateur portable démonstration",
      "Informatique > Portables",
      "Exemple",
      "Bureau 14",
      "",
      "En stock",
      "Neuf",
      "15/01/2026",
      "1 299,90",
      "15/01/2029",
      "36",
      "Fournisseur Démonstration",
      "Siège Démonstration",
      "",
      "",
    ])
  );
}
