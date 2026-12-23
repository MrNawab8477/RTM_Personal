import { generateDueInvoices } from "./invoice-automation";

const state = globalThis as typeof globalThis & { rentEaseInvoiceScheduler?: NodeJS.Timeout };

export function startInvoiceScheduler() {
  if (state.rentEaseInvoiceScheduler) return;
  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {
      await generateDueInvoices(new Date());
    } catch (error) {
      console.error("Automatic invoice generation failed; it will be retried while the app is running.", error);
    } finally {
      running = false;
    }
  }
  void tick();
  state.rentEaseInvoiceScheduler = setInterval(tick, 60_000);
  state.rentEaseInvoiceScheduler.unref();
}
