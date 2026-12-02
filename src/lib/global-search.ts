import { z } from "zod";
import { normalizeSearch } from "./search-text";
export const globalSearchSchema = z
  .object({
    q: z
      .string()
      .max(100)
      .transform(normalizeSearch)
      .pipe(z.string().min(2).max(100)),
  })
  .strict();
export const searchTypeLabels = {
  employees: "Employés",
  equipment: "Équipements",
  software: "Logiciels",
  accounts: "Comptes",
  invoices: "Factures",
  tickets: "Tickets",
} as const;
export type SearchHit = {
  type: keyof typeof searchTypeLabels;
  id: string;
  label: string;
  detail: string | null;
  href: string;
  exact: boolean;
};
export type SearchResult = { results: SearchHit[]; exactHref: string | null };
