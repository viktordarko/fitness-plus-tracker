const counts = new Intl.NumberFormat("en-GB");

/** "9,115", in a fixed locale so that server and browser agree. */
export const formatCount = (n: number) => counts.format(n);

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** One decimal under 10%. A partial share is never rounded to 0% or 100%. */
export function percent(part: number, whole: number): string {
  if (!whole || !part) return "0%";
  const p = (part / whole) * 100;
  if (p < 0.1) return "<0.1%";
  const tenths = Math.round(p * 10) / 10;
  if (tenths < 10) return `${tenths.toFixed(1)}%`;
  if (p > 99 && p < 100) return ">99%";
  return `${Math.round(p)}%`;
}
