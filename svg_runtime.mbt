///|
/// M12 — Minimal, zero-dependency, root-scoped Interactive SVG Runtime.
/// Embedded inside `<script><![CDATA[ ... ]]></script>` only for `SvgMode::Interactive`.
/// Never included in `Static` or `Autoplay` modes.
/// Uses strictly DOM APIs (`createElementNS`, `setAttribute`, `textContent`) — no `eval`,
/// no `new Function`, no `innerHTML`, no network calls, no global namespace pollution.
fn embedded_interactive_runtime_js(instance_id : String) -> String {
  let id_lit = Json::string(instance_id).stringify()
  "(function(){\n" +
  "\"use strict\";\n" +
  "var NS=\"http://www.w3.org/2000/svg\";\n" +
  "var XLINK=\"http://www.w3.org/1999/xlink\";\n" +
  "var cs=document.currentScript;\n" +
  "var svg=(cs&&cs.closest&&cs.closest(\"svg\"))||document.querySelector('svg[data-bpmn-instance='+" + id_lit + "+']');\n" +
  "if(!svg||svg.__bpmnInit)return;\n" +
  "svg.__bpmnInit=true;\n" +
  "var metaEl=svg.querySelector(\"metadata.bpmn-mbt-data\");\n" +
  "if(!metaEl)return;\n" +
  "var data;\n" +
  "try{data=JSON.parse(metaEl.textContent||\"{}\");}catch(_){return;}\n" +
  "var prefReduced=!!(data.reducedMotion||(window.matchMedia&&window.matchMedia(\"(prefers-reduced-motion: reduce)\").matches));\n" +
  "var dur=prefReduced?1:(data.durationMs||350);\n" +
  "var nodes=new Map();\n" +
  "(data.nodes||[]).forEach(function(n){nodes.set(n.id,n);});\n" +
  "var edges=new Map();\n" +
  "(data.edges||[]).forEach(function(e){edges.set(e.id,e);});\n" +
  "var state={\n" +
  "  expanded:new Set(data.expanded||[]),\n" +
  "  collapsedLanes:new Set(data.collapsedLanes||[]),\n" +
  "  collapsedPools:new Set(data.collapsedPools||[]),\n" +
  "  focusedLanes:new Set(data.focusedLanes||[]),\n" +
  "  selectedId:null,\n" +
  "  docId:null,\n" +
  "  docPage:0,\n" +
  "  zoom:1,\n" +
  "  detailLevel:2,\n" +
  "  detailLock:false,\n" +
  "  vb:Object.assign({},data.viewport),\n" +
  "  origVb:Object.assign({},data.viewport),\n" +
  "  history:[Object.assign({},data.viewport)],\n" +
  "  breadcrumbs:[\"Process\"],\n" +
  "  playing:false,\n" +
  "  playIdx:0,\n" +
  "  playSpeed:data.speed||1,\n" +
  "  playTimer:null,\n" +
  "  tourPlaying:false,\n" +
  "  tourIdx:0,\n" +
  "  tourTimer:null,\n" +
  "  diffPhase:\"after\",\n" +
  "  diffOnly:false,\n" +
  "  diffIdx:0,\n" +
  "  rafId:0,\n" +
  "  gatewayOpen:null,\n" +
  "  activeBranch:null\n" +
  "};\n" +
  "function el(tag,attrs,text){\n" +
  "  var e=document.createElementNS(NS,tag);\n" +
  "  if(attrs)for(var k in attrs)if(attrs[k]!=null)e.setAttribute(k,String(attrs[k]));\n" +
  "  if(text!=null)e.textContent=String(text);\n" +
  "  return e;\n" +
  "}\n" +
  "function clear(node){while(node&&node.firstChild)node.removeChild(node.firstChild);}\n" +
  "function clamp(v,lo,hi){return Math.max(lo,Math.min(hi,v));}\n" +
  "function ease(t){return t<0.5?2*t*t:1-Math.pow(-2*t+2,2)/2;}\n" +
  "function safeUrl(u){\n" +
  "  if(!u||typeof u!==\"string\")return false;\n" +
  "  var s=u.trim().toLowerCase();\n" +
  "  if(s.startsWith(\"javascript:\")||s.startsWith(\"data:\")||s.startsWith(\"vbscript:\")||s.startsWith(\"file:\"))return false;\n" +
  "  return s.startsWith(\"https://\")||s.startsWith(\"http://\")||s.startsWith(\"mailto:\")||s.startsWith(\"#\")||s.startsWith(\"/\")||s.startsWith(\"./\")||s.startsWith(\"../\");\n" +
  "}\n" +
  "function setViewBox(v){\n" +
  "  state.vb={x:v.x,y:v.y,width:Math.max(40,v.width),height:Math.max(40,v.height)};\n" +
  "  svg.setAttribute(\"viewBox\",[state.vb.x.toFixed(1),state.vb.y.toFixed(1),state.vb.width.toFixed(1),state.vb.height.toFixed(1)].join(\" \"));\n" +
  "  state.zoom=state.origVb.width/state.vb.width;\n" +
  "  if(data.semanticZoom&&!state.detailLock)updateSemanticZoom();\n" +
  "  updateHud();\n" +
  "}\n" +
  "function animateViewBox(target,ms){\n" +
  "  if(state.rafId){cancelAnimationFrame(state.rafId);state.rafId=0;}\n" +
  "  var d=prefReduced?1:(ms||dur);\n" +
  "  var start=Object.assign({},state.vb);\n" +
  "  var t0=performance.now();\n" +
  "  function step(now){\n" +
  "    var p=clamp((now-t0)/d,0,1),k=ease(p);\n" +
  "    setViewBox({\n" +
  "      x:start.x+(target.x-start.x)*k,\n" +
  "      y:start.y+(target.y-start.y)*k,\n" +
  "      width:start.width+(target.width-start.width)*k,\n" +
  "      height:start.height+(target.height-start.height)*k\n" +
  "    });\n" +
  "    if(p<1)state.rafId=requestAnimationFrame(step);\n" +
  "    else state.rafId=0;\n" +
  "  }\n" +
  "  state.rafId=requestAnimationFrame(step);\n" +
  "}\n" +
  "function updateSemanticZoom(){\n" +
  "  var th=data.zoomThresholds||[0.35,0.7,1.25,1.8];\n" +
  "  var h=0.06,z=state.zoom,cur=state.detailLevel,next=cur;\n" +
  "  if(z<th[0]-(cur===0?-h:h))next=0;\n" +
  "  else if(z<th[1]-(cur<=1?-h:h))next=1;\n" +
  "  else if(z<th[2]-(cur<=2?-h:h))next=2;\n" +
  "  else if(z<th[3]-(cur<=3?-h:h))next=3;\n" +
  "  else next=4;\n" +
  "  if(next!==cur){\n" +
  "    state.detailLevel=next;\n" +
  "    svg.setAttribute(\"data-detail-level\",String(next));\n" +
  "    applyVisibility();\n" +
  "  }\n" +
  "}\n" +
  "function ptOnBounds(b,t){\n" +
  "  var cx=b.x+b.width/2,cy=b.y+b.height/2,dx=t.x-cx,dy=t.y-cy;\n" +
  "  if(Math.abs(dx)*b.height>=Math.abs(dy)*b.width){\n" +
  "    return dx>=0?{x:b.x+b.width,y:cy}:{x:b.x,y:cy};\n" +
  "  }\n" +
  "  return dy>=0?{x:cx,y:b.y+b.height}:{x:cx,y:b.y};\n" +
  "}\n" +
  "function ortho(s,e){\n" +
  "  if(Math.abs(s.x-e.x)<1||Math.abs(s.y-e.y)<1)return [s,e];\n" +
  "  var mx=(s.x+e.x)/2;\n" +
  "  return [s,{x:mx,y:s.y},{x:mx,y:e.y},e];\n" +
  "}\n" +
  "function computeLayout(){\n" +
  "  var hiddenBy=new Map();\n" +
  "  var curBounds=new Map();\n" +
  "  nodes.forEach(function(n){\n" +
  "    var isSub=n.kind===\"subprocess\"||n.bpmnType===\"bpmn:SubProcess\"||n.bpmnType===\"bpmn:Transaction\";\n" +
  "    if(isSub){\n" +
  "      var exp=state.expanded.has(n.id);\n" +
  "      curBounds.set(n.id,Object.assign({},exp?n.expandedBounds:n.collapsedBounds));\n" +
  "      if(!exp){\n" +
  "        var q=(n.children||[]).slice();\n" +
  "        while(q.length){\n" +
  "          var cid=q.shift();\n" +
  "          if(!hiddenBy.has(cid)){\n" +
  "            hiddenBy.set(cid,n.id);\n" +
  "            var cn=nodes.get(cid);\n" +
  "            if(cn&&cn.children)cn.children.forEach(function(g){q.push(g);});\n" +
  "          }\n" +
  "        }\n" +
  "      }\n" +
  "    }else{\n" +
  "      curBounds.set(n.id,Object.assign({},n.expandedBounds));\n" +
  "    }\n" +
  "  });\n" +
  "  var yShift=0;\n" +
  "  (data.nodes||[]).forEach(function(n){\n" +
  "    var isCP=n.kind===\"pool\"&&n.poolWithProcess&&state.collapsedPools.has(n.id);\n" +
  "    var isCL=n.kind===\"lane\"&&state.collapsedLanes.has(n.id);\n" +
  "    var b=curBounds.get(n.id);\n" +
  "    if(isCP||isCL){\n" +
  "      var origH=b.height;\n" +
  "      curBounds.set(n.id,{x:b.x,y:b.y-yShift,width:b.width,height:36});\n" +
  "      (data.nodes||[]).forEach(function(ch){\n" +
  "        if(ch.id===n.id)return;\n" +
  "        var belongs=isCL?(ch.laneId===n.id):(ch.poolId===n.id);\n" +
  "        if(belongs)hiddenBy.set(ch.id,n.id);\n" +
  "      });\n" +
  "      if(origH>36)yShift+=(origH-36);\n" +
  "    }else if(yShift>0&&!hiddenBy.has(n.id)){\n" +
  "      curBounds.set(n.id,{x:b.x,y:b.y-yShift,width:b.width,height:b.height});\n" +
  "    }\n" +
  "  });\n" +
  "  nodes.forEach(function(n){\n" +
  "    if(n.attachedTo&&curBounds.has(n.attachedTo)){\n" +
  "      var hb=curBounds.get(n.attachedTo),bb=curBounds.get(n.id);\n" +
  "      var cx=clamp(bb.x,hb.x-bb.width/2,hb.x+hb.width-bb.width/2);\n" +
  "      curBounds.set(n.id,{x:cx,y:hb.y+hb.height-bb.height/2,width:bb.width,height:bb.height});\n" +
  "    }\n" +
  "  });\n" +
  "  return {hiddenBy:hiddenBy,curBounds:curBounds};\n" +
  "}\n" +
  "function applyVisibility(){\n" +
  "  var layout=computeLayout();\n" +
  "  var hiddenBy=layout.hiddenBy,curBounds=layout.curBounds;\n" +
  "  var hasFocus=state.focusedLanes.size>0;\n" +
  "  nodes.forEach(function(n){\n" +
  "    var g=svg.querySelector('g[data-bpmn-id=\"'+CSS.escape(n.id)+'\"]');\n" +
  "    if(!g)return;\n" +
  "    var hidden=hiddenBy.has(n.id);\n" +
  "    if(data.semanticZoom&&!hidden&&n.detailLevel>state.detailLevel&&!state.expanded.has(n.parentScope||\"\")){\n" +
  "      hidden=true;\n" +
  "    }\n" +
  "    if(state.diffOnly&&n.diffKind===\"unchanged\"&&n.kind!==\"pool\"&&n.kind!==\"lane\"){\n" +
  "      g.style.opacity=\"0.15\";\n" +
  "    }else{\n" +
  "      var dimmed=false;\n" +
  "      if(hasFocus&&n.kind!==\"pool\"){\n" +
  "        var inF=state.focusedLanes.has(n.id)||state.focusedLanes.has(n.laneId||\"\")||state.focusedLanes.has(n.poolId||\"\");\n" +
  "        dimmed=!inF;\n" +
  "      }\n" +
  "      if(state.activeBranch&&!state.activeBranch.nodes.has(n.id)&&n.kind!==\"pool\"&&n.kind!==\"lane\"){\n" +
  "        dimmed=true;\n" +
  "      }\n" +
  "      g.style.opacity=hidden?\"0\":(dimmed?\"0.22\":\"1\");\n" +
  "    }\n" +
  "    g.style.display=hidden?\"none\":\"\";\n" +
  "    var b=curBounds.get(n.id),ob=n.expandedBounds;\n" +
  "    var frame=g.querySelector(\".bpmn-frame\");\n" +
  "    if(frame&&b){\n" +
  "      if(frame.tagName===\"rect\"){\n" +
  "        frame.setAttribute(\"x\",b.x);\n" +
  "        frame.setAttribute(\"y\",b.y);\n" +
  "        frame.setAttribute(\"width\",b.width);\n" +
  "        frame.setAttribute(\"height\",b.height);\n" +
  "      }\n" +
  "      var dx=b.x-ob.x,dy=b.y-ob.y;\n" +
  "      if(frame.tagName!==\"rect\"&&(Math.abs(dx)>0.5||Math.abs(dy)>0.5)){\n" +
  "        g.setAttribute(\"transform\",\"translate(\"+dx.toFixed(1)+\",\"+dy.toFixed(1)+\")\");\n" +
  "      }else if(frame.tagName!==\"rect\"){\n" +
  "        g.removeAttribute(\"transform\");\n" +
  "      }\n" +
  "    }\n" +
  "    var tgl=g.querySelector(\".bpmn-toggle\");\n" +
  "    if(tgl){\n" +
  "      var isSub=n.kind===\"subprocess\"||n.bpmnType===\"bpmn:SubProcess\"||n.bpmnType===\"bpmn:Transaction\";\n" +
  "      var isExp=isSub?state.expanded.has(n.id):!(state.collapsedLanes.has(n.id)||state.collapsedPools.has(n.id));\n" +
  "      tgl.setAttribute(\"aria-expanded\",isExp?\"true\":\"false\");\n" +
  "      var sym=tgl.querySelector(\"text\");\n" +
  "      if(sym)sym.textContent=isExp?\"\\u2212\":\"+\";\n" +
  "    }\n" +
  "    var badge=g.querySelector(\".bpmn-count-badge\");\n" +
  "    if(badge){\n" +
  "      var isSub2=n.kind===\"subprocess\"||n.bpmnType===\"bpmn:SubProcess\"||n.bpmnType===\"bpmn:Transaction\";\n" +
  "      var isCol=isSub2?!state.expanded.has(n.id):(state.collapsedLanes.has(n.id)||state.collapsedPools.has(n.id));\n" +
  "      badge.style.display=isCol?\"\":\"none\";\n" +
  "    }\n" +
  "  });\n" +
  "  edges.forEach(function(e){\n" +
  "    var g=svg.querySelector('g[data-bpmn-edge=\"'+CSS.escape(e.id)+'\"]');\n" +
  "    if(!g)return;\n" +
  "    var sp=hiddenBy.get(e.sourceId||\"\"),tp=hiddenBy.get(e.targetId||\"\");\n" +
  "    if(sp&&tp&&sp===tp){\n" +
  "      g.style.display=\"none\";\n" +
  "      return;\n" +
  "    }\n" +
  "    g.style.display=\"\";\n" +
  "    var effS=sp||e.sourceId,effT=tp||e.targetId;\n" +
  "    var line=g.querySelector(\"polyline,path.bpmn-edge-path\");\n" +
  "    if(line&&(sp||tp||state.collapsedLanes.size>0||state.collapsedPools.size>0)){\n" +
  "      var sb=curBounds.get(effS),tb=curBounds.get(effT);\n" +
  "      if(sb&&tb){\n" +
  "        var pts=ortho(ptOnBounds(sb,{x:tb.x+tb.width/2,y:tb.y+tb.height/2}),ptOnBounds(tb,{x:sb.x+sb.width/2,y:sb.y+sb.height/2}));\n" +
  "        var pstr=pts.map(function(p){return p.x.toFixed(1)+\",\"+p.y.toFixed(1);}).join(\" \");\n" +
  "        if(line.tagName===\"polyline\")line.setAttribute(\"points\",pstr);\n" +
  "      }\n" +
  "    }else if(line&&e.points&&line.tagName===\"polyline\"){\n" +
  "      line.setAttribute(\"points\",e.points.map(function(p){return p.x.toFixed(1)+\",\"+p.y.toFixed(1);}).join(\" \"));\n" +
  "    }\n" +
  "    var dimE=false;\n" +
  "    if(state.activeBranch&&!state.activeBranch.edges.has(e.id))dimE=true;\n" +
  "    if(hasFocus){\n" +
  "      var sn=nodes.get(e.sourceId||\"\"),tn=nodes.get(e.targetId||\"\");\n" +
  "      var sf=sn&&(state.focusedLanes.has(sn.laneId||\"\")||state.focusedLanes.has(sn.id));\n" +
  "      var tf=tn&&(state.focusedLanes.has(tn.laneId||\"\")||state.focusedLanes.has(tn.id));\n" +
  "      if(!sf&&!tf)dimE=true;\n" +
  "    }\n" +
  "    g.style.opacity=dimE?\"0.18\":\"1\";\n" +
  "  });\n" +
  "}\n" +
  "function toggleNode(id){\n" +
  "  var n=nodes.get(id);\n" +
  "  if(!n)return;\n" +
  "  var isSub=n.kind===\"subprocess\"||n.bpmnType===\"bpmn:SubProcess\"||n.bpmnType===\"bpmn:Transaction\";\n" +
  "  if(isSub){\n" +
  "    if(state.expanded.has(id))state.expanded.delete(id);\n" +
  "    else state.expanded.add(id);\n" +
  "  }else if(n.kind===\"lane\"){\n" +
  "    if(state.collapsedLanes.has(id))state.collapsedLanes.delete(id);\n" +
  "    else state.collapsedLanes.add(id);\n" +
  "  }else if(n.kind===\"pool\"&&n.poolWithProcess){\n" +
  "    if(state.collapsedPools.has(id))state.collapsedPools.delete(id);\n" +
  "    else state.collapsedPools.add(id);\n" +
  "  }\n" +
  "  applyVisibility();\n" +
  "}\n" +
  "function expandAll(){\n" +
  "  nodes.forEach(function(n){\n" +
  "    if(n.kind===\"subprocess\"||n.bpmnType===\"bpmn:SubProcess\"||n.bpmnType===\"bpmn:Transaction\")state.expanded.add(n.id);\n" +
  "  });\n" +
  "  state.collapsedLanes.clear();\n" +
  "  state.collapsedPools.clear();\n" +
  "  applyVisibility();\n" +
  "}\n" +
  "function collapseAll(){\n" +
  "  state.expanded.clear();\n" +
  "  applyVisibility();\n" +
  "}\n" +
  "function wrapLines(text,maxChars){\n" +
  "  var lines=[],paras=String(text||\"\").split(\"\\n\");\n" +
  "  paras.forEach(function(p){\n" +
  "    var cur=\"\",w=0;\n" +
  "    for(var i=0;i<p.length;i++){\n" +
  "      var ch=p[i],cw=ch.charCodeAt(0)>255?2:1;\n" +
  "      if(w+cw>maxChars&&cur.length>0){lines.push(cur);cur=ch;w=cw;}\n" +
  "      else{cur+=ch;w+=cw;}\n" +
  "    }\n" +
  "    if(cur.length>0)lines.push(cur);\n" +
  "  });\n" +
  "  return lines;\n" +
  "}\n" +
  "var overlayLayer=svg.querySelector(\".bpmn-overlay-layer\")||svg.appendChild(el(\"g\",{\"class\":\"bpmn-overlay-layer\"}));\n" +
  "var tokenLayer=svg.querySelector(\".bpmn-token-layer\")||svg.appendChild(el(\"g\",{\"class\":\"bpmn-token-layer\"}));\n" +
  "var hudLayer=svg.querySelector(\".bpmn-hud-layer\")||svg.appendChild(el(\"g\",{\"class\":\"bpmn-hud-layer\"}));\n" +
  "function closeOverlays(){state.docId=null;state.gatewayOpen=null;clear(overlayLayer);}\n" +
  "function showDocPanel(id){\n" +
  "  var n=nodes.get(id);\n" +
  "  if(!n)return;\n" +
  "  state.docId=id;\n" +
  "  state.selectedId=id;\n" +
  "  clear(overlayLayer);\n" +
  "  var pw=Math.min(340,state.vb.width*0.42),ph=Math.min(360,state.vb.height*0.84);\n" +
  "  var px=state.vb.x+state.vb.width-pw-12,py=state.vb.y+44;\n" +
  "  var panel=el(\"g\",{\"class\":\"bpmn-doc-panel\",\"data-doc-target\":id,\"role\":\"dialog\",\"aria-label\":n.label||n.id});\n" +
  "  panel.appendChild(el(\"rect\",{x:px,y:py,width:pw,height:ph,rx:8,fill:\"#ffffff\",stroke:\"#1e3a5f\",\"stroke-width\":1.5,opacity:\"0.98\"}));\n" +
  "  panel.appendChild(el(\"rect\",{x:px,y:py,width:pw,height:34,rx:8,fill:\"#1e3a5f\"}));\n" +
  "  panel.appendChild(el(\"text\",{x:px+12,y:py+22,fill:\"#ffffff\",\"font-weight\":\"700\",\"font-size\":13},((n.label||n.id)+\"\").slice(0,28)));\n" +
  "  var closeBtn=el(\"g\",{\"class\":\"bpmn-btn\",tabindex:\"0\",role:\"button\",\"aria-label\":\"Close\",style:\"cursor:pointer\"});\n" +
  "  closeBtn.appendChild(el(\"rect\",{x:px+pw-30,y:py+5,width:24,height:24,rx:4,fill:\"#334155\"}));\n" +
  "  closeBtn.appendChild(el(\"text\",{x:px+pw-18,y:py+21,fill:\"#ffffff\",\"text-anchor\":\"middle\",\"font-size\":13},\"\\u00d7\"));\n" +
  "  closeBtn.addEventListener(\"click\",function(ev){ev.stopPropagation();closeOverlays();});\n" +
  "  panel.appendChild(closeBtn);\n" +
  "  var rows=[];\n" +
  "  rows.push(\"ID: \"+n.id+\" (\"+n.bpmnType.replace(\"bpmn:\",\"\")+\")\");\n" +
  "  if(n.meta&&n.meta.department)rows.push(\"Department: \"+n.meta.department);\n" +
  "  if(n.meta&&n.meta.assignee)rows.push(\"Assignee: \"+n.meta.assignee);\n" +
  "  if(n.meta&&n.meta.documentation)wrapLines(n.meta.documentation,36).forEach(function(l){rows.push(l);});\n" +
  "  if(n.meta&&n.meta.procedures&&n.meta.procedures.length){\n" +
  "    rows.push(\"--- Procedures ---\");\n" +
  "    n.meta.procedures.forEach(function(s,idx){wrapLines((idx+1)+\". \"+s,36).forEach(function(l){rows.push(l);});});\n" +
  "  }\n" +
  "  if(n.meta&&n.meta.inputs&&n.meta.inputs.length)rows.push(\"Inputs: \"+n.meta.inputs.join(\", \"));\n" +
  "  if(n.meta&&n.meta.outputs&&n.meta.outputs.length)rows.push(\"Outputs: \"+n.meta.outputs.join(\", \"));\n" +
  "  if(n.meta&&n.meta.systems&&n.meta.systems.length)rows.push(\"Systems: \"+n.meta.systems.join(\", \"));\n" +
  "  if(n.meta&&n.meta.forms&&n.meta.forms.length)rows.push(\"Forms: \"+n.meta.forms.join(\", \"));\n" +
  "  if(n.meta&&n.meta.notes&&n.meta.notes.length)n.meta.notes.forEach(function(nt){wrapLines(\"Note: \"+nt,36).forEach(function(l){rows.push(l);});});\n" +
  "  var perPage=Math.max(6,Math.floor((ph-100)/16));\n" +
  "  var maxPage=Math.max(0,Math.ceil(rows.length/perPage)-1);\n" +
  "  state.docPage=clamp(state.docPage,0,maxPage);\n" +
  "  var slice=rows.slice(state.docPage*perPage,(state.docPage+1)*perPage);\n" +
  "  var ty=py+52;\n" +
  "  slice.forEach(function(line){\n" +
  "    panel.appendChild(el(\"text\",{x:px+12,y:ty,fill:\"#1e293b\",\"font-size\":11},line));\n" +
  "    ty+=16;\n" +
  "  });\n" +
  "  if(n.meta&&n.meta.links&&n.meta.links.length){\n" +
  "    ty+=4;\n" +
  "    n.meta.links.forEach(function(lnk){\n" +
  "      if(!safeUrl(lnk.href))return;\n" +
  "      var a=el(\"a\",{href:lnk.href,target:\"_blank\",rel:\"noopener noreferrer\"});\n" +
  "      a.setAttributeNS(XLINK,\"xlink:href\",lnk.href);\n" +
  "      a.appendChild(el(\"text\",{x:px+12,y:ty,fill:\"#2563eb\",\"text-decoration\":\"underline\",\"font-size\":11},\"\\u2197 \"+(lnk.label||lnk.href)));\n" +
  "      panel.appendChild(a);\n" +
  "      ty+=16;\n" +
  "    });\n" +
  "  }\n" +
  "  if(maxPage>0){\n" +
  "    var prevB=el(\"g\",{style:\"cursor:pointer\"});\n" +
  "    prevB.appendChild(el(\"rect\",{x:px+12,y:py+ph-28,width:54,height:20,rx:4,fill:\"#e2e8f0\"}));\n" +
  "    prevB.appendChild(el(\"text\",{x:px+39,y:py+ph-14,fill:\"#1e293b\",\"text-anchor\":\"middle\",\"font-size\":10},\"Prev\"));\n" +
  "    prevB.addEventListener(\"click\",function(ev){ev.stopPropagation();state.docPage=Math.max(0,state.docPage-1);showDocPanel(id);});\n" +
  "    panel.appendChild(prevB);\n" +
  "    var nextB=el(\"g\",{style:\"cursor:pointer\"});\n" +
  "    nextB.appendChild(el(\"rect\",{x:px+74,y:py+ph-28,width:54,height:20,rx:4,fill:\"#e2e8f0\"}));\n" +
  "    nextB.appendChild(el(\"text\",{x:px+101,y:py+ph-14,fill:\"#1e293b\",\"text-anchor\":\"middle\",\"font-size\":10},\"Next\"));\n" +
  "    nextB.addEventListener(\"click\",function(ev){ev.stopPropagation();state.docPage=Math.min(maxPage,state.docPage+1);showDocPanel(id);});\n" +
  "    panel.appendChild(nextB);\n" +
  "  }\n" +
  "  overlayLayer.appendChild(panel);\n" +
  "}\n" +
  "function highlightBranch(gatewayId,flowId){\n" +
  "  var bNodes=new Set([gatewayId]),bEdges=new Set([flowId]);\n" +
  "  var edge=edges.get(flowId);\n" +
  "  if(edge&&edge.targetId){\n" +
  "    var q=[edge.targetId];\n" +
  "    while(q.length){\n" +
  "      var cur=q.shift();\n" +
  "      if(bNodes.has(cur))continue;\n" +
  "      bNodes.add(cur);\n" +
  "      edges.forEach(function(e){\n" +
  "        if(e.sourceId===cur&&!bEdges.has(e.id)){\n" +
  "          bEdges.add(e.id);\n" +
  "          if(e.targetId)q.push(e.targetId);\n" +
  "        }\n" +
  "      });\n" +
  "    }\n" +
  "  }\n" +
  "  state.activeBranch={gatewayId:gatewayId,flowId:flowId,nodes:bNodes,edges:bEdges};\n" +
  "  applyVisibility();\n" +
  "}\n" +
  "function showGatewayPicker(gwId){\n" +
  "  var branches=(data.branches||[]).filter(function(b){return b.gatewayId===gwId;});\n" +
  "  if(!branches.length)return;\n" +
  "  clear(overlayLayer);\n" +
  "  state.gatewayOpen=gwId;\n" +
  "  var gw=nodes.get(gwId);\n" +
  "  var px=gw.expandedBounds.x+gw.expandedBounds.width+8,py=gw.expandedBounds.y;\n" +
  "  var box=el(\"g\",{\"class\":\"bpmn-branch-picker\"});\n" +
  "  box.appendChild(el(\"rect\",{x:px,y:py,width:200,height:36+branches.length*26,rx:6,fill:\"#ffffff\",stroke:\"#2563eb\",\"stroke-width\":1.5}));\n" +
  "  box.appendChild(el(\"text\",{x:px+10,y:py+18,fill:\"#1e3a5f\",\"font-weight\":\"700\",\"font-size\":11},\"Select branch\"));\n" +
  "  branches.forEach(function(br,i){\n" +
  "    var row=el(\"g\",{style:\"cursor:pointer\"});\n" +
  "    row.appendChild(el(\"rect\",{x:px+8,y:py+26+i*24,width:184,height:20,rx:4,fill:\"#eff6ff\"}));\n" +
  "    row.appendChild(el(\"text\",{x:px+14,y:py+40+i*24,fill:\"#1d4ed8\",\"font-size\":10},(br.label||br.conditionExpr||br.flowId).slice(0,26)));\n" +
  "    row.addEventListener(\"click\",function(ev){ev.stopPropagation();highlightBranch(gwId,br.flowId);closeOverlays();});\n" +
  "    box.appendChild(row);\n" +
  "  });\n" +
  "  overlayLayer.appendChild(box);\n" +
  "}\n" +
  "function renderPlaybackStep(idx){\n" +
  "  var steps=(data.playback&&data.playback.steps)||[];\n" +
  "  clear(tokenLayer);\n" +
  "  svg.querySelectorAll(\"[data-play-state]\").forEach(function(n){n.removeAttribute(\"data-play-state\");});\n" +
  "  if(!steps.length)return;\n" +
  "  state.playIdx=clamp(idx,0,steps.length-1);\n" +
  "  var st=steps[state.playIdx];\n" +
  "  (st.completedNodes||[]).forEach(function(id){\n" +
  "    var g=svg.querySelector('g[data-bpmn-id=\"'+CSS.escape(id)+'\"]');\n" +
  "    if(g)g.setAttribute(\"data-play-state\",\"completed\");\n" +
  "  });\n" +
  "  (st.waitingNodes||[]).forEach(function(id){\n" +
  "    var g=svg.querySelector('g[data-bpmn-id=\"'+CSS.escape(id)+'\"]');\n" +
  "    if(g)g.setAttribute(\"data-play-state\",\"waiting\");\n" +
  "  });\n" +
  "  (st.activeNodes||[]).forEach(function(id){\n" +
  "    var g=svg.querySelector('g[data-bpmn-id=\"'+CSS.escape(id)+'\"]');\n" +
  "    if(g)g.setAttribute(\"data-play-state\",\"active\");\n" +
  "    var n=nodes.get(id);\n" +
  "    if(n){\n" +
  "      var cx=n.expandedBounds.x+n.expandedBounds.width/2,cy=n.expandedBounds.y+n.expandedBounds.height/2;\n" +
  "      tokenLayer.appendChild(el(\"circle\",{cx:cx,cy:cy,r:7,fill:\"#2563eb\",stroke:\"#ffffff\",\"stroke-width\":2,\"class\":\"bpmn-token\"}));\n" +
  "    }\n" +
  "  });\n" +
  "  updateHud();\n" +
  "}\n" +
  "function stopPlayback(){state.playing=false;if(state.playTimer){clearInterval(state.playTimer);state.playTimer=null;}updateHud();}\n" +
  "function togglePlayback(){\n" +
  "  var steps=(data.playback&&data.playback.steps)||[];\n" +
  "  if(!steps.length)return;\n" +
  "  if(state.playing){stopPlayback();return;}\n" +
  "  state.playing=true;\n" +
  "  if(state.playIdx>=steps.length-1)state.playIdx=0;\n" +
  "  renderPlaybackStep(state.playIdx);\n" +
  "  state.playTimer=setInterval(function(){\n" +
  "    if(state.playIdx+1<steps.length){renderPlaybackStep(state.playIdx+1);}\n" +
  "    else if(data.repeat){renderPlaybackStep(0);}\n" +
  "    else{stopPlayback();}\n" +
  "  },Math.max(150,Math.round(700/state.playSpeed)));\n" +
  "  updateHud();\n" +
  "}\n" +
  "function runTourStep(idx){\n" +
  "  var steps=data.tourSteps||[];\n" +
  "  if(!steps.length)return;\n" +
  "  state.tourIdx=clamp(idx,0,steps.length-1);\n" +
  "  var s=steps[state.tourIdx];\n" +
  "  if(s.action===\"fit\")animateViewBox(state.origVb,s.durationMs);\n" +
  "  else if(s.action===\"focus\"&&s.target){state.focusedLanes=new Set([s.target]);applyVisibility();}\n" +
  "  else if(s.action===\"unfocus\"){state.focusedLanes.clear();applyVisibility();}\n" +
  "  else if(s.action===\"expand\"&&s.target){state.expanded.add(s.target);applyVisibility();}\n" +
  "  else if(s.action===\"collapse\"&&s.target){state.expanded.delete(s.target);applyVisibility();}\n" +
  "  else if(s.action===\"show-documentation\"&&s.target){showDocPanel(s.target);}\n" +
  "  else if(s.action===\"hide-documentation\"){closeOverlays();}\n" +
  "  else if(s.action===\"zoom\"&&s.target&&nodes.has(s.target)){\n" +
  "    var b=nodes.get(s.target).expandedBounds;\n" +
  "    animateViewBox({x:b.x-40,y:b.y-40,width:b.width+80,height:b.height+80},s.durationMs);\n" +
  "  }\n" +
  "  updateHud();\n" +
  "}\n" +
  "function updateHud(){\n" +
  "  clear(hudLayer);\n" +
  "  var x0=state.vb.x+8,y0=state.vb.y+8;\n" +
  "  var scale=state.vb.width/Math.max(1,state.origVb.width);\n" +
  "  var bar=el(\"g\",{\"class\":\"bpmn-toolbar\",transform:\"translate(\"+x0.toFixed(1)+\",\"+y0.toFixed(1)+\") scale(\"+scale.toFixed(4)+\")\"});\n" +
  "  var bx=0;\n" +
  "  function addBtn(label,aria,fn,active){\n" +
  "    var w=Math.max(28,label.length*7+14);\n" +
  "    var b=el(\"g\",{\"class\":\"bpmn-hud-btn\",tabindex:\"0\",role:\"button\",\"aria-label\":aria,style:\"cursor:pointer\"});\n" +
  "    b.appendChild(el(\"rect\",{x:bx,y:0,width:w,height:24,rx:5,fill:active?\"#2563eb\":\"#f8fafc\",stroke:\"#94a3b8\",\"stroke-width\":1}));\n" +
  "    b.appendChild(el(\"text\",{x:bx+w/2,y:16,fill:active?\"#ffffff\":\"#0f172a\",\"text-anchor\":\"middle\",\"font-size\":11,\"font-weight\":\"600\"},label));\n" +
  "    b.addEventListener(\"click\",function(ev){ev.stopPropagation();fn();});\n" +
  "    b.addEventListener(\"keydown\",function(ev){if(ev.key===\"Enter\"||ev.key===\" \"){ev.preventDefault();fn();}});\n" +
  "    bar.appendChild(b);\n" +
  "    bx+=w+5;\n" +
  "  }\n" +
  "  addBtn(\"+\",\"Zoom in\",function(){animateViewBox({x:state.vb.x+state.vb.width*0.1,y:state.vb.y+state.vb.height*0.1,width:state.vb.width*0.8,height:state.vb.height*0.8},220);});\n" +
  "  addBtn(\"\\u2212\",\"Zoom out\",function(){animateViewBox({x:state.vb.x-state.vb.width*0.125,y:state.vb.y-state.vb.height*0.125,width:state.vb.width*1.25,height:state.vb.height*1.25},220);});\n" +
  "  addBtn(\"Fit\",\"Reset view\",function(){state.focusedLanes.clear();state.activeBranch=null;applyVisibility();animateViewBox(state.origVb,260);});\n" +
  "  addBtn(\"Expand\",\"Expand all\",expandAll);\n" +
  "  addBtn(\"Collapse\",\"Collapse all\",collapseAll);\n" +
  "  if(data.playback&&data.playback.steps&&data.playback.steps.length){\n" +
  "    addBtn(state.playing?\"Pause\":\"Play\",\"Toggle playback\",togglePlayback,state.playing);\n" +
  "    addBtn(\"Step\",\"Next step\",function(){stopPlayback();renderPlaybackStep((state.playIdx+1)%data.playback.steps.length);});\n" +
  "  }\n" +
  "  if(data.semanticZoom){\n" +
  "    addBtn(\"L\"+state.detailLevel+(state.detailLock?\"*\":\"\"),\"Toggle detail lock\",function(){state.detailLock=!state.detailLock;updateHud();},state.detailLock);\n" +
  "  }\n" +
  "  if(data.tourSteps&&data.tourSteps.length){\n" +
  "    addBtn(\"Tour \"+(state.tourIdx+1)+\"/\"+data.tourSteps.length,\"Next tour step\",function(){runTourStep((state.tourIdx+1)%data.tourSteps.length);});\n" +
  "  }\n" +
  "  hudLayer.appendChild(bar);\n" +
  "}\n" +
  "svg.addEventListener(\"click\",function(ev){\n" +
  "  var tgl=ev.target.closest&&ev.target.closest(\".bpmn-toggle\");\n" +
  "  if(tgl){\n" +
  "    ev.stopPropagation();\n" +
  "    var tid=tgl.getAttribute(\"data-toggle-id\");\n" +
  "    if(tid)toggleNode(tid);\n" +
  "    return;\n" +
  "  }\n" +
  "  var nodeG=ev.target.closest&&ev.target.closest(\"g[data-bpmn-id]\");\n" +
  "  if(nodeG){\n" +
  "    var id=nodeG.getAttribute(\"data-bpmn-id\");\n" +
  "    var n=nodes.get(id);\n" +
  "    if(!n)return;\n" +
  "    if(n.kind===\"gateway\"&&(data.branches||[]).some(function(b){return b.gatewayId===id;})){\n" +
  "      showGatewayPicker(id);\n" +
  "    }else if(n.kind===\"lane\"){\n" +
  "      if(state.focusedLanes.has(id))state.focusedLanes.delete(id);\n" +
  "      else{state.focusedLanes.clear();state.focusedLanes.add(id);}\n" +
  "      applyVisibility();\n" +
  "    }else if(data.includeDocumentation){\n" +
  "      state.docPage=0;\n" +
  "      showDocPanel(id);\n" +
  "    }\n" +
  "    return;\n" +
  "  }\n" +
  "  closeOverlays();\n" +
  "});\n" +
  "svg.addEventListener(\"wheel\",function(ev){\n" +
  "  if(!ev.ctrlKey&&!data.semanticZoom)return;\n" +
  "  ev.preventDefault();\n" +
  "  var rect=svg.getBoundingClientRect();\n" +
  "  var rx=(ev.clientX-rect.left)/Math.max(1,rect.width);\n" +
  "  var ry=(ev.clientY-rect.top)/Math.max(1,rect.height);\n" +
  "  var factor=ev.deltaY>0?1.15:0.87;\n" +
  "  var nw=clamp(state.vb.width*factor,state.origVb.width*0.18,state.origVb.width*4);\n" +
  "  var nh=clamp(state.vb.height*factor,state.origVb.height*0.18,state.origVb.height*4);\n" +
  "  var nx=state.vb.x+(state.vb.width-nw)*rx;\n" +
  "  var ny=state.vb.y+(state.vb.height-nh)*ry;\n" +
  "  setViewBox({x:nx,y:ny,width:nw,height:nh});\n" +
  "},{passive:false});\n" +
  "var drag=null;\n" +
  "svg.addEventListener(\"pointerdown\",function(ev){\n" +
  "  if(ev.target.closest&&ev.target.closest(\".bpmn-hud-btn,.bpmn-toggle,.bpmn-doc-panel,.bpmn-branch-picker\"))return;\n" +
  "  drag={x:ev.clientX,y:ev.clientY,vb:Object.assign({},state.vb)};\n" +
  "});\n" +
  "svg.addEventListener(\"pointermove\",function(ev){\n" +
  "  if(!drag)return;\n" +
  "  var rect=svg.getBoundingClientRect();\n" +
  "  var dx=(ev.clientX-drag.x)*(drag.vb.width/Math.max(1,rect.width));\n" +
  "  var dy=(ev.clientY-drag.y)*(drag.vb.height/Math.max(1,rect.height));\n" +
  "  if(Math.abs(dx)>2||Math.abs(dy)>2)setViewBox({x:drag.vb.x-dx,y:drag.vb.y-dy,width:drag.vb.width,height:drag.vb.height});\n" +
  "});\n" +
  "svg.addEventListener(\"pointerup\",function(){drag=null;});\n" +
  "svg.addEventListener(\"keydown\",function(ev){\n" +
  "  if(ev.key===\"Escape\")closeOverlays();\n" +
  "  else if(ev.key===\"0\")animateViewBox(state.origVb,240);\n" +
  "  else if(ev.key===\"+\"||ev.key===\"=\")animateViewBox({x:state.vb.x+state.vb.width*0.1,y:state.vb.y+state.vb.height*0.1,width:state.vb.width*0.8,height:state.vb.height*0.8},200);\n" +
  "  else if(ev.key===\"-\")animateViewBox({x:state.vb.x-state.vb.width*0.125,y:state.vb.y-state.vb.height*0.125,width:state.vb.width*1.25,height:state.vb.height*1.25},200);\n" +
  "});\n" +
  "applyVisibility();\n" +
  "updateHud();\n" +
  "})();"
}
