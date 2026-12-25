import { useMemo, useState, useEffect, useRef } from 'preact/hooks';
import { ComparisonRunner } from './comparison-runner';
import { bpmn, type ViewMatch, type XmlDocument } from '../../dist/bindings/js.mjs';

export function Profile({ active, change }: {active: boolean; change: (v:boolean)=>void}) {
  return <select aria-label="Display profile" value={active ? 'business-flow' : 'standard'}
    onChange={event => change(event.currentTarget.value === 'business-flow')}>
    <option value="standard">Standard</option>
    <option value="business-flow">Business Flow</option>
  </select>;
}

export function BusinessFlow({ doc }: {doc: XmlDocument}) {
  const [expanded, expand] = useState<string[]>([]);
  const [locale,localize]=useState<'en'|'ja'>('en');
  const [fontSize,resize]=useState(14);
  const [procedure,openProcedure]=useState('');
  const [trail,setTrail]=useState<string[]>([]);
  const [target, highlight] = useState('');
  const drawing = useRef<HTMLDivElement>(null);
  const [model, svg] = useMemo(() => {
    const options = { hidePlainMerges:true, locale, ...(locale==="ja" || fontSize!==14 ? {fontSize} : {}), expanded,scope:trail[trail.length-1],collapseProcedures:!trail.length };
    return [bpmn.formatView(doc, options), bpmn.renderView(doc, options)] as const;
  }, [doc.xml, expanded,trail,locale,fontSize]);
  const selectedProcedure=model.nodes.find(n=>n.id===procedure);
  const counts = model.counts;
  const groups = model.nodes.filter(n => n.members.length > 1);
  useEffect(() => {
    const resolved=bpmn.viewTarget(model,target);
    const id=resolved?.id;
    drawing.current?.querySelectorAll<SVGGElement>('g').forEach(g => {
      const selected = !!id && [g.dataset.node, g.dataset.lane, g.dataset.edge].includes(id);
      g.style.outline = selected ? '3px solid #d56300' : '';
    });
    if(drawing.current) bpmn.focusViewTarget(drawing.current,resolved);
  }, [model, target]);
  return <section class="panel flow-view">
    <label>Language <select aria-label="Language" value={locale} onChange={e=>localize(e.currentTarget.value==='ja'?'ja':'en')}><option value="en">English</option><option value="ja">日本語</option></select></label>
    <label>{locale==='ja'?'文字サイズ':'Font size'} <input type="range" min="10" max="24" value={fontSize} onInput={e=>resize(Number(e.currentTarget.value))}/> {fontSize}px</label>
    {selectedProcedure && <dialog ref={el=>{if(el&&!el.open)el.showModal()}} onClose={()=>openProcedure('')}>
      <button onClick={()=>openProcedure('')}>{locale==='ja'?'上位図へ戻る':'Back to parent'}</button>
      <ol style={{fontSize}}>{selectedProcedure.steps.map((step,i)=><li key={i}>{step}</li>)}</ol>
    </dialog>}
    <strong>Human {counts.human} · Automatic {counts.automatic}</strong>
    <p>Electronic {counts.electronic} · Paper {counts.paper} · Stores {counts.stores}</p>
    <div class="button-group">
      {!!trail.length && <button onClick={()=>setTrail(trail.slice(0,-1))}>Back to parent</button>}
      {groups.map(n => <button key={n.id} onClick={()=>expand([...expanded,n.id])}>Expand {n.name} ({n.members.length})</button>)}
      {!!expanded.length && <button onClick={()=>expand([])}>Collapse procedures</button>}
    </div>
    {model.diagnostics.map((d,i)=><button key={i} onClick={()=>highlight(d.element_id ?? '')}>{d.code} · {d.element_id} — {d.message}</button>)}
    {model.nodes.filter(n=>n.kind==='subProcess').map(n=><details key={n.id}><summary>{n.name} ({n.steps.length})</summary><button onClick={()=>setTrail([...trail,n.id])}>Open procedure</button><ul>{n.steps.map((name,i)=><li key={i}>{name}</li>)}</ul></details>)}
    <div ref={drawing} data-testid="business-flow" onClick={event=>{
      const id = (event.target as Element).closest('g[data-node]')?.getAttribute('data-node');
      if (id && (event.target as Element).closest('[data-procedure]')) {openProcedure(id);return;}
      if (id && model.nodes.some(n=>n.id===id && n.kind==='subProcess')) {
        const pos=model.nodes.filter(n=>n.kind==='subProcess').findIndex(n=>n.id===id);
        const item=drawing.current?.parentElement?.querySelectorAll('details')[pos];
        if(item) item.open=!item.open;
      }
      if (id && groups.some(n=>n.id===id)) expand([...expanded,id]);
    }} dangerouslySetInnerHTML={{__html:svg}}/>
  </section>;
}

const colors={removed:'#b12745',modified:'#945000',added:'#08764c'};
async function fileReference(xml:string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(xml));
  return Array.from(new Uint8Array(bytes), n=>n.toString(16).padStart(2,'0')).join('');
}

export function BusinessComparison({before,after}:{before:XmlDocument;after:XmlDocument}){
  const pairRoot=useRef<HTMLDivElement>(null);
  const route = bpmn.readComparisonLink(location.hash);
  const [zoom,setZoom]=useState(route?.zoom ?? 1);
  const [ids,setIds]=useState<string[]>([]);
  const [link,setLink]=useState('');
  const [copied,setCopied]=useState(false);
  useEffect(()=>{
    let active=true;
    Promise.all([fileReference(before.xml),fileReference(after.xml)])
      .then(values=>{if(active)setIds(values)}).catch(()=>{if(active)setIds([])});
    return ()=>{active=false};
  },[before.xml,after.xml]);
  useEffect(()=>{
    const root=pairRoot.current!;
    return bpmn.connectViewScroll(root,()=>Array.from(root.querySelectorAll('.flow-view')));
  },[]);
  const [align,setAlign]=useState(route?.align ?? true);
  const [highlight,setHighlight]=useState(route?.highlight ?? true);
  const [expanded,setExpanded]=useState(route?.expanded ?? false);
  const config={hidePlainMerges:true,collapseProcedures:!expanded};
  async function share() {
    const url=bpmn.comparisonLink(location.href,{primary:ids[0],secondary:ids[1],zoom,align,highlight,expanded});
    setLink(url);
    try {await navigator.clipboard.writeText(url);setCopied(true)} catch {setCopied(false)}
  }
  useEffect(()=>{setLink('');setCopied(false)},[zoom,align,highlight,expanded]);
  const snapshots=useMemo(()=>[bpmn.viewSnapshot(before,{hidePlainMerges:true}),bpmn.viewSnapshot(after,{hidePlainMerges:true})],[before,after]);
  const [matches,setMatches]=useState<ViewMatch[]>([]);
  const pair=useMemo(()=>bpmn.compareViews(before,after,{before:config,after:config,align,matches}),[before,after,align,expanded,matches]);
  const width=Math.max(pair.before.width,pair.after.width)+1;
  const height=Math.max(pair.before.height,pair.after.height);
  const drawings=useMemo(()=>[pair.before,pair.after].map((view,i)=>{
    const parsed=new DOMParser().parseFromString(bpmn.renderView(i?after:before,config),'image/svg+xml');
    const svg=parsed.documentElement;
    svg.setAttribute('viewBox',[-1,-1,width,height].join(' '));
    const nodes=new Map(view.nodes.map(n=>[n.id,n]));
    const edges=new Map(view.edges.map(e=>[e.id,e]));
    const label=(x:number,y:number,value:string,fill:string)=>{
      const text=parsed.createElementNS('http://www.w3.org/2000/svg','text');
      text.setAttribute('x',String(x)); text.setAttribute('y',String(y));
      text.setAttribute('fill',fill); text.setAttribute('font-weight','bold');
      text.textContent=value; return text;
    };
    svg.querySelectorAll('[data-lane] > rect:first-child').forEach(el=>el.setAttribute('height',String(height)));
    const first=svg.querySelector('[data-edge],[data-node]');
    if(align) pair.guides.forEach(({y},index)=>{
      const line=parsed.createElementNS('http://www.w3.org/2000/svg','path');
      line.setAttribute('d','M28 '+y+'H'+width);
      line.setAttribute('stroke','#655890'); line.setAttribute('stroke-dasharray','8 5');
      line.setAttribute('data-guide',String(index+1));
      svg.insertBefore(line,first);svg.insertBefore(label(6,y+4,String(index+1),'#655890'),first);
    });
    svg.querySelectorAll('[data-node]').forEach(g=>{
      const n=nodes.get(g.getAttribute('data-node')!)!;
      g.setAttribute('transform','translate('+n.x+' '+n.y+')');
      if(!highlight||!n.changes.length)return;
      const color=colors[n.changes[0]];
      g.setAttribute('data-change',n.changes.join(' '));
      g.querySelectorAll('path,rect').forEach(p=>{p.setAttribute('stroke',color);p.setAttribute('stroke-width','3')});
      g.append(label(10,17,n.changes.join(' / '),color));
    });
    svg.querySelectorAll('[data-edge]').forEach(g=>{
      const edge=edges.get(g.getAttribute('data-edge')!)!;
      const path=g.querySelector('polyline')!;
      path.setAttribute('points',edge.points.join(' '));
      if(highlight&&edge.change){path.setAttribute('stroke',colors[edge.change]);path.setAttribute('stroke-width','3')}
      const text=g.querySelector('text');
      if(text&&align)text.setAttribute('y',String(bpmn.mapViewY(pair.shifts[i],Number(text.getAttribute('y'))+5)-5));
    });
    return new XMLSerializer().serializeToString(svg);
  }),[pair,highlight]);
  const bridge=useRef<SVGSVGElement>(null);
  useEffect(()=>{
    const svg=bridge.current;
    if(!align||!svg)return;
    const panes=Array.from(svg.parentElement!.querySelectorAll('.flow-view'),viewport=>({
      viewport,drawing:viewport.querySelector('svg')!,guides:viewport.querySelectorAll('[data-guide]')
    }));
    return bpmn.connectViewGuides(svg,panes[0],panes[1]);
  },[drawings,align,zoom]);
  return <>
    <div class="button-group">
      <button disabled={ids.length!==2} onClick={share}>Copy comparison link</button>
      <button onClick={()=>setZoom(z=>bpmn.comparisonZoom(z,'out'))}>Zoom out both</button>
      <output>{Math.round(zoom*100)}%</output>
      <button onClick={()=>setZoom(z=>bpmn.comparisonZoom(z,'in'))}>Zoom in both</button>
      <button onClick={()=>setZoom(bpmn.comparisonZoom(zoom,'fit'))}>Fit both</button>
      <label><input type="checkbox" checked={highlight} onChange={()=>setHighlight(!highlight)}/> Highlight changes</label>
      <label><input type="checkbox" checked={align} onChange={()=>setAlign(!align)}/> Align rows and show guides</label>
      <label><input type="checkbox" checked={expanded} onChange={()=>setExpanded(!expanded)}/> Expand procedures</label>
    </div>
    {route && ids.length===2 && (route.primary!==ids[0] || route.secondary!==ids[1]) &&
      <p role="alert">The selected files or their order differ from the shared comparison.</p>}
    {link && <label>{copied?'Copied link':'Comparison link'}<input readOnly value={link} onFocus={e=>e.currentTarget.select()}/></label>}
    <ComparisonRunner before={snapshots[0]} after={snapshots[1]} change={setMatches}/>
    {pair.procedures.map((p,k)=><details key={k}><summary>Procedure {k+1} ({p.before.length} → {p.after.length})</summary>
      <div class="compare-files">{p.steps.map((steps,side)=><div key={side} style={{display:'grid',gridAutoRows:'minmax(32px, auto)'}}>
        {steps.map(step=><div key={step.id} style={{gridRow:1+(step.y-80)/146,color:step.status?colors[step.status]:undefined}}>
          {step.name} {step.status}</div>)}
      </div>)}</div></details>)}
    <details><summary>Changes ({pair.changes.length})</summary>
      {pair.changes.map((c,i)=><p key={i}><strong style={{color:colors[c.status]}}>{c.status}</strong> {c.category} · {c.before} → {c.after} {c.fields.join(', ')} {c.removed.length+c.added.length>0?' · connections changed':''}</p>)}
    </details>
    <div ref={pairRoot} class="compare-files" style={{position:"relative"}}>{[pair.before,pair.after].map((v,i)=><section key={i} class="flow-view panel">
      <div data-testid="business-flow" style={{width:zoom*100+"%",margin:"auto"}} dangerouslySetInnerHTML={{__html:drawings[i]}}/>
      <strong>Human {v.counts.human} · Automatic {v.counts.automatic}</strong>
      <p>Electronic {v.counts.electronic} · Paper {v.counts.paper} · Stores {v.counts.stores}</p>
      {v.diagnostics.map((d,j)=><p key={j}>{d.code} · {d.element_id} — {d.message}</p>)}
    </section>)}
      {align&&<svg ref={bridge} aria-hidden="true" data-guide-bridge="" stroke="#655890" stroke-dasharray="4 3"
        style={{position:"absolute",inset:0,width:"100%",height:"100%",pointerEvents:"none"}}/>}
    </div>
  </>;
}
