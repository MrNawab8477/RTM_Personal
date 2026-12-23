export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.RENTEASE_AUTOMATION_ENABLED === "1") {
    const { startInvoiceScheduler } = await import("./lib/invoice-scheduler");
    startInvoiceScheduler();
  }
}
