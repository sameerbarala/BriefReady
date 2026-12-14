export function retryAfterSeconds(value: string | null, now = Date.now()) {
  if (!value) return undefined;
  if (/^\d{1,9}$/.test(value)) return Number(value);
  if (!/^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)) return undefined;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - now) / 1000)) : undefined;
}
