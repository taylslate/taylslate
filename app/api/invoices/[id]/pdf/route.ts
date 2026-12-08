import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser, getInvoiceById } from "@/lib/data/queries";
import { maskInvoicesForViewer } from "@/lib/invoices/contact-mask";
import { generateInvoicePdf } from "@/lib/pdf/invoice-pdf";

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
    const invoice = await getInvoiceById(id);

    if (!invoice) {
      return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    }

    const [masked] = await maskInvoicesForViewer([invoice], user.id);
    const pdfBuffer = generateInvoicePdf(masked);
    const filename = `${invoice.invoice_number.replace(/\s+/g, "_")}.pdf`;

    return new NextResponse(new Uint8Array(pdfBuffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    console.error("[invoices/pdf]", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json({ error: "Failed to generate PDF." }, { status: 500 });
  }
}
