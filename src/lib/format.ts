export function formatRWF(amount: number | string | null | undefined): string {
  const n = typeof amount === "string" ? Number(amount) : amount ?? 0;
  if (!isFinite(n as number)) return "RWF 0";
  return `RWF ${Math.round(n as number).toLocaleString("en-US")}`;
}
