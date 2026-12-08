// Wave 12 IO PDF generator — driven by a Wave12 Deal plus, when an insertion
// order has been saved, that order's negotiated terms and line items.
// VeritoneOne-style layout. Pay-as-delivers is the default. An off-platform
// order prints the free-text payment term and leaves Taylslate out of the
// commercial language. An agency of record is a parties line, not a third
// signature: Advertiser and Publisher anchors stay where DocuSign expects them.
//
// Deterministic: same inputs → same PDF. No timestamps embedded other than the
// dates already in the deal.

import { jsPDF } from "jspdf";
import type {
  Wave12Deal,
  BrandProfile,
  ShowProfile,
  Outreach,
  ShowEpisodeCadence,
  ShowAdReadType,
  IOLineItem,
} from "@/lib/data/types";
import { formatDateOnly } from "@/lib/format/date-only";
import { CADENCE_DAYS, DEFAULT_CADENCE_DAYS } from "@/lib/io/cadence-days";
import { dealIoNumber } from "@/lib/io/io-number";
import { normalizePromoCode } from "@/lib/io/promo-code";
import { cadenceSpacedPostDates, packageLineMoney, packageLinesMatchSplit, splitPackageCents } from "@/lib/deals/package-lines";
import { SIGNATURE_ANCHORS } from "@/lib/docusign/anchors";
import { brandNameFromProfile } from "@/lib/brand/display-name";
import {
  agencyContactLine,
  dealTermRows,
  flatPerSpotLabel,
  isFlatRate,
  packagePaymentClause,
  payerLabel,
  visibleDownloadTotal,
  type IoPdfSaved,
} from "@/lib/pdf/io-terms";
import { MASKED_CONTACT } from "@/lib/relay/io-contact";
import { ioLineSurfaceCaption } from "@/lib/shows/surfaces";
import { positiveCount, resolveAudienceSize } from "@/lib/podscan/live";

// ---- Visual constants (mirror lib/pdf/io-pdf.ts) ----

const MARGIN = 40;
const PAGE_WIDTH = 612;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const NAVY = [15, 27, 45] as const;
const BLUE = [46, 125, 232] as const;
const GRAY = [90, 99, 112] as const;
const LIGHT_GRAY = [226, 229, 234] as const;
const TEXT = [26, 31, 39] as const;
const WHITE = [255, 255, 255] as const;

// ---- Helpers ----

function money(n: number): string {
  return n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// Real timestamps (created_at / signed_at) rendered as a date. Date-only values
// (flight dates, line-item post dates) do NOT use this — they go through
// formatDateOnly (UTC) so the signed IO, the deal view, the pitch page, and the
// outreach email all show the same calendar day. Forcing UTC on a real timestamp
// would misreport the calendar day, so those keep this local formatter.
function fmtDate(iso: string): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function placementLabel(p: string): string {
  return p === "pre-roll"
    ? "Pre-roll"
    : p === "mid-roll"
      ? "Mid-roll"
      : p === "post-roll"
        ? "Post-roll"
        : p;
}

function brandDisplayName(bp: BrandProfile): string {
  // Prefers the durable brand_name; bounded identity-clause / website fallback
  // for legacy rows (shared helper). Purely a visual label here — never the
  // DocuSign anchor text (those are the fixed SIGNATURE_ANCHORS constants).
  return brandNameFromProfile(bp) ?? "Advertiser";
}

/**
 * Derive evenly spaced post dates across the agreed flight window using the
 * show's stated cadence. Falls back to evenly distributing if the math
 * doesn't fit. Returns ISO date strings.
 */
export function derivePostDates(
  startIso: string,
  endIso: string,
  episodeCount: number,
  cadence: ShowEpisodeCadence | null | undefined
): string[] {
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || episodeCount <= 0) {
    return [];
  }
  const flightDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86_400_000));
  const cadenceDays = cadence ? CADENCE_DAYS[cadence] : DEFAULT_CADENCE_DAYS;

  // If cadence × episodes fits in the flight, use cadence spacing. Otherwise
  // distribute evenly so the last episode lands on or before flight_end.
  const wantedSpan = cadenceDays * (episodeCount - 1);
  const spacing =
    wantedSpan <= flightDays
      ? cadenceDays
      : Math.max(1, Math.floor(flightDays / Math.max(1, episodeCount - 1)));

  const dates: string[] = [];
  for (let i = 0; i < episodeCount; i++) {
    const d = new Date(start);
    // UTC arithmetic: the start is a date-only value parsed as UTC midnight, and
    // toISOString reads UTC — local getDate/setDate could drift a day across a
    // timezone/DST boundary before formatDateOnly ever renders it.
    d.setUTCDate(d.getUTCDate() + i * spacing);
    dates.push(d.toISOString().split("T")[0]);
  }
  return dates;
}

function maskedEmailPart(email: string | null | undefined): string | null | undefined {
  if (typeof email === "string" && email.trim()) return MASKED_CONTACT;
  return email;
}

function readerTypeLabel(types: ShowAdReadType[] | undefined): string {
  if (!types || types.length === 0) return "Host-read";
  if (types.includes("scripted")) return "Scripted";
  if (types.includes("personal_experience")) return "Host-read (personal)";
  if (types.includes("talking_points")) return "Host-read (talking points)";
  return "Host-read";
}

export interface PackageIoInput {
  adType: "package";
  totalCents: number;
  reads: number;
}

export interface IoPdfInput {
  deal: Wave12Deal;
  brandProfile: BrandProfile;
  showProfile: ShowProfile;
  /** Host-read documents pass the outreach row. A legacy package may omit it. */
  outreach?: Outreach;
  /** Package documents bill N flat reads. Host-read documents omit this. */
  packageDeal?: PackageIoInput;
  /** Email for the brand owner (from auth.users / profiles). */
  brandSigningEmail: string;
  /** Email for the show owner (from auth.users / profiles). */
  showSigningEmail: string;
  /** Optional Taylslate IO number for display. */
  ioNumber?: string;
  /**
   * Saved insertion-order terms and lines. Omitted fields keep today's
   * deal-derived document. Signature anchors are not read from here.
   */
  saved?: IoPdfSaved;
  /** Publisher contact lines. Omitted or false prints the masked label. */
  showContactVisible?: boolean;
  /** Advertiser and agency contact lines. Omitted or false prints the masked label. */
  brandContactVisible?: boolean;
}

/**
 * A persistable io_line_items row minus the DB-generated id. post_date is
 * nullable here because derivePostDates returns [] on unparseable flight
 * dates (the PDF renders "TBD"); persistence rejects null dates — the DB
 * column is NOT NULL and a dateless row can't drive delivery verification.
 */
export type IoLineItemDraft = Omit<IOLineItem, "id" | "post_date"> & {
  post_date: string | null;
};

export interface RenderedIo {
  pdfBuffer: Buffer;
  ioNumber: string;
  totalGross: number;
  totalNet: number;
  totalDownloads: number;
  postDates: string[];
  /** The exact line items the PDF table was rendered from — persist these. */
  lineItems: IoLineItemDraft[];
}

// ---- Main generator ----

/**
 * Downloads used to price an IO. A positive show-profile audience is the
 * show's own number. Otherwise a live Podscan value, then a YouTube
 * measurement, else unknown (0 so the existing $0 draft path still rejects).
 */
export async function audienceForIoPdf(showProfile: ShowProfile): Promise<number> {
  const reported = positiveCount(showProfile.audience_size);
  const platform = showProfile.platform === "youtube" ? "youtube" : "podcast";
  const resolved = await resolveAudienceSize({
    audience_size: showProfile.audience_size,
    platform,
    podscan_id: reported != null ? null : (showProfile.podscan_id ?? null),
    is_claimed: reported != null,
    data_sources: reported != null ? ["onboarding"] : showProfile.podscan_id ? ["discovery"] : [],
  });
  return resolved ?? 0;
}

export async function generateIoPdfFromDeal(input: IoPdfInput): Promise<RenderedIo> {
  const { deal, brandProfile, showProfile, outreach } = input;
  const saved = input.saved;
  const offPlatform = saved?.payment_off_platform === true;
  const ioNumber = input.ioNumber ?? dealIoNumber(deal.id);
  const advertiserName = brandDisplayName(brandProfile);
  const publisherName = showProfile.show_name ?? outreach?.show_name ?? "Publisher";
  const packageDeal = input.packageDeal?.adType === "package" ? input.packageDeal : null;
  const audience = packageDeal ? 0 : await audienceForIoPdf(showProfile);
  const cpm = deal.agreed_cpm;
  // Rounded to cents at the per-episode level: gross_rate persists into a
  // DECIMAL(10,2) column and is the IO rate chargeForEpisode bills the fee
  // on top of. The PDF table, the DB row, and that gross must quote the
  // same figure. The brand's card is charged this rate plus the fee.
  const grossPerEp = packageDeal ? 0 : Math.round((audience / 1000) * cpm * 100) / 100;

  const derivedDates = packageDeal
    ? cadenceSpacedPostDates(
        deal.agreed_flight_start,
        packageDeal.reads,
        showProfile.episode_cadence
      )
    : derivePostDates(
        deal.agreed_flight_start,
        deal.agreed_flight_end,
        deal.agreed_episode_count,
        showProfile.episode_cadence
      );

  // The single source of truth: the PDF table renders from this array and the
  // caller persists exactly this array to io_line_items. Reader flags mirror
  // what the details line prints (readerTypeLabel) so the DB row never
  // contradicts the signed document. A saved order replaces the deal-derived
  // rows so a flat rate, a placement, or a format edited on the IO is the
  // document that gets signed.
  const adReadTypes = showProfile.ad_read_types ?? [];
  const packageSplit = packageDeal ? splitPackageCents(packageDeal.totalCents, packageDeal.reads) : null;
  const packageDrafts: IoLineItemDraft[] | null = packageSplit
    ? packageSplit.map((cents, i) => ({
        format: showProfile.platform === "youtube" ? "youtube" : "podcast",
        post_date: derivedDates[i] ?? null,
        show_name: publisherName,
        placement: deal.agreed_placement,
        is_scripted: adReadTypes.includes("scripted"),
        is_personal_experience: adReadTypes.includes("personal_experience"),
        reader_type: "host_read" as const,
        content_type: "evergreen" as const,
        pixel_required: false,
        make_good_triggered: false,
        ...packageLineMoney(cents),
      }))
    : null;
  const savedPackage =
    packageSplit && saved?.lineItems && packageLinesMatchSplit(saved.lineItems, packageSplit)
      ? saved.lineItems
      : null;
  const lineItems: IoLineItemDraft[] = packageDrafts
    ? (savedPackage ?? packageDrafts)
    : saved?.lineItems && saved.lineItems.length > 0
      ? saved.lineItems
      : Array.from({ length: deal.agreed_episode_count }, (_, i) => ({
          format: showProfile.platform === "youtube" ? "youtube" : "podcast",
          post_date: derivedDates[i] ?? null,
          guaranteed_downloads: audience,
          show_name: publisherName,
          placement: deal.agreed_placement,
          is_scripted: adReadTypes.includes("scripted"),
          is_personal_experience: adReadTypes.includes("personal_experience"),
          reader_type: "host_read" as const,
          content_type: "evergreen" as const,
          pixel_required: false,
          gross_rate: grossPerEp,
          gross_cpm: cpm,
          // Wave12 deals are always CPM-priced (createWave12Deal writes 'cpm');
          // the Wave12Deal type carries no price_type field to read from.
          price_type: "cpm" as const,
          net_due: grossPerEp, // show is paid the IO rate; the brand's fee is on top of it
          verified: false,
          make_good_triggered: false,
        }));

  const postDates = lineItems.map((li) => li.post_date).filter((d): d is string => !!d);

  const totalGross =
    Math.round(lineItems.reduce((s, li) => s + li.gross_rate, 0) * 100) / 100;
  const totalNet =
    Math.round(lineItems.reduce((s, li) => s + li.net_due, 0) * 100) / 100;
  // Flat lines leave the downloads column blank, so they do not add to the
  // total the reader can see. Money totals still include the flat rate.
  const totalDownloads = visibleDownloadTotal(lineItems);

  const doc = new jsPDF({ unit: "pt", format: "letter" });
  let y = MARGIN;

  function checkPage(needed: number): void {
    if (y + needed > 752) {
      doc.addPage();
      y = MARGIN;
    }
  }

  function drawLine(yPos: number): void {
    doc.setDrawColor(...LIGHT_GRAY);
    doc.setLineWidth(0.5);
    doc.line(MARGIN, yPos, PAGE_WIDTH - MARGIN, yPos);
  }

  // ---- Header ----
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, PAGE_WIDTH, 80, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(22);
  doc.setTextColor(...WHITE);
  doc.text("INSERTION ORDER", MARGIN, 36);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(180, 190, 210);
  doc.text(ioNumber, MARGIN, 54);

  const dateText = `Issued: ${fmtDate(deal.created_at)}`;
  let tw = doc.getTextWidth(dateText);
  doc.text(dateText, PAGE_WIDTH - MARGIN - tw, 36);
  const flightText = `Flight: ${formatDateOnly(deal.agreed_flight_start)} – ${formatDateOnly(deal.agreed_flight_end)}`;
  tw = doc.getTextWidth(flightText);
  doc.text(flightText, PAGE_WIDTH - MARGIN - tw, 54);

  y = 100;

  // ---- Parties ----
  function drawPartyBlock(
    title: string,
    fields: [string, string][],
    startX: number,
    width: number
  ): number {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...BLUE);
    doc.text(title.toUpperCase(), startX, y);

    let localY = y + 14;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    for (const [label, value] of fields) {
      if (!value || value === "—") continue;
      doc.setTextColor(...GRAY);
      doc.text(label + ":", startX, localY);
      doc.setTextColor(...TEXT);
      const labelWidth = 78;
      const lines = doc.splitTextToSize(value, width - labelWidth);
      doc.text(lines, startX + labelWidth, localY);
      localY += lines.length * 12;
    }
    return localY;
  }

  const colWidth = CONTENT_WIDTH / 2 - 10;

  const showContactVisible = input.showContactVisible === true;
  const brandContactVisible = input.brandContactVisible === true;
  const brandContact = brandContactVisible ? input.brandSigningEmail : MASKED_CONTACT;
  const advFields: [string, string][] = [
    ["Company", advertiserName],
    ["Brand URL", brandProfile.brand_website ?? ""],
    ["Media Contact", brandContact],
    ["Billing Contact", brandContact], // brand profile has no separate billing field yet
  ];
  const pubFields: [string, string][] = [
    ["Show", publisherName],
    [
      "Activation Contact",
      showContactVisible
        ? (showProfile.ad_copy_email ?? input.showSigningEmail)
        : MASKED_CONTACT,
    ],
    [
      "Billing Contact",
      showContactVisible
        ? (showProfile.billing_email ?? input.showSigningEmail)
        : MASKED_CONTACT,
    ],
  ];

  const advBottom = drawPartyBlock("Advertiser", advFields, MARGIN, colWidth);
  const pubBottom = drawPartyBlock("Publisher", pubFields, MARGIN + colWidth + 20, colWidth);
  y = Math.max(advBottom, pubBottom) + 10;

  const agencyName = saved?.agency_name?.trim() ?? "";
  if (agencyName) {
    drawLine(y);
    y += 14;
    const agencyFields: [string, string][] = [
      ["Company", agencyName],
      [
        "Contact",
        agencyContactLine(
          saved?.agency_contact_name,
          brandContactVisible ? saved?.agency_contact_email : maskedEmailPart(saved?.agency_contact_email)
        ),
      ],
      ["Payer", payerLabel(saved?.payer)],
    ];
    const agencyBottom = drawPartyBlock("Agency of Record", agencyFields, MARGIN, CONTENT_WIDTH);
    y = agencyBottom + 10;
  }

  drawLine(y);
  y += 14;

  // Bill-To stays on the pay-as-delivers document. An off-platform order
  // does not name Taylslate as the billing entity.
  if (!offPlatform) {
    const billToFields: [string, string][] = [
      ["Company", "Taylslate"],
      ["Role", "Billing entity (pay-as-delivers)"],
      ["Invoices to", "billing@taylslate.com"],
    ];
    const billBottom = drawPartyBlock("Bill To / Agency", billToFields, MARGIN, CONTENT_WIDTH);
    y = billBottom + 10;
    drawLine(y);
    y += 20;
  } else {
    y += 6;
  }

  // ---- Line items table ----
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...NAVY);
  doc.text("LINE ITEMS", MARGIN, y);
  y += 16;

  const cols = [
    { label: "#", width: 24 },
    { label: "Show", width: 120 },
    { label: "Post Date", width: 75 },
    { label: "Placement", width: 70 },
    { label: "DLs Guar.", width: 60 },
    { label: "CPM", width: 50 },
    { label: "Gross", width: 60 },
    { label: "Net Due", width: 60 },
  ];
  const totalColWidth = cols.reduce((s, c) => s + c.width, 0);
  const scale = CONTENT_WIDTH / totalColWidth;
  for (const col of cols) col.width *= scale;

  checkPage(30);
  doc.setFillColor(...NAVY);
  doc.rect(MARGIN, y - 10, CONTENT_WIDTH, 16, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7);
  doc.setTextColor(...WHITE);
  let x = MARGIN + 4;
  for (const col of cols) {
    doc.text(col.label, x, y);
    x += col.width;
  }
  y += 14;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  for (let i = 0; i < lineItems.length; i++) {
    const li = lineItems[i];
    checkPage(20);
    const isEven = i % 2 === 0;
    if (isEven) {
      doc.setFillColor(247, 248, 250);
      doc.rect(MARGIN, y - 9, CONTENT_WIDTH, 14, "F");
    }
    doc.setTextColor(...TEXT);
    x = MARGIN + 4;
    const flat = isFlatRate(li.price_type);
    const rowData = [
      String(i + 1),
      li.show_name.length > 22 ? li.show_name.slice(0, 20) + "..." : li.show_name,
      li.post_date ? formatDateOnly(li.post_date) : "TBD",
      placementLabel(li.placement),
      flat ? "" : li.guaranteed_downloads.toLocaleString(),
      flat ? "" : `$${money(li.gross_cpm)}`,
      `$${money(li.gross_rate)}`,
      `$${money(li.net_due)}`,
    ];
    for (let j = 0; j < cols.length; j++) {
      if (j >= 4) {
        const w = doc.getTextWidth(rowData[j]);
        doc.text(rowData[j], x + cols[j].width - w - 4, y);
      } else {
        doc.text(rowData[j], x, y);
      }
      x += cols[j].width;
    }
    y += 14;
  }

  // ---- Per-episode delivery details ----
  y += 6;
  doc.setFontSize(7);
  doc.setTextColor(...GRAY);
  const formatLabel =
    showProfile.ad_formats?.includes("dynamic_insertion") &&
    !showProfile.ad_formats.includes("host_read_baked")
      ? "Dynamic insertion"
      : "Host-read baked-in";
  const customLineDetail = lineItems.some(
    (li) => isFlatRate(li.price_type) || !!li.spot_format?.trim()
  );
  if (!customLineDetail) {
    const detailsLine = [
      showProfile.platform === "youtube" ? "YouTube" : "Podcast",
      formatLabel,
      readerTypeLabel(showProfile.ad_read_types),
      "Evergreen",
      "No pixel required",
    ].join("  |  ");
    doc.text(detailsLine, MARGIN + 4, y);
    y += 14;
  } else {
    for (const li of lineItems) {
      checkPage(12);
      const addon = ioLineSurfaceCaption(li);
      const parts = [
        addon ?? (li.spot_format?.trim() || formatLabel),
        addon ? null : placementLabel(li.placement),
        isFlatRate(li.price_type) ? flatPerSpotLabel(li.gross_rate) : null,
      ].filter((part): part is string => !!part);
      doc.text(parts.join("  |  "), MARGIN + 4, y);
      y += 12;
    }
    y += 2;
  }

  // ---- Totals ----
  checkPage(50);
  doc.setFillColor(...NAVY);
  doc.rect(MARGIN + CONTENT_WIDTH * 0.5, y - 8, CONTENT_WIDTH * 0.5, 50, "F");

  const totalsX = MARGIN + CONTENT_WIDTH * 0.55;
  const totalsValX = PAGE_WIDTH - MARGIN - 8;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(180, 190, 210);
  doc.text("Total Downloads:", totalsX, y + 2);
  doc.setTextColor(...WHITE);
  let tw2 = doc.getTextWidth(totalDownloads.toLocaleString());
  doc.text(totalDownloads.toLocaleString(), totalsValX - tw2, y + 2);

  doc.setTextColor(180, 190, 210);
  doc.text("Total Gross:", totalsX, y + 16);
  doc.setTextColor(...WHITE);
  tw2 = doc.getTextWidth(`$${money(totalGross)}`);
  doc.text(`$${money(totalGross)}`, totalsValX - tw2, y + 16);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(180, 190, 210);
  doc.text("Total Net Due:", totalsX, y + 32);
  doc.setTextColor(...WHITE);
  tw2 = doc.getTextWidth(`$${money(totalNet)}`);
  doc.text(`$${money(totalNet)}`, totalsValX - tw2, y + 32);

  y += 64;

  // ---- Terms & conditions ----
  checkPage(180);
  drawLine(y);
  y += 16;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...NAVY);
  doc.text("TERMS & CONDITIONS", MARGIN, y);
  y += 18;

  doc.setFontSize(8);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...TEXT);

  const terms = dealTermRows(
    saved ?? {},
    packageDeal
      ? { packageClause: packagePaymentClause(packageDeal.totalCents, packageDeal.reads) }
      : undefined
  );
  for (const [label, value] of terms) {
    checkPage(36);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...NAVY);
    doc.text(`${label}:`, MARGIN, y);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...TEXT);
    const valLines = doc.splitTextToSize(value, CONTENT_WIDTH - 110);
    doc.text(valLines, MARGIN + 110, y);
    y += valLines.length * 11 + 6;
  }

  // Blank, missing, and whitespace-only codes draw nothing and do not move y.
  // The printed value is the normalized slug ([A-Z0-9], at most 24 characters,
  // no spaces). The raw stored string is not drawn, so it cannot add an anchor.
  const promo = normalizePromoCode(deal.promo_code);
  if (promo) {
    checkPage(36);
    doc.setFontSize(8);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...NAVY);
    doc.text("Promo Code:", MARGIN, y);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...TEXT);
    const promoLines = doc.splitTextToSize(promo, CONTENT_WIDTH - 110);
    doc.text(promoLines, MARGIN + 110, y);
    y += promoLines.length * 11 + 6;
  }

  // ---- Standard legal clauses ----
  y += 10;
  checkPage(120);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...NAVY);
  doc.text("STANDARD TERMS", MARGIN, y);
  y += 12;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(...GRAY);

  const standardClauses = [
    "FTC Compliance: All sponsored content must comply with FTC endorsement guidelines. Host must clearly and conspicuously disclose the material connection with the advertiser within the ad read.",
    "Editorial Control: Publisher retains editorial control over ad delivery. Publisher may decline ads that conflict with their editorial standards or audience expectations.",
    "Morality / Take-Down: Either party may terminate this IO if the other party engages in conduct that brings them into public disrepute.",
    "Intellectual Property: Advertiser grants publisher a limited, non-exclusive license to use brand name, trademarks, and talking points solely for the ad reads specified.",
    "Indemnification: Each party indemnifies the other against claims arising from their respective obligations under this IO.",
  ];
  for (const clause of standardClauses) {
    checkPage(40);
    const lines = doc.splitTextToSize(clause, CONTENT_WIDTH);
    doc.text(lines, MARGIN, y);
    y += lines.length * 9 + 6;
  }

  // ---- Signatures ----
  checkPage(140);
  y += 10;
  drawLine(y);
  y += 20;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...NAVY);
  doc.text("SIGNATURES", MARGIN, y);
  y += 20;

  const sigColWidth = CONTENT_WIDTH / 2 - 10;

  function drawSignatureBlock(
    label: string,
    signedAt: string | null | undefined,
    signedBy: string,
    startX: number,
    anchorString: string,
    dateAnchorString: string
  ): void {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...BLUE);
    doc.text(label.toUpperCase(), startX, y);

    const sigY = y + 30;

    // Invisible (white-on-white) DocuSign anchor. createEnvelope places the
    // SignHere tab on this exact string (see lib/docusign/anchors.ts). Rendered
    // on the signature line so the tab lands just above it (anchorYOffset -12).
    // Must stay in sync with envelope.ts via the shared SIGNATURE_ANCHORS.
    // Drawn BEFORE the line so the line paints over it — white glyph descenders
    // never mask the gray rule.
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6);
    doc.setTextColor(...WHITE);
    doc.text(anchorString, startX, sigY);

    doc.setDrawColor(...LIGHT_GRAY);
    doc.setLineWidth(0.5);
    doc.line(startX, sigY, startX + sigColWidth - 20, sigY);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...GRAY);
    doc.text("Signature", startX, sigY + 10);

    if (signedAt) {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(11);
      doc.setTextColor(...TEXT);
      doc.text(signedBy, startX + 4, sigY - 6);
    }

    const dateLineY = sigY + 30;

    // Invisible (white-on-white) DocuSign DateSigned anchor. createEnvelope
    // attaches a DateSigned tab to this exact string so DocuSign auto-stamps the
    // signing date just above the date line (anchorYOffset -12), mirroring the
    // SignHere anchor above. Drawn BEFORE the line so the rule paints over the
    // white glyph descenders. Same sync contract via the shared SIGNATURE_ANCHORS.
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6);
    doc.setTextColor(...WHITE);
    doc.text(dateAnchorString, startX, dateLineY);

    doc.setDrawColor(...LIGHT_GRAY);
    doc.setLineWidth(0.5);
    doc.line(startX, dateLineY, startX + sigColWidth - 20, dateLineY);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...GRAY);
    doc.text("Date", startX, dateLineY + 10);
    if (signedAt) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(...TEXT);
      doc.text(fmtDate(signedAt), startX + 4, dateLineY - 6);
    }
  }

  drawSignatureBlock(
    "Advertiser",
    deal.brand_signed_at,
    advertiserName,
    MARGIN,
    SIGNATURE_ANCHORS.advertiser,
    SIGNATURE_ANCHORS.advertiserDate
  );
  drawSignatureBlock(
    "Publisher",
    deal.show_signed_at,
    publisherName,
    MARGIN + sigColWidth + 20,
    SIGNATURE_ANCHORS.publisher,
    SIGNATURE_ANCHORS.publisherDate
  );

  // ---- Footer ----
  const lastPage = doc.getNumberOfPages();
  for (let p = 1; p <= lastPage; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...GRAY);
    doc.text(
      offPlatform
        ? `${ioNumber} · Page ${p} of ${lastPage}`
        : `Generated by Taylslate · ${ioNumber} · Page ${p} of ${lastPage}`,
      MARGIN,
      772
    );
    if (deal.docusign_envelope_id) {
      const envText = `DocuSign Envelope ID: ${deal.docusign_envelope_id}`;
      const w = doc.getTextWidth(envText);
      doc.text(envText, PAGE_WIDTH - MARGIN - w, 772);
    }
  }

  // jsPDF returns ArrayBuffer; coerce to Node Buffer for Supabase storage.
  const arrayBuffer = doc.output("arraybuffer");
  return {
    pdfBuffer: Buffer.from(arrayBuffer),
    ioNumber,
    totalGross,
    totalNet,
    totalDownloads,
    postDates,
    lineItems,
  };
}
