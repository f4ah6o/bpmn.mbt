import { useEffect, useRef, useState } from 'preact/hooks';
import type { ViewMatch, ViewSnapshot } from '../../dist/bindings/js.mjs';
import { createWebMCPTools, registerWebMCP, type WebMCPToolDefinition } from '../../dist/webmcp/index.mjs';

export function ComparisonRunner({before, after, change}: {
  before: ViewSnapshot; after: ViewSnapshot; change: (rows: ViewMatch[]) => void;
}) {
  const [enabled, enable] = useState(false);
  const [tools, setTools] = useState<WebMCPToolDefinition[]>([]);
  const [input, edit] = useState('{"matches":[],"dryRun":true}');
  const [output, report] = useState('');
  const table = useRef<ViewMatch[]>([]);
  const [selected, select] = useState('bpmn_get_view_matches');
  useEffect(() => {
    const options = {
      tools: ['bpmn_get_view_matches', 'bpmn_set_view_matches'],
      comparison: {
        get: () => ({before, after, matches: table.current}),
        setMatches(rows: ViewMatch[]) {
          table.current = rows;
          change(rows);
        },
      },
    };
    setTools(createWebMCPTools(options));
    if (!enabled) return;
    const registration = registerWebMCP(options);
    if (!registration.supported) report('WebMCP unavailable. Direct Runner is available.');
    registration.pending.catch(e => report(String(e)));
    return () => registration.dispose();
  }, [before, after, enabled, change]);
  async function run() {
    try {
      const tool = tools.find(t => t.baseName === selected)!;
      const result = await tool.execute(selected === 'bpmn_get_view_matches' ? {} : JSON.parse(input));
      report(JSON.stringify(result, null, 2));
    } catch (e) { report(String(e)); }
  }
  return <details>
    <summary>Task matches · Direct Runner</summary>
    <label><input type="checkbox" checked={enabled} onChange={() => enable(!enabled)}/> Enable comparison WebMCP</label>
    <select aria-label="Comparison tool" value={selected} onChange={e=>select(e.currentTarget.value)}>
      {tools.map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
    </select>
    {selected === 'bpmn_set_view_matches' && <>
      <p>Use before and after task IDs. Set dryRun to false to replace matches for this comparison only.</p>
      <textarea aria-label="Comparison input" value={input} onInput={e=>edit(e.currentTarget.value)}/>
    </>}
    <button onClick={run}>Run comparison tool</button>
    <pre style={{maxHeight:260,overflow:'auto'}}>{output}</pre>
  </details>;
}
