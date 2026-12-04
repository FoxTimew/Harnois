"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import {
  ticketCreateSchema,
  ticketTypes,
  ticketPriorities,
  ticketTypeLabels,
  ticketPriorityLabels,
} from "@/lib/ticket-validation";
import type { ticketOptions } from "@/server/services/tickets";
import { ticketRequest, ticketFileAccept, uploadTicketFiles } from "./client";
type Options = Awaited<ReturnType<typeof ticketOptions>>;
export function TicketForm({ options: initial }: { options: Options }) {
  const [options, setOptions] = useState(initial),
    [search, setSearch] = useState(""),
    [files, setFiles] = useState<File[]>([]),
    [created, setCreated] = useState<string | null>(null),
    [error, setError] = useState("");
  const router = useRouter();
  const form = useForm<
    z.input<typeof ticketCreateSchema>,
    unknown,
    z.output<typeof ticketCreateSchema>
  >({
    resolver: zodResolver(ticketCreateSchema),
    defaultValues: {
      title: "",
      description: "",
      type: "INCIDENT",
      priority: "MEDIUM",
      requesterId: initial.it ? (initial.employeeId ?? undefined) : undefined,
      equipmentId: null,
      softwareId: null,
    },
  });
  const busy = form.formState.isSubmitting;
  async function findOptions() {
    try {
      const r = await fetch(
        "/api/tickets/options?q=" + encodeURIComponent(search),
      );
      if (!r.ok) throw new Error();
      setOptions(await r.json());
    } catch {
      setError("Impossible de charger les choix.");
    }
  }
  return (
    <form
      className="space-y-6 rounded-2xl border bg-card p-5 sm:p-8"
      onSubmit={form.handleSubmit(async (data) => {
        setError("");
        try {
          const id = created ?? (await ticketRequest("/api/tickets", data)).id;
          setCreated(id);
          const result = await uploadTicketFiles("ticket", id, files);
          setFiles(result.remaining);
          if (result.error) {
            setError("Ticket enregistré. " + result.error);
            return;
          }
          router.push("/tickets/" + id);
          router.refresh();
        } catch (e) {
          setError(e instanceof Error ? e.message : "Connexion interrompue.");
        }
      })}
    >
      <fieldset disabled={busy || !!created} className="space-y-5">
        <label className="block text-sm font-medium">
          Titre
          <input
            className="field mt-2"
            maxLength={200}
            {...form.register("title")}
            required
          />
        </label>
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Type
            <select className="field mt-2" {...form.register("type")}>
              {ticketTypes.map((v) => (
                <option key={v} value={v}>
                  {ticketTypeLabels[v]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium">
            Priorité
            <select className="field mt-2" {...form.register("priority")}>
              {ticketPriorities.map((v) => (
                <option key={v} value={v}>
                  {ticketPriorityLabels[v]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="block text-sm font-medium">
          Description
          <textarea
            className="field mt-2 min-h-40"
            maxLength={20_000}
            {...form.register("description")}
            required
          />
        </label>
        <p className="text-xs text-muted-foreground">
          Texte brut. Décrivez le problème et les étapes pour le reproduire,
          sans mot de passe ni secret.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0 flex-1 text-sm">
            Rechercher dans les choix
            <input
              className="field mt-2"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              maxLength={100}
            />
          </label>
          <Button
            type="button"
            variant="outline"
            onClick={() => void findOptions()}
          >
            Actualiser les choix
          </Button>
        </div>
        {options.limited && (
          <p className="text-sm text-muted-foreground">
            Les 100 premiers choix sont affichés. Précisez la recherche.
          </p>
        )}
        {options.it ? (
          <label className="block text-sm font-medium">
            Demandeur
            <select
              className="field mt-2"
              required
              {...form.register("requesterId", {
                setValueAs: (v) => v || undefined,
              })}
            >
              <option value="">Choisir un employé</option>
              {options.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.firstName} {e.lastName}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="text-sm">
            Demandeur : votre fiche employé. Vous pouvez sélectionner votre
            matériel et vos logiciels.
          </p>
        )}
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="text-sm">
            Équipement concerné
            <select
              className="field mt-2"
              {...form.register("equipmentId", {
                setValueAs: (v) => v || null,
              })}
            >
              <option value="">Aucun</option>
              {options.equipment.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.assetTag} · {e.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Logiciel concerné
            <select
              className="field mt-2"
              {...form.register("softwareId", { setValueAs: (v) => v || null })}
            >
              <option value="">Aucun</option>
              {options.software.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="block text-sm font-medium">
          Pièces jointes
          <input
            className="field mt-2"
            type="file"
            multiple
            accept={ticketFileAccept}
            onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
          />
        </label>
        <p className="text-xs text-muted-foreground">
          PDF, JPEG, PNG ou WEBP · 10 Mo par fichier · 20 fichiers et 100 Mo par
          ticket.
        </p>
      </fieldset>
      {!!Object.keys(form.formState.errors).length && (
        <p role="alert" className="text-sm text-danger">
          Vérifiez les champs : titre et description obligatoires, choix
          valides.
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-danger/10 p-3 text-sm text-danger"
        >
          {error}
        </p>
      )}
      {created && (
        <p className="text-sm">
          <Link className="underline" href={"/tickets/" + created}>
            Ouvrir le ticket enregistré
          </Link>
          {files.length > 0 && " · " + files.length + " fichier(s) à envoyer"}
        </p>
      )}
      <Button disabled={busy}>
        {busy
          ? "Enregistrement…"
          : created
            ? "Réessayer les fichiers"
            : "Créer le ticket"}
      </Button>
    </form>
  );
}
