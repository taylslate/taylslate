import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser, getInvoicesForUser } from "@/lib/data/queries";
import { maskInvoicesForViewer } from "@/lib/invoices/contact-mask";
import type { InvoiceStatus } from "@/lib/data/types";

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") as InvoiceStatus | null;
    const io_id = searchParams.get("io_id") ?? undefined;

    const result = await getInvoicesForUser(user.id, {
      status: status ?? undefined,
      io_id,
    });
    const invoices = await maskInvoicesForViewer(result.invoices, user.id);

    return NextResponse.json({ ...result, invoices });
  } catch (err) {
    console.error("[invoices]", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json({ error: "Failed to fetch invoices." }, { status: 500 });
  }
}
