import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(), findFirst: vi.fn(), renderPdf: vi.fn(),
}));
vi.mock("@/lib/session", () => ({ requireUser: mocks.requireUser }));
vi.mock("@/lib/db", () => ({ db: { invoice: { findFirst: mocks.findFirst } } }));
vi.mock("@/lib/invoice-pdf", () => ({ renderInvoicePdf: mocks.renderPdf }));
import { GET } from "./route";

const request = new Request("http://localhost/api/invoices/invoice-1/pdf");
const context = { params: Promise.resolve({ invoiceId: "invoice-1" }) };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireUser.mockResolvedValue({ id: "owner-1", name: "Landlord", currency: "INR" });
});

it("downloads the signed-in landlord's latest invoice PDF without caching", async () => {
  const invoice = { id: "invoice-1", period: "2026-12", amount: "1700", payments: [] };
  mocks.findFirst.mockResolvedValue(invoice);
  mocks.renderPdf.mockResolvedValue(Buffer.from("%PDF-test"));
  const response = await GET(request, context);
  expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "invoice-1", ownerId: "owner-1" } }));
  expect(mocks.renderPdf).toHaveBeenCalledWith(invoice, expect.objectContaining({ id: "owner-1" }));
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toBe("application/pdf");
  expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="invoice-2026-12-invoice-1.pdf"');
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(Buffer.from(await response.arrayBuffer()).toString()).toBe("%PDF-test");
});

it("returns not found instead of exposing another landlord's invoice", async () => {
  mocks.findFirst.mockResolvedValue(null);
  const response = await GET(request, context);
  expect(response.status).toBe(404);
  expect(mocks.renderPdf).not.toHaveBeenCalled();
});

it("requires authentication before accessing invoices", async () => {
  mocks.requireUser.mockRejectedValue(new Error("login-redirect"));
  await expect(GET(request, context)).rejects.toThrow("login-redirect");
  expect(mocks.findFirst).not.toHaveBeenCalled();
});

it("reports PDF generation failures explicitly", async () => {
  mocks.findFirst.mockResolvedValue({ id: "invoice-1", period: "2026-12" });
  mocks.renderPdf.mockRejectedValue(new Error("render failed"));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const response = await GET(request, context);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Unable to generate the invoice PDF. Please try again or check the server logs." });
    expect(log).toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
