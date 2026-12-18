import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { bpmn } from '../../dist/bindings/js.mjs';
import type { CompareOptions, Document } from '../../dist/bindings/api.mjs';

function signed(n: number) {
  return n > 0 ? '+' + n : String(n);
}

function downloadText(name: string, contents: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ProcessCompareView({ asIs, toBe }: { asIs: Document; toBe: Document }) {
  const [options, setOptions] = useState<CompareOptions>({});
  const [mappingName, setMappingName] = useState('');
  const [mappingError, setMappingError] = useState('');
  const [selectedCorr, setSelectedCorr] = useState('');
  const svgContainer = useRef<HTMLDivElement>(null);

  const report = useMemo(() => bpmn.compareProcesses(asIs, toBe, options), [asIs, toBe, options]);
  const svg = useMemo(() => bpmn.renderComparisonSvg(asIs, toBe, options), [asIs, toBe, options]);

  useEffect(() => {
    const root = svgContainer.current;
    if (!root) return;
    root.querySelectorAll<SVGGElement>('g[data-node]').forEach((node) => {
      const matched = !!selectedCorr && node.dataset.correspondence === selectedCorr;
      node.style.outline = matched ? '3px solid #d56300' : '';
      node.style.opacity = selectedCorr && !matched ? '0.45' : '';
    });
  }, [svg, selectedCorr]);

  const { as_is: a, to_be: b, delta } = report.metrics;
  const kpis: [string, number, number, number][] = [
    ['Human tasks', a.human_tasks, b.human_tasks, delta.human_tasks ?? 0],
    ['Automatic tasks', a.automatic_tasks, b.automatic_tasks, delta.automatic_tasks ?? 0],
    ['Lane handoffs', a.lane_handoffs, b.lane_handoffs, delta.lane_handoffs ?? 0],
    ['Paper objects', a.paper_objects, b.paper_objects, delta.paper_objects ?? 0],
  ];

  return <div class="stack" data-testid="as-is-to-be-compare">
    <section class="panel compare-file">
      <label class="file-button">Load mapping JSON
        <input type="file" accept=".json" aria-label="Load compare mapping JSON" onChange={async (event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!file) return;
          try {
            const parsed = JSON.parse(await file.text());
            setOptions(Array.isArray(parsed) ? { mapping: parsed } : parsed);
            setMappingName(file.name);
            setMappingError('');
            setSelectedCorr('');
          } catch (error) {
            setMappingError(error instanceof Error ? error.message : String(error));
          }
        }} />
      </label>
      <span>{mappingName || 'Automatic ID / label matching (optional mapping JSON)'}</span>
      {mappingName && <button type="button" onClick={() => { setOptions({}); setMappingName(''); setSelectedCorr(''); }}>Clear</button>}
      <div class="button-group">
        <button type="button" onClick={() => downloadText('as-is-to-be.svg', svg, 'image/svg+xml')}>SVG ↓</button>
        <button type="button" onClick={() => downloadText('as-is-to-be.md', bpmn.renderComparisonMarkdown(asIs, toBe, options), 'text/markdown')}>Markdown ↓</button>
        <button type="button" onClick={() => downloadText('as-is-to-be.json', JSON.stringify(report, null, 2), 'application/json')}>JSON ↓</button>
      </div>
    </section>

    {mappingError && <p role="alert" class="error">{mappingError}</p>}
    {report.diagnostics.length > 0 && <section class="panel report">
      <h2>Comparison diagnostics</h2>
      <ul>{report.diagnostics.map((d, i) => <li key={i}><strong>{d.code}</strong>: {d.message}</li>)}</ul>
    </section>}

    <div class="summary-row">
      {kpis.map(([label, beforeVal, afterVal, diffVal]) => <div key={label} class="panel summary-item">
        <strong>{beforeVal} → {afterVal} ({signed(diffVal)})</strong>
        <span>{label}</span>
      </div>)}
    </div>

    <section class="panel flow-view">
      <h2>Visual comparison {selectedCorr && <button type="button" onClick={() => setSelectedCorr('')}>Clear highlight ({selectedCorr})</button>}</h2>
      <div ref={svgContainer} class="compare-svg-wrap" data-testid="compare-svg" onClick={(event) => {
        const node = (event.target as Element).closest<SVGGElement>('g[data-correspondence]');
        const cid = node?.dataset.correspondence ?? '';
        setSelectedCorr((prev) => prev === cid ? '' : cid);
      }} dangerouslySetInnerHTML={{ __html: svg }} />
    </section>

    <section class="panel report">
      <h2>Element correspondences ({report.correspondences.length})</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>#</th><th>As-Is</th><th>To-Be</th><th>Kind</th><th>Source</th><th>Tags</th><th>Note</th></tr></thead>
        <tbody>{report.correspondences.map((c, index) => {
          const cid = '#' + (index + 1);
          return <tr key={index} class={selectedCorr === cid ? 'compare-row-active' : undefined}
            onClick={() => setSelectedCorr((prev) => prev === cid ? '' : cid)}>
            <td>{cid}</td>
            <td>{c.as_is.join(', ') || '—'}</td>
            <td>{c.to_be.join(', ') || '—'}</td>
            <td>{c.kind}</td>
            <td>{c.source}</td>
            <td>{c.tags.join(', ') || '—'}</td>
            <td>{c.note || '—'}</td>
          </tr>;
        })}</tbody>
      </table></div>
    </section>

    {report.transition_risks.length > 0 && <section class="panel report">
      <h2>Transition risks &amp; system impacts ({report.transition_risks.length})</h2>
      <ul>{report.transition_risks.map((r, i) => <li key={i}><strong>[{r.severity} / {r.code}]</strong> <code>{r.element_id}</code>: {r.message}</li>)}</ul>
    </section>}

    {report.manual_updates.length > 0 && <section class="panel report">
      <h2>Work instruction updates ({report.manual_updates.length})</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>To-Be ID</th><th>Name</th><th>Lane</th><th>Reason</th><th>As-Is Refs</th></tr></thead>
        <tbody>{report.manual_updates.map((m, i) => <tr key={i}>
          <td>{m.id}</td><td>{m.name}</td><td>{m.lane}</td><td>{m.reason}</td><td>{m.as_is_ids.join(', ') || '—'}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
  </div>;
}
