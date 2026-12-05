import { FileText, Quote } from "lucide-react";
import { highlightSegments } from "../lib/evidence";
import type { Evidence, Source } from "../lib/models";

export function SourcePane({ sources, sourceId, evidence, onSource }: {
  sources: Source[]; sourceId: string; evidence: Evidence[]; onSource: (id: string) => void;
}) {
  const source = sources.find(({ id }) => id === sourceId) ?? sources[0];
  const segments = highlightSegments(source.text, evidence.filter((span) => span.sourceId === source.id));

  return <aside className="panel source-pane" id="source-pane" tabIndex={-1} aria-labelledby="source-title">
    <div className="panel-head"><div className="panel-icon"><FileText size={18} /></div><div>
      <h2 id="source-title">Source text</h2><p>Original wording and client answers</p>
    </div></div>
    {sources.length > 1 && <label className="source-select">Source
      <select value={source.id} onChange={(event) => onSource(event.target.value)}>
        {sources.map(({ id }, index) => <option key={id} value={id}>{index ? `Client answer ${index}` : "Original request"}</option>)}
      </select>
    </label>}
    <div className="source-text" key={source.id} tabIndex={0} aria-label="Source content">
      {segments.map(({ start, text, marked }) => marked
        ? <mark key={start} data-source-start={start} data-source-end={start + text.length}>{text}</mark>
        : <span key={start}>{text}</span>)}
    </div>
    <p className="source-note"><Quote size={14} /> Select a quote to locate it here.</p>
  </aside>;
}
