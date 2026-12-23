import { Prisma } from "@prisma/client";
import { z } from "zod";
import "./money";

export const electricityRate = 8;

const meterReading = z.string().regex(/^\d+$/, "Enter non-negative whole meter readings.")
  .transform(Number).pipe(z.number().int().min(0).max(2147483647));

export const electricityReadingsSchema = z.object({
  previousReading: meterReading,
  currentReading: meterReading,
}).refine((data) => data.currentReading >= data.previousReading, {
  message: "Current reading must be greater than or equal to the previous reading.",
  path: ["currentReading"],
}).transform((data) => ({ ...data, units: data.currentReading - data.previousReading }));

export function latestElectricityReading<T extends {
  period: string; dueDate: Date; createdAt: Date; electricityCurrentReading: number | null;
}>(invoices: T[], beforePeriod?: string) {
  return invoices.reduce<T | undefined>((latest, invoice) => {
    if (invoice.electricityCurrentReading === null || (beforePeriod && invoice.period >= beforePeriod)) return latest;
    if (!latest || invoice.period > latest.period ||
      (invoice.period === latest.period && (invoice.dueDate > latest.dueDate ||
        (invoice.dueDate.valueOf() === latest.dueDate.valueOf() && invoice.createdAt > latest.createdAt)))) return invoice;
    return latest;
  }, undefined);
}

export function electricityCharge(units: number) {
  if (!Number.isInteger(units) || units < 0 || units > 2147483647) {
    throw new Error("Enter non-negative whole electricity units within the supported range.");
  }
  return new Prisma.Decimal(units).times(electricityRate);
}

export function invoiceWithElectricity(amount: Prisma.Decimal, previousUnits: number, units: number) {
  return amount.minus(electricityCharge(previousUnits)).plus(electricityCharge(units));
}
