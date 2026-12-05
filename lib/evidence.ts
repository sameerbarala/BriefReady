import type { Evidence, ProposedEvidence, Source } from "./models";

export function verifyEvidence(candidate: ProposedEvidence, sources: Source[]): Evidence | null {
  const source = sources.find(({ id }) => id === candidate.sourceId);
  if (!source || !candidate.quote.trim()) return null;

  const first = source.text.indexOf(candidate.quote);
  if (first === -1) return null;
  if (candidate.occurrence === null && source.text.indexOf(candidate.quote, first + 1) !== -1) return null;

  let start = first;
  for (let index = 0; index < (candidate.occurrence ?? 0); index += 1) {
    start = source.text.indexOf(candidate.quote, start + 1);
    if (start === -1) return null;
  }
  const end = start + candidate.quote.length;
  // Do not split a UTF-16 surrogate pair at either endpoint.
  if (/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(candidate.quote)) return null;
  return { ...candidate, start, end };
}

export function highlightSegments(text: string, spans: Pick<Evidence, "start" | "end">[]) {
  const ordered = spans.filter(({ start, end }) => start >= 0 && end <= text.length && end > start)
    .toSorted((a, b) => a.start - b.start || a.end - b.end);
  const merged: { start: number; end: number }[] = [];
  for (const span of ordered) {
    const last = merged.at(-1);
    if (last && span.start < last.end) last.end = Math.max(last.end, span.end);
    else merged.push({ ...span });
  }
  let cursor = 0;
  const segments: { start: number; text: string; marked: boolean }[] = [];
  for (const { start, end } of merged) {
    if (cursor < start) segments.push({ start: cursor, text: text.slice(cursor, start), marked: false });
    segments.push({ start, text: text.slice(start, end), marked: true });
    cursor = end;
  }
  if (cursor < text.length) segments.push({ start: cursor, text: text.slice(cursor), marked: false });
  return segments;
}
