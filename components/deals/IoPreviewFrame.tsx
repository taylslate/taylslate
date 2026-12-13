// Branded frame for the IO PDF on the deal page. Brand and show both render
// this. The hash hides Chromium's viewer toolbar and thumbnail rail.
// Firefox and Safari ignore it; Open PDF leaves their viewer.

import { tokens } from "@/lib/brand/tokens";

const PDF_VIEWER_FRAGMENT = "#toolbar=0&navpanes=0&view=FitH";

function previewUrl(dealId: string): string {
  return `/api/deals/${dealId}/preview`;
}

export default function IoPreviewFrame({ dealId }: { dealId: string }) {
  const href = previewUrl(dealId);
  return (
    <div
      className="overflow-hidden border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)]"
      style={{ borderRadius: tokens.radius }}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-[var(--ts-hairline-on-paper)] px-4 py-3">
        <h2 className="text-sm font-semibold tracking-tight text-[var(--ts-ink-on-paper)]">
          Insertion Order preview
        </h2>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium text-[var(--ts-accent-text)] hover:underline"
        >
          Open PDF
        </a>
      </div>
      <iframe
        src={`${href}${PDF_VIEWER_FRAGMENT}`}
        title="IO preview"
        className="h-[700px] w-full bg-[var(--ts-paper)]"
      />
    </div>
  );
}
