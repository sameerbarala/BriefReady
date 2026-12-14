import { ArrowUpRight, FileText, X } from "lucide-react";
import { highlightSegments } from "../lib/evidence";
import type { Evidence, Source } from "../lib/models";

export function SourcePane({ sources, sourceId, evidence, open, selected, role, onSource, onClose, onDecision }: {
  sources: Source[];
  sourceId: string;
  evidence: Evidence[];
  open: boolean;
  selected: Evidence | null;
  role?: string;
  onSource: (id: string) => void;
  onClose: () => void;
  onDecision?: () => void;
}) {
  const source = sources.find(({ id }) => id === sourceId) ?? sources[0];
  const spans = selected ? [selected] : evidence.filter((span) => span.sourceId === source.id);
  const segments = highlightSegments(source.text, spans);

  return <aside className="panel source-pane" id="source-pane" hidden={!open} tabIndex={-1}
    aria-labelledby="source-title" onKeyDown={(event) => {
      if (event.key === "Escape") { event.stopPropagation(); onClose(); }
    }}>
    <div className="inspector-heading">
      <div><h2 id="source-title">Evidence inspector</h2><p>Original wording and client answers</p></div>
      <button className="button-icon" type="button" aria-label="Close evidence inspector" onClick={onClose}><X size={18} aria-hidden="true" /></button>
    </div>
    <label className="source-select">Source
      <select value={source.id} onChange={(event) => onSource(event.target.value)}>
        {sources.map(({ id }, index) => <option key={id} value={id}>{index ? `Client answer ${index}` : "Original request"}</option>)}
      </select>
    </label>
    {selected && <div className="selected-quotation">
      <strong>Selected quotation{role && ` · ${role}`}</strong><blockquote>{selected.quote}</blockquote>
      {onDecision && <button className="text-link" type="button" onClick={onDecision}>Return to requirement<ArrowUpRight size={14} aria-hidden="true" /></button>}
    </div>}
    <div className="source-note"><FileText size={15} aria-hidden="true" /> Full source text</div>
    <div className="source-text" key={source.id} tabIndex={0} aria-label="Source content">
      {segments.map(({ start, text, marked }) => marked
        ? <mark key={start} data-source-start={start} data-source-end={start + text.length}>{text}</mark>
        : <span key={start}>{text}</span>)}
    </div>
  </aside>;
}
