import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { renderInvoicePdf } from "@/lib/invoice-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ invoiceId: string }> }) {
  const user = await requireUser();
  const { invoiceId } = await params;
  try {
    const invoice = await db.invoice.findFirst({
      where: { id: invoiceId, ownerId: user.id },
      include: {
        payments: { orderBy: { paidAt: "desc" } },
        lease: { include: { tenant: true, unit: { include: { property: true } } } },
      },
    });
    if (!invoice) return Response.json({ error: "Invoice not found." }, { status: 404 });
    const pdf = await renderInvoicePdf(invoice, user);
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="invoice-${invoice.period}-${invoice.id}.pdf"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error(`Invoice PDF generation failed: ${invoiceId}`, error);
    return Response.json({ error: "Unable to generate the invoice PDF. Please try again or check the server logs." }, { status: 500 });
  }
}
