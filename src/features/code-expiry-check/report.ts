import type { Suspect } from "./evaluate";

export function renderReport(suspects: Suspect[], meta: { now: Date; checked: number; storePagesChecked: number }) {
  const lines = [
    "# Suspected expired discount codes",
    "",
    `Generated: ${meta.now.toISOString()}`,
    `Published code offers checked: ${meta.checked}`,
    `Store pages fetched: ${meta.storePagesChecked}`,
    `Suspects: ${suspects.length}`,
    "",
    "Advice only. Nothing was changed. Review each code before archiving it in /admin.",
    "",
  ];

  if (suspects.length === 0) {
    lines.push("No suspected expired codes.");
    return lines.join("\n");
  }

  lines.push("| Confidence | Store | Code | Offer ID | Reasons |", "|---|---|---|---|---|");
  for (const { offer, reasons, confidence } of suspects) {
    const why = reasons.map((r) => `${r.signal}: ${r.evidence}`).join("; ").replace(/\|/g, "/");
    lines.push(`| ${confidence} | ${offer.storeName} | \`${offer.code}\` | ${offer.id} | ${why} |`);
  }

  return lines.join("\n");
}
