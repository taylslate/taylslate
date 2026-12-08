"use client";

import { useState } from "react";
import type { InsertionOrder } from "@/lib/data";
import { formatDateOnly } from "@/lib/format/date-only";
import { tokens } from "@/lib/brand/tokens";
import { MASKED_CONTACT } from "@/lib/relay/io-contact";

interface IOPreviewProps {
  io: Partial<InsertionOrder>;
  onEdit: () => void;
  onConfirm: () => void;
  isConfirming?: boolean;
  publisherContactHidden?: boolean;
  advertiserContactHidden?: boolean;
  /** Fields filled because the source did not state them. Empty for a complete file. */
  defaultedFields?: string[];
  /** Manual entry must not be described as a PDF. */
  source?: "pdf" | "manual";
}

const radiusStyle = { borderRadius: tokens.radius };

const inkText = "text-[var(--ts-ink-on-paper)]";
const mutedText = "text-[var(--ts-ink-muted-on-paper)]";
const panelClass =
  "mb-6 border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] p-5";
const sectionHead =
  "mb-4 text-sm font-semibold uppercase tracking-wider text-[var(--ts-ink-on-paper)]";
const labelClass = "mb-1.5 block text-sm font-medium text-[var(--ts-ink-on-paper)]";
const valueClass =
  "w-full break-words border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-band-shows)] px-3 py-2 text-sm text-[var(--ts-ink-muted-on-paper)]";
const inkBtnClass =
  "inline-flex items-center justify-center gap-2 bg-[var(--ts-accent)] px-5 py-2.5 text-sm font-medium text-[var(--ts-accent-foreground)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";
const ghostBtnClass =
  "inline-flex items-center justify-center border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] px-5 py-2.5 text-sm font-medium text-[var(--ts-ink-on-paper)] hover:bg-[var(--ts-band-shows)]";

function money(amount: number): string {
  return amount.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function defaultedLabel(field: string): string {
  const line = field.match(/^line_items\[(\d+)\]\.(.+)$/);
  const raw = (line ? line[2] : field).replace(/_/g, " ");
  return line ? `Line ${Number(line[1]) + 1} ${raw}` : raw;
}

export default function IOPreview({
  io,
  onEdit,
  onConfirm,
  isConfirming,
  publisherContactHidden,
  advertiserContactHidden,
  defaultedFields = [],
  source = "pdf",
}: IOPreviewProps) {
  const [defaultsConfirmed, setDefaultsConfirmed] = useState(false);
  const lineItems = io.line_items ?? [];
  const totalDownloads = io.total_downloads ?? 0;
  const totalGross = io.total_gross ?? 0;
  const totalNet = io.total_net ?? 0;

  return (
    <div>
      <div className={panelClass} style={radiusStyle}>
        <div className="flex items-center justify-between">
          <div>
            <span className={`text-xs font-medium uppercase tracking-wider ${mutedText}`}>
              IO Number
            </span>
            <div className={`mt-0.5 text-lg font-semibold ${inkText}`}>
              {io.io_number ?? "—"}
            </div>
          </div>
          <span
            className="bg-[var(--ts-band-shows)] px-2.5 py-1 text-xs font-medium text-[var(--ts-ink-on-paper)]"
            style={radiusStyle}
          >
            Import Preview
          </span>
        </div>
      </div>

      <section className={panelClass} style={radiusStyle}>
        <h2 className={sectionHead}>Advertiser</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className={labelClass}>Company</label>
            <div className={valueClass} style={radiusStyle}>{io.advertiser_name || "—"}</div>
          </div>
          <div>
            <label className={labelClass}>Contact</label>
            <div className={valueClass} style={radiusStyle}>{io.advertiser_contact_name || "—"}</div>
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass}>Email</label>
            <div className={valueClass} style={radiusStyle}>{advertiserContactHidden ? MASKED_CONTACT : io.advertiser_contact_email || "\u2014"}</div>
          </div>
        </div>
      </section>

      <section className={panelClass} style={radiusStyle}>
        <h2 className={sectionHead}>Publisher</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className={labelClass}>Company</label>
            <div className={valueClass} style={radiusStyle}>{io.publisher_name || "—"}</div>
          </div>
          <div>
            <label className={labelClass}>Contact</label>
            <div className={valueClass} style={radiusStyle}>{io.publisher_contact_name || "—"}</div>
          </div>
          <div>
            <label className={labelClass}>Email</label>
            <div className={valueClass} style={radiusStyle}>{publisherContactHidden ? MASKED_CONTACT : io.publisher_contact_email || "\u2014"}</div>
          </div>
          {io.publisher_address && (
            <div>
              <label className={labelClass}>Address</label>
              <div className={valueClass} style={radiusStyle}>{io.publisher_address}</div>
            </div>
          )}
        </div>
      </section>

      {io.agency_name && (
        <section className={panelClass} style={radiusStyle}>
          <h2 className={sectionHead}>Agency</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass}>Company</label>
              <div className={valueClass} style={radiusStyle}>{io.agency_name}</div>
            </div>
            <div>
              <label className={labelClass}>Contact</label>
              <div className={valueClass} style={radiusStyle}>{io.agency_contact_name || "—"}</div>
            </div>
            <div>
              <label className={labelClass}>Email</label>
              <div className={valueClass} style={radiusStyle}>{advertiserContactHidden ? MASKED_CONTACT : io.agency_contact_email || "\u2014"}</div>
            </div>
            {(advertiserContactHidden ? true : Boolean(io.send_invoices_to)) && (
              <div>
                <label className={labelClass}>Send Invoices To</label>
                <div className={valueClass} style={radiusStyle}>{advertiserContactHidden ? MASKED_CONTACT : io.send_invoices_to}</div>
              </div>
            )}
          </div>
        </section>
      )}

      <section className={panelClass} style={radiusStyle}>
        <h2 className={sectionHead}>Line Items</h2>
        <div className="space-y-3">
          {lineItems.map((item, index) => (
            <div
              key={item.id}
              className="border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-band-shows)] p-4"
              style={radiusStyle}
            >
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span
                  className="inline-flex h-6 w-6 items-center justify-center bg-[var(--ts-band-brands)] text-xs font-medium text-[var(--ts-ink-on-paper)]"
                  style={radiusStyle}
                >
                  {index + 1}
                </span>
                <span className={`text-sm font-medium ${inkText}`}>
                  {item.show_name || "Untitled Show"}
                </span>
                <span
                  className={`px-2 py-0.5 text-xs ${mutedText}`}
                  style={radiusStyle}
                >
                  {item.placement} &middot; {item.reader_type.replace("_", " ")}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className={labelClass}>Post Date</label>
                  <div className={valueClass} style={radiusStyle}>{formatDateOnly(item.post_date)}</div>
                </div>
                <div>
                  <label className={labelClass}>Guaranteed DLs</label>
                  <div className={valueClass} style={radiusStyle}>
                    {item.guaranteed_downloads.toLocaleString()}
                  </div>
                </div>
                <div>
                  <label className={labelClass}>Gross Rate</label>
                  <div className={valueClass} style={radiusStyle}>
                    ${money(item.gross_rate)}
                  </div>
                </div>
                <div>
                  <label className={labelClass}>Net Due</label>
                  <div
                    className="w-full border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-band-brands)] px-3 py-2 text-sm font-semibold text-[var(--ts-ink-on-paper)]"
                    style={radiusStyle}
                  >
                    ${money(item.net_due)}
                  </div>
                </div>
              </div>
              <div className={`mt-3 flex flex-wrap items-center gap-4 text-xs ${mutedText}`}>
                <span>
                  {item.price_type === "cpm"
                    ? `$${item.gross_cpm} CPM`
                    : "Flat rate"}
                </span>
                <span>{item.is_scripted ? "Scripted" : "Organic"}</span>
                <span>
                  {item.is_personal_experience ? "Personal exp." : "Standard"}
                </span>
                <span>{item.content_type}</span>
                {item.pixel_required && (
                  <span className={inkText}>Pixel</span>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 border-t border-[var(--ts-hairline-on-paper)] pt-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="text-center">
              <div className={`mb-1 text-xs font-medium uppercase tracking-wider ${mutedText}`}>
                Total Downloads
              </div>
              <div className={`text-lg font-semibold ${inkText}`}>
                {totalDownloads.toLocaleString()}
              </div>
            </div>
            <div className="text-center">
              <div className={`mb-1 text-xs font-medium uppercase tracking-wider ${mutedText}`}>
                Total Gross
              </div>
              <div className={`text-lg font-semibold ${inkText}`}>
                ${money(totalGross)}
              </div>
            </div>
            <div className="text-center">
              <div className={`mb-1 text-xs font-medium uppercase tracking-wider ${mutedText}`}>
                Total Net
              </div>
              <div className={`text-lg font-semibold ${inkText}`}>
                ${money(totalNet)}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className={panelClass} style={radiusStyle}>
        <h2 className={sectionHead}>Terms &amp; Conditions</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className={labelClass}>Payment Terms</label>
            <div className={valueClass} style={radiusStyle}>{io.payment_terms || "Net 30 EOM"}</div>
          </div>
          <div>
            <label className={labelClass}>Exclusivity (days)</label>
            <div className={valueClass} style={radiusStyle}>{io.exclusivity_days ?? 90}</div>
          </div>
          <div>
            <label className={labelClass}>ROFR (days)</label>
            <div className={valueClass} style={radiusStyle}>{io.rofr_days ?? 30}</div>
          </div>
          <div>
            <label className={labelClass}>Cancellation Notice (days)</label>
            <div className={valueClass} style={radiusStyle}>{io.cancellation_notice_days ?? 14}</div>
          </div>
          <div>
            <label className={labelClass}>Download Tracking (days)</label>
            <div className={valueClass} style={radiusStyle}>{io.download_tracking_days ?? 45}</div>
          </div>
          <div>
            <label className={labelClass}>Make-Good Threshold</label>
            <div className={valueClass} style={radiusStyle}>
              {((io.make_good_threshold ?? 0.1) * 100).toFixed(0)}%
            </div>
          </div>
        </div>
        {io.competitor_exclusion && io.competitor_exclusion.length > 0 && (
          <div className="mt-4">
            <label className={labelClass}>Competitor Exclusion</label>
            <div className="flex flex-wrap items-center gap-2">
              {io.competitor_exclusion.map((comp) => (
                <span
                  key={comp}
                  className="bg-[var(--ts-band-shows)] px-2.5 py-1 text-xs font-medium text-[var(--ts-ink-on-paper)]"
                  style={radiusStyle}
                >
                  {comp}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {defaultedFields.length > 0 && (
        <section className={panelClass} style={radiusStyle}>
          <h3 className={sectionHead}>Filled in with a default</h3>
          <p className={`mb-3 text-sm ${mutedText}`}>
            {source === "manual"
              ? "These values were not in what you entered. Confirm them before import."
              : "These values were not in the PDF. Confirm them before import."}
          </p>
          <ul className={`mb-4 list-disc pl-5 text-sm ${inkText}`}>
            {defaultedFields.map((field) => (
              <li key={field}>{defaultedLabel(field)}</li>
            ))}
          </ul>
          <label className={`flex items-start gap-2 text-sm ${inkText}`}>
            <input
              type="checkbox"
              className="mt-1"
              checked={defaultsConfirmed}
              onChange={(event) => setDefaultsConfirmed(event.target.checked)}
            />
            I confirm these defaults.
          </label>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button onClick={onEdit} className={ghostBtnClass} style={radiusStyle}>
          Edit
        </button>
        <button
          onClick={onConfirm}
          disabled={isConfirming || (defaultedFields.length > 0 && !defaultsConfirmed)}
          className={inkBtnClass}
          style={radiusStyle}
        >
          {isConfirming ? "Importing..." : "Confirm Import"}
        </button>
      </div>
    </div>
  );
}
