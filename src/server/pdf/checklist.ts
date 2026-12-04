import "server-only";
import { document } from "./document";
import { pdfTypography } from "@/lib/pdf-typography";
import { displayCivilDate, dateOnly } from "@/lib/date-only";
import {
  checklistStatusLabels,
  checklistTypeLabels,
} from "@/lib/checklist-validation";
import { formatDate } from "@/lib/format";
import type { checklistDetail } from "@/server/services/checklists";
export async function renderChecklist(
  data: Awaited<ReturnType<typeof checklistDetail>>,
  now = new Date(),
) {
  const { doc, done } = document({ size: "A4", margin: 48, bufferPages: true });
  doc
    .fillColor("#0f766e")
    .font("bold")
    .fontSize(11)
    .text("HARNOIS · CHECKLIST");
  doc
    .moveDown()
    .fillColor("#142b38")
    .fontSize(23)
    .text(pdfTypography(data.title));
  doc
    .moveDown(0.5)
    .font("regular")
    .fontSize(11)
    .text(
      pdfTypography(`${data.employee.firstName} ${data.employee.lastName}`),
    );
  doc.text(
    `${checklistTypeLabels[data.type]} · ${checklistStatusLabels[data.status]}`,
  );
  doc.text(
    `Référence : ${displayCivilDate(dateOnly(data.referenceDate))} · Généré le ${formatDate(now)}`,
  );
  if (data.completedAt)
    doc.text(`Clôture historique : ${formatDate(data.completedAt)}`);
  doc
    .moveDown()
    .fontSize(9)
    .fillColor("#475569")
    .text(
      "L’état réel est celui de la génération. Une tâche éditeur validée atteste une intervention humaine ; Harnois n’agit pas sur les plateformes externes.",
    );
  if (data.description) doc.moveDown().text(pdfTypography(data.description));
  for (const [index, item] of data.items.entries()) {
    if (doc.y > 650) doc.addPage();
    doc
      .moveDown(1.2)
      .fillColor("#142b38")
      .font("bold")
      .fontSize(12)
      .text(pdfTypography(`${index + 1}. ${item.label}`));
    doc
      .font("regular")
      .fontSize(9)
      .fillColor("#475569")
      .text(
        `${item.isRequired ? "Obligatoire" : "Facultative"} · ${item.done ? "Validée" : item.discrepancy ? "À revérifier" : "À faire"}${item.overdue ? " · En retard" : ""}`,
      );
    doc.text(
      `Échéance : ${displayCivilDate(dateOnly(item.dueDate))} · Responsable : ${pdfTypography(item.assignee?.name ?? "Non attribué")}`,
    );
    if (item.description)
      doc.moveDown(0.3).text(pdfTypography(item.description));
    if (item.comment)
      doc
        .moveDown(0.3)
        .text(pdfTypography("Commentaire historique : " + item.comment));
    if (item.actionKey)
      doc
        .moveDown(0.3)
        .text(
          pdfTypography(
            "État réel : " +
              item.real.label +
              (item.discrepancy
                ? ". Écart avec la validation enregistrée."
                : ""),
          ),
        );
    if (item.doneAt)
      doc.text(
        `Validation : ${formatDate(item.doneAt)} · ${pdfTypography(item.doneBy?.name ?? "Utilisateur supprimé")}`,
      );
    for (const e of [...data.events]
      .reverse()
      .filter((e) => e.itemId === item.id && e.message))
      doc
        .moveDown(0.3)
        .text(
          pdfTypography(
            `${formatDate(e.createdAt)} · ${e.actor?.name ?? "Système"} : ${e.message}`,
          ),
        );
  }
  doc
    .moveDown(1.5)
    .font("bold")
    .fontSize(12)
    .text("Historique de la checklist");
  for (const e of [...data.events].reverse().filter((e) => !e.itemId)) {
    const labels: Record<string, string> = {
      LAUNCHED: "Lancement",
      STARTED: "Démarrage",
      COMPLETED: "Achèvement",
      CANCELLED: "Annulation",
      REOPENED: "Réouverture",
      RESCHEDULED: "Replanification",
    };
    doc
      .moveDown(0.5)
      .font("regular")
      .fontSize(9)
      .text(
        pdfTypography(
          `${formatDate(e.createdAt)} · ${labels[e.type] ?? e.type} · ${e.actor?.name ?? "Système"}${e.message ? " : " + e.message : ""}`,
        ),
      );
  }
  const pages = doc.bufferedPageRange();
  for (let i = pages.start; i < pages.start + pages.count; i++) {
    doc.switchToPage(i);
    doc
      .font("regular")
      .fontSize(8)
      .fillColor("#64748b")
      .text(`Harnois · ${i + 1} / ${pages.count}`, 48, doc.page.height - 36, {
        lineBreak: false,
      });
  }
  doc.end();
  return done;
}
