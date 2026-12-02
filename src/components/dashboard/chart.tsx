import Link from "next/link";
import { CostDecimal, formatCost } from "@/lib/subscription-costs";
/** Values stay Decimal; only dimensionless ratios become SVG coordinates. */
export function DashboardChart({
  title,
  rows,
  money = false,
}: {
  title: string;
  rows: { label: string; value: string; href: string }[];
  money?: boolean;
}) {
  const maximum = rows.reduce(
    (max, r) => CostDecimal.max(max, r.value),
    new CostDecimal(1),
  );
  return (
    <section className="min-w-0 rounded-2xl border bg-card p-5 sm:p-6">
      <h2 className="mb-5 text-base font-semibold">{title}</h2>
      <table className="w-full text-sm">
        <caption className="sr-only">{title} — données du graphique</caption>
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th scope="col" className="pb-3">
              Répartition
            </th>
            <th scope="col">
              <span className="sr-only">Représentation proportionnelle</span>
            </th>
            <th scope="col" className="pb-3 text-right">
              {money ? "Montant HT" : "Nombre"}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.href} className="border-t">
              <th
                scope="row"
                className="w-[42%] py-3 pr-3 text-left font-normal"
              >
                <Link
                  prefetch={false}
                  href={r.href}
                  className="text-primary hover:underline"
                >
                  {r.label}
                </Link>
              </th>
              <td className="px-2">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 100 12"
                  preserveAspectRatio="none"
                  className="h-3 w-full min-w-8 text-primary"
                >
                  <rect width="100" height="12" rx="3" className="fill-muted" />
                  <rect
                    width={new CostDecimal(r.value)
                      .div(maximum)
                      .times(100)
                      .toFixed(2)}
                    height="12"
                    rx="3"
                    fill="currentColor"
                  />
                </svg>
              </td>
              <td className="py-3 pl-3 text-right whitespace-nowrap tabular-nums">
                {money ? formatCost(r.value) : r.value}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && (
        <p className="py-5 text-sm text-muted-foreground">
          Aucune donnée pour cette période.
        </p>
      )}
    </section>
  );
}
