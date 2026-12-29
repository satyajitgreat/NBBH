import { z } from "zod";

// PostgreSQL omits year zero and accepts numeric zone offsets below 16 hours.
export const validYear = (s: string) => !s.startsWith("0000-");
export const calendarDate = z.iso.date().refine(validYear);
export const instant = z.iso.datetime({ offset: true }).refine(
  s => validYear(s) && !/[+-](1[6-9]|2\d):\d{2}$/.test(s) && Number.isFinite(Date.parse(s)),
);
