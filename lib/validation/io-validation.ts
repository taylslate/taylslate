import type { InsertionOrder, IOLineItem, Placement, PriceType } from "@/lib/data";

// --- IO Number Generation ---

export function generateIONumber(): string {
  const year = new Date().getFullYear();
  // Increment from existing seed data (IO-2026-0001, IO-2026-0002 exist)
  const next = Math.floor(Math.random() * 9000) + 1000;
  return `IO-${year}-${String(next).padStart(4, "0")}`;
}

// --- Line Item Normalization ---

const VALID_PLACEMENTS: Placement[] = ["pre-roll", "mid-roll", "post-roll"];
const VALID_PRICE_TYPES: PriceType[] = ["cpm", "flat_rate"];
const VALID_READER_TYPES = ["host_read", "producer_read", "guest_read"] as const;
const VALID_CONTENT_TYPES = ["evergreen", "dated"] as const;
const VALID_FORMATS = ["podcast", "youtube"] as const;

export interface IoFieldProvenance {
  found: string[];
  defaulted: string[];
}

export interface ImportedIO {
  io: Partial<InsertionOrder>;
  provenance: IoFieldProvenance;
}

function stated(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === "string" && value.trim() === "") return false;
  return true;
}

function note(report: IoFieldProvenance, field: string, wasFound: boolean) {
  (wasFound ? report.found : report.defaulted).push(field);
}

function fillLineItem(
  raw: Record<string, unknown>,
  index: number,
  report: IoFieldProvenance
): IOLineItem {
  const prefix = `line_items[${index}]`;
  const downloadsFound = typeof raw.guaranteed_downloads === "number" && Number.isFinite(raw.guaranteed_downloads);
  const guaranteedDownloads = downloadsFound ? Math.max(0, Number(raw.guaranteed_downloads)) : 0;
  note(report, `${prefix}.guaranteed_downloads`, downloadsFound);

  const rateFound = typeof raw.gross_rate === "number" && Number.isFinite(raw.gross_rate);
  const grossRate = rateFound ? Math.max(0, Number(raw.gross_rate)) : 0;
  note(report, `${prefix}.gross_rate`, rateFound);

  const netFound = typeof raw.net_due === "number" && Number.isFinite(raw.net_due);
  const netDue = netFound ? Math.max(0, Number(raw.net_due)) : grossRate;
  note(report, `${prefix}.net_due`, netFound);

  const cpmFound = typeof raw.gross_cpm === "number" && Number.isFinite(raw.gross_cpm) && Number(raw.gross_cpm) > 0;
  let grossCpm = cpmFound ? Number(raw.gross_cpm) : 0;
  if (!cpmFound && guaranteedDownloads > 0 && grossRate > 0) {
    grossCpm = Math.round((grossRate / guaranteedDownloads) * 1000 * 100) / 100;
  }
  note(report, `${prefix}.gross_cpm`, cpmFound);

  const placementFound = VALID_PLACEMENTS.includes(raw.placement as Placement);
  const placement = placementFound ? (raw.placement as Placement) : "mid-roll";
  note(report, `${prefix}.placement`, placementFound);

  const priceFound = VALID_PRICE_TYPES.includes(raw.price_type as PriceType);
  const priceType = priceFound ? (raw.price_type as PriceType) : "cpm";
  note(report, `${prefix}.price_type`, priceFound);

  const readerFound = (VALID_READER_TYPES as readonly string[]).includes(raw.reader_type as string);
  const readerType = readerFound
    ? (raw.reader_type as IOLineItem["reader_type"])
    : "host_read";
  note(report, `${prefix}.reader_type`, readerFound);

  const contentFound = (VALID_CONTENT_TYPES as readonly string[]).includes(raw.content_type as string);
  const contentType = contentFound
    ? (raw.content_type as IOLineItem["content_type"])
    : "evergreen";
  note(report, `${prefix}.content_type`, contentFound);

  const formatFound = (VALID_FORMATS as readonly string[]).includes(raw.format as string);
  const format = formatFound ? (raw.format as IOLineItem["format"]) : "podcast";
  note(report, `${prefix}.format`, formatFound);

  const scriptedFound = typeof raw.is_scripted === "boolean";
  note(report, `${prefix}.is_scripted`, scriptedFound);
  const experienceFound = typeof raw.is_personal_experience === "boolean";
  note(report, `${prefix}.is_personal_experience`, experienceFound);
  const pixelFound = typeof raw.pixel_required === "boolean";
  note(report, `${prefix}.pixel_required`, pixelFound);

  const showFound = typeof raw.show_name === "string" && raw.show_name.trim().length > 0;
  if (showFound) note(report, `${prefix}.show_name`, true);
  const dateFound = typeof raw.post_date === "string" && raw.post_date.trim().length > 0;
  if (dateFound) note(report, `${prefix}.post_date`, true);

  return {
    id: `line-import-${index + 1}`,
    format,
    post_date: dateFound ? (raw.post_date as string) : "",
    guaranteed_downloads: guaranteedDownloads,
    show_name: showFound ? (raw.show_name as string) : "",
    placement,
    is_scripted: scriptedFound ? raw.is_scripted === true : false,
    is_personal_experience: experienceFound ? raw.is_personal_experience === true : true,
    reader_type: readerType,
    content_type: contentType,
    pixel_required: pixelFound ? raw.pixel_required === true : false,
    gross_rate: grossRate,
    gross_cpm: grossCpm,
    price_type: priceType,
    net_due: netDue,
    verified: false,
    make_good_triggered: false,
  };
}

export function normalizeLineItem(raw: Record<string, unknown>, index: number): IOLineItem {
  return fillLineItem(raw, index, { found: [], defaulted: [] });
}

// --- Totals Calculation ---

export function calculateIOTotals(lineItems: IOLineItem[]): {
  total_downloads: number;
  total_gross: number;
  total_net: number;
} {
  return {
    total_downloads: lineItems.reduce((sum, li) => sum + li.guaranteed_downloads, 0),
    total_gross: lineItems.reduce((sum, li) => sum + li.gross_rate, 0),
    total_net: lineItems.reduce((sum, li) => sum + li.net_due, 0),
  };
}

// --- Validation ---

interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateIOData(data: Record<string, unknown>): ValidationResult {
  const errors: string[] = [];

  // Required string fields
  if (!data.advertiser_name || typeof data.advertiser_name !== "string") {
    errors.push("Advertiser name is required");
  }
  if (!data.publisher_name || typeof data.publisher_name !== "string") {
    errors.push("Publisher name is required");
  }
  if (!data.publisher_contact_name || typeof data.publisher_contact_name !== "string") {
    errors.push("Publisher contact name is required");
  }
  if (!data.publisher_contact_email || typeof data.publisher_contact_email !== "string") {
    errors.push("Publisher contact email is required");
  }

  // Line items
  if (!Array.isArray(data.line_items) || data.line_items.length === 0) {
    errors.push("At least one line item is required");
  } else {
    for (let i = 0; i < data.line_items.length; i++) {
      const li = data.line_items[i] as Record<string, unknown>;
      if (!li.show_name) {
        errors.push(`Line item ${i + 1}: show name is required`);
      }
      if (!li.post_date) {
        errors.push(`Line item ${i + 1}: post date is required`);
      }
      if (!Number(li.gross_rate) && !Number(li.net_due)) {
        errors.push(`Line item ${i + 1}: rate or net due is required`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

// --- Build Partial InsertionOrder from raw extracted/manual data ---

function textField(
  report: IoFieldProvenance,
  field: string,
  value: unknown
): string {
  if (typeof value === "string" && value.trim()) {
    note(report, field, true);
    return value;
  }
  return "";
}

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function numberField(
  report: IoFieldProvenance,
  field: string,
  value: unknown,
  fallback: number
): number {
  const found = typeof value === "number" && Number.isFinite(value) && value !== 0
    ? value
    : typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) !== 0
      ? Number(value)
      : null;
  if (found == null) {
    note(report, field, false);
    return fallback;
  }
  note(report, field, true);
  return found;
}

export function assessImportedIO(data: Record<string, unknown>): ImportedIO {
  const provenance: IoFieldProvenance = { found: [], defaulted: [] };
  const rawLineItems = Array.isArray(data.line_items) ? data.line_items : [];
  const lineItems = rawLineItems.map((li: Record<string, unknown>, i: number) =>
    fillLineItem(li ?? {}, i, provenance)
  );
  const totals = calculateIOTotals(lineItems);
  const competitorExclusion = Array.isArray(data.competitor_exclusion)
    ? (data.competitor_exclusion as string[])
    : [];
  if (competitorExclusion.length > 0) note(provenance, "competitor_exclusion", true);

  const io: Partial<InsertionOrder> = {
    io_number: generateIONumber(),
    advertiser_name: textField(provenance, "advertiser_name", data.advertiser_name),
    advertiser_contact_name: optionalText(data.advertiser_contact_name),
    advertiser_contact_email: optionalText(data.advertiser_contact_email),
    publisher_name: textField(provenance, "publisher_name", data.publisher_name),
    publisher_contact_name: textField(provenance, "publisher_contact_name", data.publisher_contact_name),
    publisher_contact_email: textField(provenance, "publisher_contact_email", data.publisher_contact_email),
    publisher_address: optionalText(data.publisher_address),
    agency_name: optionalText(data.agency_name),
    agency_contact_name: optionalText(data.agency_contact_name),
    agency_contact_email: optionalText(data.agency_contact_email),
    agency_billing_contact: optionalText(data.agency_billing_contact),
    agency_address: optionalText(data.agency_address),
    send_invoices_to: optionalText(data.send_invoices_to),
    line_items: lineItems,
    ...totals,
    payment_terms: stated(data.payment_terms)
      ? (note(provenance, "payment_terms", true), String(data.payment_terms))
      : (note(provenance, "payment_terms", false), "Net 30 EOM"),
    competitor_exclusion: competitorExclusion,
    exclusivity_days: numberField(provenance, "exclusivity_days", data.exclusivity_days, 90),
    rofr_days: numberField(provenance, "rofr_days", data.rofr_days, 30),
    cancellation_notice_days: numberField(
      provenance,
      "cancellation_notice_days",
      data.cancellation_notice_days,
      14
    ),
    download_tracking_days: numberField(
      provenance,
      "download_tracking_days",
      data.download_tracking_days,
      45
    ),
    make_good_threshold: numberField(provenance, "make_good_threshold", data.make_good_threshold, 0.1),
    status: "draft",
  };
  return { io, provenance };
}

export function buildPartialIO(data: Record<string, unknown>): Partial<InsertionOrder> {
  return assessImportedIO(data).io;
}
