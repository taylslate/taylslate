import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser, getDealById, getShowById, getIOByDealId, getProfileById, getNextIONumber } from "@/lib/data/queries";
import { packageLineMoney, packageSharesForDeal } from "@/lib/deals/package-lines";
import { packagePaymentClause } from "@/lib/pdf/io-terms";
import { generateIOPdf } from "@/lib/pdf/io-pdf";
import type { Deal, InsertionOrder, IOLineItem } from "@/lib/data";
import { recordEvent } from "@/lib/data/event-log";
import { revealAdvertiserContact, revealPublisherContact } from "@/lib/relay/io-contact";
import { isShowsAdmin } from "@/lib/shows/can-edit-show";

async function contactFlags(deal: Parameters<typeof revealPublisherContact>[0], userId: string) {
  let admin = false;
  try {
    admin = await isShowsAdmin(userId);
  } catch {
    admin = false;
  }
  return {
    showContactVisible: revealPublisherContact(deal, userId, admin),
    brandContactVisible: revealAdvertiserContact(deal, userId, admin),
  };
}

// Brand, agent, or agency on the deal. Same rule as io/generate.
function pdfOptions(
  deal: { ad_type?: string | null },
  flags: { showContactVisible: boolean; brandContactVisible: boolean }
) {
  return {
    ...flags,
    ...(deal.ad_type === "package" ? { adType: "package" as const } : {}),
  };
}

function withPackageLines(deal: Deal, io: InsertionOrder): InsertionOrder {
  const shares = packageSharesForDeal(deal);
  if (!shares || io.line_items.length !== shares.shares.length) return io;
  return {
    ...io,
    line_items: io.line_items.map((line, index) => ({
      ...line,
      ...packageLineMoney(shares.shares[index]),
    })),
    payment_terms: packagePaymentClause(shares.totalCents, deal.num_episodes),
    total_gross: shares.totalCents / 100,
    total_net: shares.totalCents / 100,
    total_downloads: 0,
  };
}

function isDealParty(
  deal: { agent_id?: string | null; brand_id?: string | null; agency_id?: string | null },
  userId: string
): boolean {
  return deal.agent_id === userId || deal.brand_id === userId || deal.agency_id === userId;
}

// POST: Generate PDF from provided IO data (for edited IOs)
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const deal = await getDealById(id);
    if (!deal) {
      return NextResponse.json({ error: "Deal not found" }, { status: 404 });
    }

    if (!isDealParty(deal, user.id)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const io = (body as { io?: InsertionOrder } | null)?.io;
    if (!io) {
      return NextResponse.json({ error: "Invalid IO data" }, { status: 400 });
    }
    if (io.deal_id !== id) {
      return NextResponse.json({ error: "io.deal_id does not match the deal" }, { status: 400 });
    }
    if (!io.io_number || !io.line_items) {
      return NextResponse.json({ error: "Invalid IO data" }, { status: 400 });
    }

    const pdfBuffer = generateIOPdf(
      withPackageLines(deal, io),
      pdfOptions(deal, await contactFlags(deal, user.id))
    );
    const filename = `${io.io_number.replace(/\s+/g, "_")}.pdf`;

    await recordEvent({
      customerId: user.id,
      operationType: "io_generated",
      metadata: { deal_id: id, mode: "POST" },
    });

    return new NextResponse(new Uint8Array(pdfBuffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch {
    return NextResponse.json({ error: "PDF generation failed" }, { status: 500 });
  }
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const deal = await getDealById(id);
    if (!deal) {
      return NextResponse.json({ error: "Deal not found" }, { status: 404 });
    }

    if (!isDealParty(deal, user.id)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const show = await getShowById(deal.show_id);
    if (!show) {
      return NextResponse.json({ error: "Show not found" }, { status: 404 });
    }

    const existingIO = await getIOByDealId(deal.id);
    const brand = await getProfileById(deal.brand_id);
    const agency = deal.agency_id ? await getProfileById(deal.agency_id) : undefined;
    const agent = deal.agent_id ? await getProfileById(deal.agent_id) : undefined;

    // Use existing IO or build one from deal data
    let io: InsertionOrder;

    if (existingIO) {
      io = withPackageLines(deal, existingIO);
    } else {
      // Generate IO from deal (same logic as IOGeneratorForm)
      const startDate = new Date(deal.flight_start);
      const cadenceDays: Record<string, number> = {
        daily: 7,
        weekly: 7,
        biweekly: 14,
        monthly: 28,
      };
      const spacing = cadenceDays[show.episode_cadence] ?? 7;

      const packageShares = packageSharesForDeal(deal);
      const lineItems: IOLineItem[] = [];
      for (let i = 0; i < deal.num_episodes; i++) {
        const postDate = new Date(startDate);
        postDate.setDate(postDate.getDate() + i * spacing);
        const money = packageShares ? packageLineMoney(packageShares.shares[i]) : null;
        lineItems.push({
          id: `line-gen-${i + 1}`,
          format: show.platform,
          post_date: postDate.toISOString().split("T")[0],
          guaranteed_downloads: money ? money.guaranteed_downloads : deal.guaranteed_downloads,
          show_name: show.name,
          placement: deal.placement,
          is_scripted: deal.is_scripted,
          is_personal_experience: deal.is_personal_experience,
          reader_type: deal.reader_type,
          content_type: deal.content_type,
          pixel_required: deal.pixel_required,
          gross_rate: money ? money.gross_rate : (deal.gross_per_episode ?? deal.net_per_episode),
          gross_cpm: money ? money.gross_cpm : (deal.gross_cpm ?? deal.cpm_rate),
          price_type: money ? money.price_type : deal.price_type,
          net_due: money ? money.net_due : deal.net_per_episode,
          verified: false,
          make_good_triggered: false,
        });
      }

      const totalDownloads = lineItems.reduce((s, li) => s + li.guaranteed_downloads, 0);
      const totalGross = lineItems.reduce((s, li) => s + li.gross_rate, 0);
      const totalNet = lineItems.reduce((s, li) => s + li.net_due, 0);

      const ioNumber = await getNextIONumber();

      io = {
        id: `io-gen-${deal.id}`,
        io_number: ioNumber,
        deal_id: deal.id,
        advertiser_name: brand?.company_name ?? "Unknown",
        advertiser_contact_name: brand?.full_name,
        advertiser_contact_email: brand?.email,
        publisher_name: agent?.company_name ?? "Unknown",
        publisher_contact_name: agent?.full_name ?? "Unknown",
        publisher_contact_email: agent?.email ?? "",
        agency_name: agency?.company_name,
        agency_contact_name: agency?.full_name,
        agency_contact_email: agency?.email,
        line_items: lineItems,
        total_downloads: totalDownloads,
        total_gross: totalGross,
        total_net: totalNet,
        payment_terms: packageShares
          ? packagePaymentClause(packageShares.totalCents, deal.num_episodes)
          : "Net 30 EOM",
        competitor_exclusion: deal.competitor_exclusion,
        exclusivity_days: deal.exclusivity_days,
        rofr_days: deal.rofr_days,
        cancellation_notice_days: 14,
        download_tracking_days: 45,
        make_good_threshold: 0.10,
        status: "draft",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
    }

    const pdfBuffer = generateIOPdf(io, pdfOptions(deal, await contactFlags(deal, user.id)));
    const filename = `${io.io_number.replace(/\s+/g, "_")}.pdf`;

    await recordEvent({
      customerId: user.id,
      operationType: "io_generated",
      metadata: { deal_id: deal.id, mode: "GET" },
    });

    return new NextResponse(new Uint8Array(pdfBuffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    const code =
      err && typeof err === "object" && "code" in err && typeof err.code === "string"
        ? err.code
        : "unknown";
    console.warn("[io/pdf]", code);
    return NextResponse.json({ error: "PDF generation failed" }, { status: 500 });
  }
}
