// Monthly statement email. Summary only. Not an invoice. No attachment.

import {
  EMAIL_SITE_URL,
  emailDataTable,
  emailParagraph,
  escapeHtml,
  renderEmailLayout,
} from "@/lib/email/layout";
import type { MonthlyStatement } from "@/lib/statements/monthly";
import { STATEMENT_FOOTER } from "@/lib/statements/monthly";

function usd(cents: number): string {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
}

export function statementPageUrl(month: string): string {
  return `${EMAIL_SITE_URL}/statements?month=${month}`;
}

export function renderMonthlyStatementEmail(statement: MonthlyStatement): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = `Your Taylslate statement for ${statement.monthLabel}`;
  const url = statementPageUrl(statement.month);
  const safeUrl = escapeHtml(url);
  const intro = `${statement.readCount} verified read${statement.readCount === 1 ? "" : "s"} were charged, totaling ${usd(statement.totalChargedCents)} including the platform fee.`;
  const rows = statement.deals.map((deal) => [
    escapeHtml(deal.dealLabel),
    escapeHtml(deal.ioNumber),
    escapeHtml(deal.adTypeLabel),
    String(deal.reads),
    escapeHtml(usd(deal.totalChargedCents)),
  ]);
  const table =
    rows.length > 0
      ? emailDataTable(["Deal", "IO", "Ad type", "Reads", "Total"], rows)
      : "";
  const bodyHtml = [
    emailParagraph(escapeHtml(intro)),
    table,
    emailParagraph(`<a href="${safeUrl}">${safeUrl}</a>`),
    emailParagraph(escapeHtml(STATEMENT_FOOTER)),
  ].join("");
  const textLines = [
    intro,
    ...statement.deals.map(
      (deal) =>
        `${deal.dealLabel} | ${deal.ioNumber} | ${deal.adTypeLabel} | ${deal.reads} reads | ${usd(deal.totalChargedCents)}`
    ),
    url,
    STATEMENT_FOOTER,
  ];
  const layout = renderEmailLayout({
    preheader: subject,
    bodyHtml,
    text: textLines.join("\n"),
  });
  return { subject, html: layout.html, text: layout.text };
}
