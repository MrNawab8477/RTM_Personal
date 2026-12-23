import { Prisma } from "@prisma/client";

Prisma.Decimal.set({ precision: 40 });

export function parseMoney(value: string): Prisma.Decimal {
  if (!/^(?:0|[1-9]\d{0,16})(?:\.\d{1,2})?$/.test(value)) {
    throw new Error("Enter a valid amount with at most two decimal places.");
  }
  return new Prisma.Decimal(value);
}

export function outstanding(amount: Prisma.Decimal, payments: { amount: Prisma.Decimal }[]) {
  return payments.reduce((balance, payment) => balance.minus(payment.amount), amount);
}

export function invoiceStatus(balance: Prisma.Decimal, amount: Prisma.Decimal, dueDate: Date, today: Date) {
  if (balance.lte(0)) return "Paid";
  if (dueDate < today) return "Overdue";
  return balance.lt(amount) ? "Partially paid" : "Unpaid";
}

export function formatMoney(value: Prisma.Decimal, currency: string) {
  const fixed = value.toFixed(2);
  const negative = fixed.startsWith("-");
  const [whole, fraction] = fixed.replace("-", "").split(".");
  const integer = BigInt(whole);
  const formattedInteger = negative ? (integer === 0n ? -0 : -integer) : integer;
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .formatToParts(formattedInteger)
    .map((part) => part.type === "fraction" ? fraction : part.value)
    .join("");
}
