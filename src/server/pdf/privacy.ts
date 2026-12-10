import "server-only";
import { document } from "./document";
import { pdfTypography } from "@/lib/pdf-typography";
import type { PrivacyExport } from "@/lib/privacy-validation";

export async function renderPrivacyExport(data: PrivacyExport) {
  const { doc, done } = document({ size: "A4", margin: 48, bufferPages: true });
  doc
    .fillColor("#0f766e")
    .font("bold")
    .fontSize(11)
    .text("HARNOIS · DONNÉES PERSONNELLES");
  doc.moveDown().fillColor("#142b38").fontSize(24).text("Copie de vos données");
  doc
    .moveDown()
    .font("regular")
    .fontSize(10)
    .text(
      `Généré le ${new Date(data.generatedAt).toLocaleString("fr-FR", { timeZone: "Europe/Paris" })} (Paris)`,
    );
  doc.moveDown().fontSize(9).text(data.notice);
  doc.moveDown().font("bold").text("Contenu de la copie").font("regular");
  for (const section of data.sections)
    doc.text(`${section.title} : ${section.records.length}`);
  for (const section of data.sections) {
    if (!section.records.length) continue;
    if (doc.y > 580) doc.addPage();
    else doc.moveDown(2);
    doc
      .fillColor("#0f766e")
      .font("bold")
      .fontSize(17)
      .text(pdfTypography(section.title));
    doc
      .moveDown()
      .fillColor("#475569")
      .font("regular")
      .fontSize(9)
      .text(`${section.records.length} élément(s)`);
    for (const [index, row] of section.records.entries()) {
      if (doc.y > 670) doc.addPage();
      doc
        .moveDown()
        .fillColor("#142b38")
        .font("bold")
        .fontSize(10)
        .text(`Élément ${index + 1} · ${row.id}`);
      doc.font("regular").fontSize(9);
      for (const [key, value] of Object.entries(row.fields))
        doc.text(
          pdfTypography(
            `${key} : ${value === null ? "—" : typeof value === "boolean" ? (value ? "Oui" : "Non") : String(value)}`,
          ),
        );
    }
  }
  if (data.exclusions.length) {
    doc.addPage().font("bold").fontSize(17).text("Exclusions et minimisations");
    doc.moveDown().font("regular").fontSize(9);
    for (const item of data.exclusions)
      doc.text(pdfTypography(`${item.key} : ${item.reason}`)).moveDown(0.4);
  }
  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) {
    doc.switchToPage(i);
    doc
      .font("regular")
      .fontSize(8)
      .fillColor("#64748b")
      .text(`Document confidentiel · ${i + 1} / ${pages.count}`, 48, 790, {
        lineBreak: false,
      });
  }
  doc.end();
  return done;
}
