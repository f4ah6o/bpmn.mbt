import { useMemo, useState, useEffect, useRef } from 'preact/hooks';
import { bpmn, type XmlDocument } from '../../dist/bindings/js.mjs';

export function Profile({ active, change }: {active: boolean; change: (v:boolean)=>void}) {
  return <select aria-label="Display profile" value={active ? 'business-flow' : 'standard'}
    onChange={event => change(event.currentTarget.value === 'business-flow')}>
    <option value="standard">Standard</option>
    <option value="business-flow">Business Flow</option>
  </select>;
}

export function BusinessFlow({ doc }: {doc: XmlDocument}) {
  const [expanded, expand] = useState<string[]>([]);
  const [target, highlight] = useState('');
  const drawing = useRef<HTMLDivElement>(null);
  const [model, svg] = useMemo(() => {
    const options = { expanded };
    return [bpmn.formatView(doc, options), bpmn.renderView(doc, options)] as const;
  }, [doc.xml, expanded]);
  const counts = model.counts;
  const groups = model.nodes.filter(n => n.members.length > 1);
  useEffect(() => {
    const id = model.nodes.find(n=>n.members.includes(target))?.id ?? target;
    drawing.current?.querySelectorAll<SVGGElement>('g').forEach(g => {
      const selected = !!target && [g.dataset.node, g.dataset.lane, g.dataset.edge].includes(id);
      g.style.outline = selected ? '3px solid #d56300' : '';
      if (selected) g.scrollIntoView({block:'nearest'});
    });
  }, [model, target]);
  return <section class="panel flow-view">
    <strong>Human {counts.human} · Automatic {counts.automatic}</strong>
    <p>Electronic {counts.electronic} · Paper {counts.paper} · Stores {counts.stores}</p>
    <div class="button-group">
      {groups.map(n => <button key={n.id} onClick={()=>expand([...expanded,n.id])}>Expand {n.name} ({n.members.length})</button>)}
      {!!expanded.length && <button onClick={()=>expand([])}>Collapse procedures</button>}
    </div>
    {model.diagnostics.map((d,i)=><button key={i} onClick={()=>highlight(d.element_id ?? '')}>{d.code} · {d.element_id} — {d.message}</button>)}
    {model.nodes.filter(n=>n.kind==='subProcess').map(n=><details key={n.id}><summary>{n.name} ({n.steps.length})</summary><ul>{n.steps.map((name,i)=><li key={i}>{name}</li>)}</ul></details>)}
    <div ref={drawing} data-testid="business-flow" onClick={event=>{
      const id = (event.target as Element).closest('g[data-node]')?.getAttribute('data-node');
      if (id && model.nodes.some(n=>n.id===id && n.kind==='subProcess')) {
        const pos=model.nodes.filter(n=>n.kind==='subProcess').findIndex(n=>n.id===id);
        const item=drawing.current?.parentElement?.querySelectorAll('details')[pos];
        if(item) item.open=!item.open;
      }
      if (id && groups.some(n=>n.id===id)) expand([...expanded,id]);
    }} dangerouslySetInnerHTML={{__html:svg}}/>
  </section>;
}
