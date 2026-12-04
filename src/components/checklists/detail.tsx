"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Check, AlertTriangle, Clock3 } from "lucide-react";
import type { checklistDetail } from "@/server/services/checklists";
import type { checklistActionOptions } from "@/server/checklists/actions";
import { checklistAction } from "@/app/(app)/checklists/actions";
import {
  checklistTypeLabels,
  checklistStatusLabels,
  checklistActionLabels,
} from "@/lib/checklist-validation";
import { actionMessage } from "@/lib/action-result";
import { displayCivilDate, dateOnly, todayInParis } from "@/lib/date-only";
import {
  conditionLabels,
  equipmentConditions,
} from "@/lib/equipment-validation";
import { formatDate } from "@/lib/format";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { RecentVerification } from "@/components/mfa/verification";
import { mfaRequest, type MfaStatus } from "@/lib/mfa-client";
import { PageHeading } from "@/components/layout/page-heading";
type Detail = Awaited<ReturnType<typeof checklistDetail>>;
type Options = Awaited<ReturnType<typeof checklistActionOptions>>;
const control = "mt-2 w-full rounded-lg border bg-background px-3 py-2 text-sm";
const eventLabels: Record<string, string> = {
  LAUNCHED: "Checklist lancée",
  STARTED: "Démarrée",
  CANCELLED: "Annulée",
  COMPLETED: "Terminée",
  REOPENED: "Rouverte",
  RESCHEDULED: "Échéances replanifiées",
  ITEM_ASSIGNED: "Responsable modifié",
  ITEM_CHECKED: "Tâche validée",
  ITEM_UNCHECKED: "Tâche décochée",
  ITEM_COMMENTED: "Commentaire",
  ITEM_GENERATED: "Rappel éditeur ajouté",
  ACTION_EXECUTED: "Action exécutée",
  ITEM_OVERDUE: "Retard constaté",
};
function useAction() {
  const router = useRouter(),
    [error, setError] = useState(""),
    [pending, setPending] = useState(false);
  async function run(kind: string, input: unknown) {
    setError("");
    setPending(true);
    try {
      const result = await checklistAction(kind, input);
      if (result.error) {
        setError(actionMessage(result.error));
        toast.error(actionMessage(result.error));
        router.refresh();
      } else {
        toast.success(result.success);
        router.refresh();
      }
    } catch {
      setError("L’action n’a pas abouti. Réessayez.");
    } finally {
      setPending(false);
    }
  }
  return { run, error, pending };
}
function TaskCard({
  item,
  data,
  options,
  confirmOptional,
}: {
  item: Detail["items"][number];
  data: Detail;
  options: Options;
  confirmOptional: boolean;
}) {
  const { run, error, pending } = useAction(),
    [note, setNote] = useState(""),
    [reason, setReason] = useState(""),
    [assignee, setAssignee] = useState(item.assigneeId ?? "");
  const form = useForm({
    defaultValues: {
      returns: data.state.assignments.map((a) => ({
        assignmentId: a.id,
        operation: "return",
        conditionIn: "",
        notes: "",
      })),
      equipmentId: "",
      conditionOut: "",
      kind: "PERMANENT",
      expectedReturnDate: "",
      subscriptionId: "",
      accountId: "",
      accessRole: "",
    },
  });
  const closed = ["DONE", "CANCELLED"].includes(data.status),
    active = !closed,
    base = { id: item.id, version: item.version };
  const canAssign = (role: string) =>
    item.actionKey === "DEACTIVATE_USER"
      ? role === "ADMIN"
      : item.actionKey &&
          !["RETURN_ALL_EQUIPMENT", "ASSIGN_EQUIPMENT"].includes(item.actionKey)
        ? role !== "TECHNICIAN"
        : true;
  function execution() {
    const values = form.getValues();
    return {
      ...base,
      confirmed: true,
      confirmOptional,
      ...(item.actionKey === "RETURN_ALL_EQUIPMENT"
        ? {
            returns: values.returns.map((r) => ({
              ...r,
              conditionIn: r.conditionIn || undefined,
            })),
          }
        : {}),
      ...(item.actionKey === "ASSIGN_EQUIPMENT"
        ? {
            assignments: [
              {
                equipmentId: values.equipmentId,
                conditionOut: values.conditionOut,
                kind: values.kind,
                expectedReturnDate: values.expectedReturnDate || null,
              },
            ],
          }
        : {}),
      ...(item.actionKey === "GRANT_LICENSES"
        ? { subscriptionId: values.subscriptionId }
        : {}),
      ...(item.actionKey === "GRANT_ACCOUNT_ACCESSES"
        ? { accountId: values.accountId, accessRole: values.accessRole }
        : {}),
    };
  }
  return (
    <li
      className="rounded-2xl border bg-card p-5 sm:p-6"
      data-testid="checklist-task"
    >
      <div className="flex items-start gap-3">
        <span
          className={`mt-0.5 rounded-lg p-2 ${item.discrepancy ? "bg-warning/10 text-warning" : item.done ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}
        >
          {item.discrepancy ? (
            <AlertTriangle className="size-4" />
          ) : item.done ? (
            <Check className="size-4" />
          ) : (
            <Clock3 className="size-4" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold break-words">{item.label}</h3>
          <div className="mt-2 flex flex-wrap gap-2 text-xs">
            <span className="rounded-md bg-muted px-2 py-1">
              {item.isRequired ? "Obligatoire" : "Facultative"}
            </span>
            <span className="rounded-md bg-muted px-2 py-1">
              {item.done
                ? "Validée"
                : item.discrepancy
                  ? "À revérifier"
                  : "À faire"}
            </span>
            {item.overdue && (
              <span className="rounded-md bg-danger/10 px-2 py-1 text-danger">
                En retard
              </span>
            )}
            {(item.sourceLicenseId || item.sourceAccessId) && (
              <span className="rounded-md bg-primary/10 px-2 py-1 text-primary">
                Rappel éditeur
              </span>
            )}
          </div>
        </div>
      </div>
      {item.comment && (
        <p className="text-sm whitespace-pre-wrap text-muted-foreground">
          Commentaire historique : {item.comment}
        </p>
      )}
      {item.description && (
        <p className="mt-4 text-sm whitespace-pre-wrap text-muted-foreground">
          {item.description}
        </p>
      )}
      <div className="my-4 grid gap-2 text-sm sm:grid-cols-2">
        <p>
          Échéance :{" "}
          <strong>
            {item.dueDate
              ? displayCivilDate(dateOnly(item.dueDate))
              : item.dueOffsetDays !== null
                ? "À planifier"
                : "Sans échéance"}
          </strong>
        </p>
        <p>
          Responsable : {item.assignee?.name ?? "Non attribué"}
          {item.assignee && !item.assignee.isActive ? " (inactif)" : ""}
        </p>
      </div>
      {item.actionKey && (
        <p
          className={`rounded-lg p-3 text-sm ${item.discrepancy ? "bg-warning/10" : "bg-muted"}`}
        >
          <strong>État réel : </strong>
          {item.real.label}
          {item.discrepancy && closed
            ? ". Écart avec la clôture historique conservée."
            : ""}
        </p>
      )}
      {item.doneAt && (
        <p className="mt-3 text-xs text-muted-foreground">
          Validée le {formatDate(item.doneAt)} par{" "}
          {item.doneBy?.name ?? "Utilisateur supprimé"}.
        </p>
      )}
      {active && (
        <div className="mt-4 space-y-4">
          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer text-sm">
              Responsable et commentaire
            </summary>
            <div className="mt-4 space-y-3">
              <label className="block text-sm">
                Confier à
                <select
                  value={assignee}
                  className={control}
                  onChange={(e) => setAssignee(e.target.value)}
                >
                  <option value="">Non attribué</option>
                  {data.assignees
                    .filter((u) => canAssign(u.role))
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                </select>
              </label>
              <Button
                variant="outline"
                disabled={pending}
                onClick={() =>
                  run("item", {
                    ...base,
                    operation: "assign",
                    assigneeId: assignee || null,
                  })
                }
              >
                Enregistrer le responsable
              </Button>
              <label className="block text-sm">
                Commentaire
                <textarea
                  maxLength={4000}
                  className={control}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <Button
                variant="outline"
                disabled={pending || !note.trim()}
                onClick={() =>
                  run("item", { ...base, operation: "comment", message: note })
                }
              >
                Ajouter le commentaire
              </Button>
            </div>
          </details>
          {item.canAct && (!item.done || item.discrepancy) && (
            <>
              {item.actionKey && (
                <details className="rounded-lg border p-3">
                  <summary className="cursor-pointer text-sm font-medium">
                    {checklistActionLabels[item.actionKey]}
                  </summary>
                  <div className="mt-4 space-y-4">
                    {item.actionKey === "RETURN_ALL_EQUIPMENT" &&
                      data.state.assignments.map((a, index) => (
                        <fieldset
                          key={a.id}
                          className="space-y-3 rounded-lg bg-muted/50 p-3"
                        >
                          <legend className="text-sm font-medium">
                            {a.equipment.name} ·{" "}
                            {a.equipment.inventoryNumber ?? "Sans numéro"}
                          </legend>
                          <label className="block text-sm">
                            Mouvement
                            <select
                              className={control}
                              {...form.register(`returns.${index}.operation`)}
                            >
                              <option value="return">Restitution</option>
                              <option value="lost">Perte déclarée</option>
                            </select>
                          </label>
                          <label className="block text-sm">
                            État constaté (requis pour une restitution)
                            <select
                              className={control}
                              {...form.register(`returns.${index}.conditionIn`)}
                            >
                              <option value="">
                                Choisir après vérification
                              </option>
                              {equipmentConditions.map((c) => (
                                <option key={c} value={c}>
                                  {conditionLabels[c]}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="block text-sm">
                            Observations (requises en cas de perte)
                            <textarea
                              className={control}
                              maxLength={2000}
                              {...form.register(`returns.${index}.notes`)}
                            />
                          </label>
                        </fieldset>
                      ))}
                    {item.actionKey === "ASSIGN_EQUIPMENT" && (
                      <>
                        <label className="block text-sm">
                          Équipement disponible
                          <select
                            className={control}
                            {...form.register("equipmentId")}
                          >
                            <option value="">Choisir</option>
                            {options.equipment.map((e) => (
                              <option key={e.id} value={e.id}>
                                {e.inventoryNumber} · {e.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block text-sm">
                          État à la remise
                          <select
                            className={control}
                            {...form.register("conditionOut")}
                          >
                            <option value="">Choisir après vérification</option>
                            {equipmentConditions
                              .filter((c) => c !== "DAMAGED")
                              .map((c) => (
                                <option key={c} value={c}>
                                  {conditionLabels[c]}
                                </option>
                              ))}
                          </select>
                        </label>
                        <label className="block text-sm">
                          Nature
                          <select
                            className={control}
                            {...form.register("kind")}
                          >
                            <option value="PERMANENT">
                              Affectation permanente
                            </option>
                            <option value="LOAN">Prêt</option>
                          </select>
                        </label>
                        <label className="block text-sm">
                          Retour prévu (prêt uniquement)
                          <input
                            type="date"
                            className={control}
                            {...form.register("expectedReturnDate")}
                          />
                        </label>
                      </>
                    )}
                    {item.actionKey === "GRANT_LICENSES" && (
                      <label className="block text-sm">
                        Abonnement
                        <select
                          className={control}
                          {...form.register("subscriptionId")}
                        >
                          <option value="">Choisir</option>
                          {options.subscriptions.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.plan.software.name} · {s.plan.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {item.actionKey === "GRANT_ACCOUNT_ACCESSES" && (
                      <>
                        <label className="block text-sm">
                          Compte logiciel
                          <select
                            className={control}
                            {...form.register("accountId")}
                          >
                            <option value="">Choisir</option>
                            {options.accounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.software.name} · {a.identifier}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block text-sm">
                          Rôle dans le logiciel
                          <input
                            className={control}
                            {...form.register("accessRole")}
                            maxLength={120}
                          />
                        </label>
                      </>
                    )}
                    {item.actionKey === "INVITE_EMPLOYEE" && (
                      <p className="text-sm">
                        Invitation préremplie depuis la fiche de{" "}
                        {data.employee.firstName} {data.employee.lastName}, avec
                        le rôle Employé. Une invitation en attente sera révoquée
                        avant le nouvel envoi.
                      </p>
                    )}
                    {item.actionKey.startsWith("REVOKE_ALL") && (
                      <p className="text-sm text-muted-foreground">
                        Retiré dans Harnois. Pensez à libérer{" "}
                        {item.actionKey === "REVOKE_ALL_LICENSES"
                          ? "la licence"
                          : "l’accès"}{" "}
                        chez l’éditeur. Un rappel obligatoire sera ajouté pour
                        chaque retrait.
                      </p>
                    )}
                    <ConfirmDialog
                      title="Exécuter cette action ?"
                      description={`${checklistActionLabels[item.actionKey]} pour ${data.employee.firstName} ${data.employee.lastName}. Les droits et l’état actuel seront recontrôlés.`}
                      trigger={
                        <Button disabled={pending}>Exécuter l’action</Button>
                      }
                      onConfirm={() => run("execute", execution())}
                      pending={pending}
                    />
                  </div>
                </details>
              )}
              <ConfirmDialog
                title={
                  item.actionKey
                    ? "Constater le travail effectué ?"
                    : "Valider cette tâche ?"
                }
                description={
                  item.actionKey
                    ? "L’état réel doit être complet. Cette vérification n’exécute pas de retrait ni d’attribution."
                    : "Confirmez avoir réalisé cette tâche. Les rappels éditeur attestent votre vérification externe."
                }
                trigger={
                  <Button
                    variant={item.actionKey ? "outline" : "default"}
                    disabled={
                      pending || Boolean(item.actionKey && !item.real.satisfied)
                    }
                  >
                    {item.actionKey
                      ? "Vérifier et valider"
                      : "Valider la tâche"}
                  </Button>
                }
                onConfirm={() =>
                  run("item", { ...base, operation: "check", confirmOptional })
                }
              />
            </>
          )}
          {!item.canAct && (
            <p className="text-xs text-muted-foreground">
              Cette action exige{" "}
              {item.actionKey === "DEACTIVATE_USER"
                ? "un administrateur et une vérification récente"
                : "un administrateur ou responsable IT"}
              .
            </p>
          )}
          {item.isDone && item.canAct && (
            <details>
              <summary className="cursor-pointer text-sm">
                Décocher avec un motif
              </summary>
              <label className="mt-3 block text-sm">
                Motif
                <textarea
                  className={control}
                  maxLength={4000}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <Button
                variant="outline"
                className="mt-3"
                disabled={pending || !reason.trim()}
                onClick={() =>
                  run("item", { ...base, operation: "uncheck", reason })
                }
              >
                Décocher la tâche
              </Button>
            </details>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      )}
    </li>
  );
}
export function ChecklistView({
  data,
  options,
  initialMfa,
}: {
  data: Detail;
  options: Options;
  initialMfa: MfaStatus;
}) {
  const { run, error, pending } = useAction(),
    [reason, setReason] = useState(""),
    [reopenItem, setReopenItem] = useState(
      data.items.find((i) => i.isRequired)?.id ?? "",
    ),
    [reference, setReference] = useState(data.currentReferenceDate ?? ""),
    [confirmOptional, setConfirmOptional] = useState(false),
    [deactivate, setDeactivate] = useState(false),
    [mfa, setMfa] = useState(initialMfa);
  const manager = data.role === "ADMIN" || data.role === "IT_MANAGER",
    active = ["PENDING", "IN_PROGRESS"].includes(data.status),
    base = { id: data.id, version: data.version };
  const proposal =
    data.status === "DONE" &&
    manager &&
    ((data.type === "ONBOARDING" && data.employee.status === "ONBOARDING") ||
      (data.type === "OFFBOARDING" &&
        ["ACTIVE", "OFFBOARDING"].includes(data.employee.status) &&
        data.currentReferenceDate !== null &&
        data.currentReferenceDate <= todayInParis()));
  const optional = data.items.filter((i) => !i.isRequired && !i.done).length;
  return (
    <div className="space-y-6">
      <Link href="/checklists" className="text-sm text-primary hover:underline">
        ← Toutes les checklists
      </Link>
      <PageHeading
        eyebrow={checklistTypeLabels[data.type].toUpperCase()}
        title={data.title}
        description={`${data.employee.firstName} ${data.employee.lastName} · ${checklistStatusLabels[data.status]}`}
      >
        <a
          className={buttonVariants({ variant: "outline" })}
          href={`/api/checklists/${data.id}/export`}
        >
          Exporter en PDF
        </a>
      </PageHeading>
      <section className="rounded-2xl border bg-card p-5 sm:p-8">
        <div className="flex flex-wrap justify-between gap-4">
          <div>
            <p className="text-sm text-muted-foreground">
              Progression obligatoire
            </p>
            <p className="mt-2 text-3xl font-semibold">
              {data.items.filter((i) => i.isRequired && i.done).length}{" "}
              <span className="text-base text-muted-foreground">
                / {data.items.filter((i) => i.isRequired).length}
              </span>
            </p>
          </div>
          <div className="text-sm">
            <p>
              Date de référence :{" "}
              {displayCivilDate(dateOnly(data.referenceDate))}
            </p>
            <Link
              className="mt-2 inline-block text-primary hover:underline"
              href={`/employees/${data.employee.id}?tab=checklists`}
            >
              Ouvrir la fiche employé →
            </Link>
          </div>
        </div>
        {data.description && (
          <p className="mt-4 text-sm whitespace-pre-wrap text-muted-foreground">
            {data.description}
          </p>
        )}
        {data.status === "DONE" && (
          <p className="mt-4 text-sm">
            Clôture historique conservée. Un changement d’état actuel est
            signalé sans réouverture automatique.
          </p>
        )}
      </section>
      {proposal && (
        <section
          className="rounded-2xl border border-primary/30 bg-primary/5 p-5"
          data-testid="status-proposal"
        >
          <h2 className="font-semibold">
            Checklist terminée : mettre à jour la fiche ?
          </h2>
          <p className="my-3 text-sm">
            Le changement est explicite et conserve les règles de dates, de
            droits et de réaffectation des collaborateurs.
          </p>
          {data.type === "OFFBOARDING" &&
            data.state.user?.isActive &&
            data.role === "ADMIN" && (
              <label className="mb-3 block text-sm">
                <input
                  type="checkbox"
                  checked={deactivate}
                  onChange={(e) => setDeactivate(e.target.checked)}
                />{" "}
                Désactiver aussi le compte Harnois (vérification récente)
              </label>
            )}
          <ConfirmDialog
            title={
              data.type === "ONBOARDING"
                ? "Passer l’employé en Actif ?"
                : "Passer l’employé en Parti ?"
            }
            description={
              data.type === "OFFBOARDING" && data.employee.status === "ACTIVE"
                ? "Départ immédiat, sans phase de préparation. La date de départ doit être atteinte et les collaborateurs réaffectés."
                : "Confirmez ce changement de statut sur la fiche employé."
            }
            trigger={
              <Button disabled={pending}>
                {data.type === "ONBOARDING"
                  ? "Passer l’employé en Actif"
                  : "Passer l’employé en Parti"}
              </Button>
            }
            onConfirm={() =>
              run("employee-status", {
                ...base,
                employeeUpdatedAt: data.employee.updatedAt.toISOString(),
                confirmed: true,
                immediateDepartureConfirmed: data.employee.status === "ACTIVE",
                deactivateAccount: deactivate,
              })
            }
          />
        </section>
      )}
      {data.role === "ADMIN" && (!mfa.recent || deactivate) && (
        <section className="rounded-2xl border bg-card p-5">
          <RecentVerification
            status={mfa}
            onVerified={async () => setMfa(await mfaRequest("status"))}
          />
        </section>
      )}
      {active && data.dateChanged && (
        <p role="status" className="rounded-xl bg-warning/10 p-4 text-sm">
          La date de la fiche a changé. Les échéances sont conservées jusqu’à
          une replanification explicite.
        </p>
      )}
      {active && optional > 0 && (
        <label className="flex items-start gap-3 rounded-xl border p-4 text-sm">
          <input
            className="mt-1"
            type="checkbox"
            checked={confirmOptional}
            onChange={(e) => setConfirmOptional(e.target.checked)}
          />
          <span>
            Il reste {optional} tâche(s) facultative(s). J’autorise la clôture
            lorsque les tâches obligatoires seront terminées, même si ces tâches
            facultatives restent à faire.
          </span>
        </label>
      )}
      <ol className="space-y-4">
        {data.items.map((item) => (
          <TaskCard
            key={`${item.id}:${item.version}`}
            item={item}
            data={data}
            options={options}
            confirmOptional={confirmOptional}
          />
        ))}
      </ol>
      <section className="rounded-2xl border bg-card p-5 sm:p-8">
        <h2 className="mb-4 text-lg font-semibold">Pilotage de la checklist</h2>
        <div className="space-y-4">
          {data.status === "PENDING" && (
            <Button
              disabled={pending}
              onClick={() => run("checklist", { ...base, operation: "start" })}
            >
              Démarrer
            </Button>
          )}
          {active && manager && (
            <details>
              <summary className="cursor-pointer text-sm">
                Replanifier les tâches non terminées
              </summary>
              <label className="mt-3 block text-sm">
                Nouvelle référence
                <input
                  type="date"
                  className={control}
                  value={reference}
                  disabled={data.type !== "OTHER"}
                  onChange={(e) => setReference(e.target.value)}
                />
              </label>
              <ConfirmDialog
                title="Replanifier les tâches restantes ?"
                description="Seules les tâches relatives non terminées changent. Les tâches terminées et les rappels éditeur conservent leurs dates."
                trigger={
                  <Button variant="outline" className="mt-3" disabled={pending}>
                    Replanifier
                  </Button>
                }
                onConfirm={() =>
                  run("checklist", {
                    ...base,
                    operation: "reschedule",
                    referenceDate: reference || null,
                  })
                }
              />
            </details>
          )}
          {(active || (data.status === "DONE" && manager)) && (
            <details>
              <summary className="cursor-pointer text-sm">
                {active ? "Annuler avec un motif" : "Rouvrir avec un motif"}
              </summary>
              <label className="mt-3 block text-sm">
                Motif
                <textarea
                  className={control}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={4000}
                />
              </label>
              {!active && (
                <label className="mt-3 block text-sm">
                  Tâche obligatoire à reprendre
                  <select
                    className={control}
                    value={reopenItem}
                    onChange={(e) => setReopenItem(e.target.value)}
                  >
                    {data.items
                      .filter((i) => i.isRequired)
                      .map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.label}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <ConfirmDialog
                title={
                  active
                    ? "Annuler cette checklist ?"
                    : "Rouvrir cette checklist ?"
                }
                description={
                  active
                    ? "Les actions déjà réalisées et leur historique sont conservés."
                    : "La tâche choisie sera à refaire. Une autre checklist active ne doit pas déjà occuper ce périmètre."
                }
                trigger={
                  <Button
                    variant="outline"
                    className="mt-3"
                    disabled={pending || !reason.trim()}
                  >
                    {active ? "Annuler la checklist" : "Rouvrir la checklist"}
                  </Button>
                }
                onConfirm={() =>
                  run("checklist", {
                    ...base,
                    operation: active ? "cancel" : "reopen",
                    reason,
                    ...(!active ? { itemId: reopenItem } : {}),
                  })
                }
              />
            </details>
          )}
        </div>
        {error && (
          <p className="mt-4 text-sm text-danger" role="alert">
            {error}
          </p>
        )}
      </section>
      <section className="rounded-2xl border bg-card p-5 sm:p-8">
        <h2 className="mb-5 text-lg font-semibold">Historique</h2>
        <ol className="space-y-4">
          {data.events.map((e) => (
            <li key={e.id} className="border-l-2 border-primary/20 pl-4">
              <p className="text-sm font-medium">
                {eventLabels[e.type] ?? e.type}
                {e.itemId
                  ? ` · ${data.items.find((i) => i.id === e.itemId)?.label ?? "Tâche"}`
                  : ""}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {formatDate(e.createdAt)} · {e.actor?.name ?? "Système"}
              </p>
              {e.message && (
                <p className="mt-2 text-sm whitespace-pre-wrap">{e.message}</p>
              )}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
