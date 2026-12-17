// A second, test-only rendering of the 27 gallery regions not imported by
// bpmn-js. Source: OMG BPMN 2.0.2 §§7, 9, 11 and 12, especially Tables
// 12.27–34, https://www.omg.org/spec/BPMN/2.0.2/PDF . The symbols and band
// semantics are normative. Sizes, spacing and pen widths are our choices.
// No library output, recorded screenshot or internal renderer is consulted
// to construct the reference. Only the supplied XML and case table are read.
export async function referenceComparison({ xml, cases, observed }) {
  const model = new DOMParser().parseFromString(xml, 'application/xml');
  function renderReference(entry) {
    const {id, family, loop, collapsed} = entry;
    const element = model.getElementById(id);
    const di = model.querySelector('[bpmnElement="' + id + '"]');
    if (!di || element?.localName !== family) throw Error('Unexpected reference element ' + id);
    const attr = (el, key) => Number(el.getAttribute(key));
    const bounds = di.getElementsByTagNameNS('*','Bounds')[0];
    const edge = family === 'conversationLink';
    const waypoints = [...di.getElementsByTagNameNS('*','waypoint')];
    const x = attr(bounds || waypoints[0], 'x');
    const y = attr(bounds || waypoints[0], 'y');
    const w = edge ? attr(waypoints[1], 'x') - x : attr(bounds, 'width');
    const h = edge ? 0 : attr(bounds, 'height');
    const call = family === 'callConversation' || family === 'callChoreography';
    const cx = w/2, cy = h/2;
    const bold = call ? 3 : 1.5;
    let surface = '', markerY = h-10;
    const markers = [];
    const probes = [];
    const inspect = [];
    const addProbe = (name, x, y, w, h) => probes.push({name, x, y, w, h});
    const path = d => `<path d="${d}"/>`;
    const collection = '<path d="M-4,-5v10 M0,-5v10 M4,-5v10"/>';
    switch (family) {
      case 'choreographyTask':
      case 'subChoreography':
      case 'callChoreography': {
        const band = model.querySelector('[choreographyActivityShape="' + di.id + '"]');
        if (band?.getAttribute('participantBandKind') !== 'bottom_non_initiating') throw Error('Expected bottom non-initiator');
        const top = attr(band.getElementsByTagNameNS('*','Bounds')[0], 'y') - y;
        const expanded = di.getAttribute('isExpanded') === 'true';
        if (loop !== element.getAttribute('loopType') || collapsed !== (family !== 'choreographyTask' && !expanded)) {
          throw Error('Reference table differs from input: ' + id);
        }
        surface = `<rect width="${w}" height="${h}" rx="9" stroke-width="${bold}"/>
          <path d="M0,${top} h${w} v${h-top-9} q0,9 -9,9 H9 Q0,${h} 0,${h-9} Z" fill="#ccc"/>`;
        markerY = top - 10;
        if (loop === 'Standard') markers.push(path('M4,3 A5.2,5.2 0 1 0 -4,3 M-5,-1 L-4,3 L0,2'));
        if (loop === 'MultiInstanceParallel') markers.push(collection);
        if (loop === 'MultiInstanceSequential') markers.push('<g transform="rotate(90)">' + collection + '</g>');
        inspect.push({ name: 'non-initiating band shading', x:cx, y:(top+h)/2, measure:'shade' });
        addProbe('participant separator', 12, top-2, w-24, 5);
        addProbe('marker strip', cx-19, markerY-7, 38, 15);
        break;
      }
      case 'dataObject': {
        const fold = Math.round(w * 0.27);
        surface = path(`M0,0 H${w-fold} l${fold},${fold} V${h} H0 Z M${w-fold},0 v${fold} h${fold}`);
        if (element.getAttribute('isCollection') === 'true') markers.push(collection);
        addProbe('fold', w-15, 2, 13, 13);
        addProbe('collection', cx-7, markerY-7, 14, 14);
        break;
      }
      case 'conversation':
      case 'subConversation':
      case 'callConversation':
        surface = `<polygon stroke-width="${bold}" points="0,${cy} ${w/4},0 ${3*w/4},0 ${w},${cy} ${3*w/4},${h} ${w/4},${h}"/>`;
        addProbe('conversation expansion', cx-9, markerY-7, 18, 15);
        break;
      case 'message':
        surface = `<rect width="${w}" height="${h}"/>` + path(`M0,0 L${cx},${cy} L${w},0`);
        addProbe('envelope flap', 4, 3, w-8, cy);
        break;
      case 'conversationLink':
        if (waypoints.length !== 2 || y !== attr(waypoints[1], 'y')) throw Error('Expected a horizontal link');
        surface = path(`M0,-2 H${w} M0,2 H${w}`);
        addProbe('white space between strokes', 4, -0.5, w-8, 1);
        break;
      default: throw Error('Unknown reference family ' + family);
    }
    if (collapsed) markers.push('<rect x="-6" y="-6" width="12" height="12"/>' + path('M-4,0 H4 M0,-4 V4'));
    markers.forEach((glyph,i) => {
      const center = cx + (i - (markers.length-1)/2) * 16;
      surface += `<g transform="translate(${center} ${markerY})">${glyph}</g>`;
      addProbe('symbol ' + (i+1), center-7, markerY-7, 14, 15);
    });
    if (['choreographyTask', 'subChoreography', 'callChoreography',
      'conversation', 'subConversation', 'callConversation'].includes(family)) {
      inspect.push({ name: 'call border', x:cx, y:0, measure:'heavy' });
    }
    return { id, x, y, w, h, surface, probes, inspect };
  }

  const sources = cases.map(renderReference);
  const reference = '<svg xmlns="http://www.w3.org/2000/svg" fill="none" stroke="black" stroke-width="1.25">' +
    sources.map(s => `<g transform="translate(${s.x} ${s.y})">${s.surface}</g>`).join('') + '</svg>';
  const scale = 2;
  const padding = 6;
  const left = Math.min(...sources.map(s => s.x)) - padding;
  const top = Math.min(...sources.map(s => s.y)) - padding;
  const width = Math.max(...sources.map(s => s.x+s.w)) + padding - left;
  const height = Math.max(...sources.map(s => s.y+s.h)) + padding - top;
  async function raster(source) {
    const root = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
    root.querySelectorAll('text').forEach(node => node.remove());
    root.setAttribute('viewBox', [left, top, width, height].join(' '));
    root.setAttribute('width', width*scale);
    root.setAttribute('height', height*scale);
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(root));
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width*scale;
    canvas.height = height*scale;
    const ctx = canvas.getContext('2d', {willReadFrequently:true});
    ctx.fillStyle = 'white';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0);
    return ctx;
  }
  const [expected, actual] = await Promise.all([raster(reference), raster(observed)]);
  function ink(ctx, s, area) {
    const {data} = ctx.getImageData((s.x-left+area.x)*scale, (s.y-top+area.y)*scale, area.w*scale, area.h*scale);
    const points = [];
    for(let i=0;i<data.length;i+=4) if (data[i]<165) points.push(i/4);
    return points;
  }
  function coverage(from, to, w, h, radius) {
    if (!from.length || !to.length) return Number(from.length === to.length);
    const match = new Uint8Array(w*h);
    for (const point of to) {
      const x = point%w, y = Math.floor(point/w);
      for (let dy=-radius; dy<=radius; dy++) for (let dx=-radius; dx<=radius; dx++) {
        if (dx*dx+dy*dy <= radius*radius && x+dx>=0 && y+dy>=0 && x+dx<w && y+dy<h) match[point+dy*w+dx]=1;
      }
    }
    return from.reduce((sum,p)=>sum+match[p],0)/from.length;
  }
  // Ink proximity alone cannot distinguish a thin line from a thick line
  // or a pale participant band from a white one. Measure those separately.
  function feature(ctx, s, probe) {
    if (probe.measure === 'heavy') {
      const inkPixels = ink(ctx, s, {x:probe.x-6, y:probe.y-4, w:12, h:8});
      return inkPixels.length / (12*scale*scale) > 2.25;
    }
    const value = ctx.getImageData((s.x-left+probe.x)*scale, (s.y-top+probe.y)*scale, 1, 1).data[0];
    return value > 165 && value < 240;
  }
  const features = sources.flatMap(s => s.inspect.map(probe => ({
    id:s.id, name:probe.name,
    expected:feature(expected, s, probe), actual:feature(actual, s, probe)
  })));
  const scores = [];
  for (const s of sources) {
    const areas = [{name:'body', x:-4,y:-4,w:s.w+8,h:s.h+8}, ...s.probes];
    for (const area of areas) {
      const a = ink(expected,s,area), b = ink(actual,s,area);
      const args = [area.w*scale, area.h*scale, area.name.startsWith('symbol') ? 2 : 4];
      scores.push({id:s.id, name:area.name, expected:a.length, actual:b.length,
        recall:coverage(a,b,...args), precision:coverage(b,a,...args)});
    }
  }
  return {features, reference:reference.replace('<svg ', `<svg viewBox="${left} ${top} ${width} ${height}" `), scores};
}
