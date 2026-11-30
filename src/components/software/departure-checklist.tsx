"use client";
import { useState, useTransition } from "react";
import { softwareAction } from "@/app/(app)/software/actions";
import {
  licenseRemovalReminder,
  accessRemovalReminder,
} from "@/lib/software-validation";
import { actionMessage } from "@/lib/action-result";
import { Button } from "@/components/ui/button";
export function DepartureChecklist({
  employeeId,
  licenses,
  accesses,
}: {
  employeeId: string;
  licenses: { id: string; name: string }[];
  accesses: { id: string; name: string }[];
}) {
  const [pending, start] = useTransition(),
    [message, setMessage] = useState(""),
    [removed, setRemoved] = useState<string[]>([]);
  function revoke(kind: "all" | "licenses" | "accesses") {
    if (
      !window.confirm(
        "Retirer dans Harnois les licences et/ou accès sélectionnés ? Les plateformes ne seront pas modifiées.",
      )
    )
      return;
    const names = [
      ...(kind !== "accesses"
        ? licenses.map((l) => "Licence · " + l.name)
        : []),
      ...(kind !== "licenses" ? accesses.map((a) => "Accès · " + a.name) : []),
    ];
    start(async () => {
      const result = await softwareAction("departure", { employeeId, kind });
      setMessage(
        result.error
          ? actionMessage(result.error)
          : "Retrait enregistré. Terminez les actions chez les fournisseurs ci-dessous.",
      );
      if (!result.error) {
        setRemoved((current) => [...new Set([...current, ...names])]);
      }
    });
  }
  return (
    <aside className="mb-6 rounded-2xl border border-warning/40 bg-warning/10 p-5">
      <h2 className="text-lg font-semibold">
        Logiciels et accès à clôturer au départ
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Ils ne bloquent pas le départ. Harnois ne réalise aucune action chez les
        fournisseurs.
      </p>
      <div className="my-4 grid gap-4 sm:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold">
            Licences ({licenses.length})
          </h3>
          <ul className="mt-2 space-y-1 text-sm">
            {licenses.map((l) => (
              <li key={l.id}>{l.name}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold">Accès ({accesses.length})</h3>
          <ul className="mt-2 space-y-1 text-sm">
            {accesses.map((a) => (
              <li key={a.id}>{a.name}</li>
            ))}
          </ul>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={pending || (!licenses.length && !accesses.length)}
          onClick={() => revoke("all")}
        >
          Tout retirer dans Harnois
        </Button>
        <Button
          variant="outline"
          disabled={pending || !licenses.length}
          onClick={() => revoke("licenses")}
        >
          Retirer les licences
        </Button>
        <Button
          variant="outline"
          disabled={pending || !accesses.length}
          onClick={() => revoke("accesses")}
        >
          Retirer les accès
        </Button>
      </div>
      {message && (
        <p role="status" className="mt-4 text-sm">
          {message}
        </p>
      )}
      {removed.length > 0 && (
        <div className="mt-4 rounded-xl border bg-card p-4">
          <h3 className="font-semibold">
            Liste de contrôle chez les fournisseurs
          </h3>
          <ul className="my-3 space-y-2">
            {removed.map((name) => (
              <li key={name}>
                <label className="flex items-start gap-2 text-sm">
                  <input className="mt-1" type="checkbox" />
                  {name}
                </label>
              </li>
            ))}
          </ul>
          <p className="text-xs">{licenseRemovalReminder}</p>
          <p className="mt-2 text-xs">{accessRemovalReminder}</p>
        </div>
      )}
    </aside>
  );
}
