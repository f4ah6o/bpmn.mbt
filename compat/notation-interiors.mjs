// A second depiction, painted with Canvas primitives from the semantic XML
// and BPMN DI. It shares neither the renderer's paths nor its pixel baselines.
// OMG BPMN 2.0.2 §12.3.2, Tables 12.8, 12.18–20 and 12.33:
// https://www.omg.org/spec/BPMN/2.0.2/PDF . Dimensions and tolerances below
// apply only to this gallery. The specification does not mandate those pixels.
export async function compareInteriors({ xml, svg, regions }) {
  const parse = text => new DOMParser().parseFromString(text, 'application/xml');
  const model = parse(xml);
  const ids = new Map([...model.querySelectorAll('[id]')].map(e => [e.id, e]));
  const yes = (node, key) => ['1','true'].includes(node.getAttribute(key));
  const artwork = parse(svg).documentElement;
  const [left, top, width, height] = artwork.getAttribute('viewBox').split(/[ ,]+/).map(Number);
  const scale = 3;
  const canvas = (w, h) => {
    const node = document.createElement('canvas');
    node.width = Math.ceil(w * scale);
    node.height = Math.ceil(h * scale);
    const ctx = node.getContext('2d', { willReadFrequently: true });
    ctx.scale(scale, scale);
    ctx.fillStyle = 'white';
    ctx.fillRect(0,0,w,h);
    ctx.fillStyle = ctx.strokeStyle = '#344c63';
    ctx.lineJoin = 'round';
    return ctx;
  };
  const actual = canvas(width,height);
  const reference = canvas(width,height);
  // Only the observed side consumes the SVG. Include the whole sheet so
  // neighboring elements cannot be hidden by isolating individual groups.
  artwork.setAttribute('width', width * scale);
  artwork.setAttribute('height', height * scale);
  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(artwork));
  await image.decode();
  actual.drawImage(image,0,0,width,height);

  function paint(ctx, x, y, draw) {
    ctx.save();
    ctx.translate(x,y);
    draw(ctx);
    ctx.restore();
  }
  function line(c, ...points) {
    c.beginPath();
    c.moveTo(...points[0]);
    for (const point of points.slice(1)) c.lineTo(...point);
    c.stroke();
  }
  // Draw the global task pictograms in their own frames, without a body or
  // border. In particular a generic global task has no plus or type icon.
  function task(c, kind) {
    if (kind === 'globalUserTask') {
      c.beginPath();
      c.ellipse(0,-4.5,4,4.5,0,0,2*Math.PI);
      c.stroke();
      c.beginPath();
      c.arc(0,-5,3.7,Math.PI,2*Math.PI);
      c.fill();
      line(c,[-2,-1],[-2,1],[-7,4],[-8,9],[8,9],[7,4],[2,1],[2,-1]);
      for (const x of [-5,5]) line(c,[x,5],[x,9]);
      line(c,[-2,1],[0,4],[2,1]);
    } else if (kind === 'globalBusinessRuleTask') {
      c.strokeRect(-9,-7,18,14);
      c.save();
      c.globalAlpha = .35;
      c.fillRect(-9,-7,18,4);
      c.restore();
      for (const y of [-3,2]) line(c,[-9,y],[9,y]);
      line(c,[-3,-3],[-3,7]);
    } else if (kind === 'globalScriptTask') {
      // Scroll with two rolled ends and three written lines.
      c.beginPath();
      c.moveTo(-8,8);
      c.bezierCurveTo(-4,5,-8,-8,-4,-8);
      c.lineTo(8,-8);
      c.bezierCurveTo(4,-5,8,8,4,8);
      c.closePath();
      c.stroke();
      line(c,[7,-8],[10,-7],[10,-5],[7,-5]);
      line(c,[-8,8],[-10,5],[2,5],[4,8]);
      for (const y of [-4,-1,2]) line(c,[-3,y],[4,y]);
    } else if (kind === 'globalManualTask') {
      // Cuff, thumb and four fingers of the hand.
      c.strokeRect(-10,-3,3,8);
      line(c,[-7,-3],[0,-9],[-1,-5],[9,-5]);
      for (const [i,x] of [9,8,7,5].entries()) {
        const y = i*3-5;
        line(c,[x,y],[x+1,y+1.5],[x,y+3],[i===3 ? -2 : 2,y+3]);
      }
      line(c,[-2,7],[-7,5]);
    }
  }
  function marker(c, kind) {
    if (kind === 'collapsed') {
      c.strokeRect(-6,-6,12,12);
      line(c,[-4,0],[4,0]);
      line(c,[0,-4],[0,4]);
    } else if (kind === 'loop') {
      c.beginPath();
      c.arc(0,0,5,.7,Math.PI-.7,true);
      c.stroke();
      line(c,[-6,0],[-4,3],[-1,1]);
    } else if (kind === 'compensation') {
      for (const x of [-7,0]) line(c,[x,0],[x+7,-5],[x+7,5],[x,0]);
    } else if (kind === 'parallel' || kind === 'sequential') {
      if (kind === 'sequential') c.rotate(Math.PI/2);
      for (const x of [-4,0,4]) line(c,[x,-5],[x,5]);
    } else throw Error('Unknown footer symbol ' + kind);
  }
  function envelope(c, reply) {
    if (reply) c.fillRect(-9,-6,18,12);
    c.strokeRect(-9,-6,18,12);
    if (reply) c.strokeStyle = 'white';
    line(c,[-9,-6],[0,1],[9,-6]);
  }

  // Compare both directions for each individual icon. A border or a dense
  // neighbor cannot compensate for the loss of a smaller symbol. Dark pixels
  // measure strokes; the lighter gray band and rule header are checked apart.
  function mask(ctx, [x,y,w,h]) {
    const pixels = ctx.getImageData(x*scale,y*scale,w*scale,h*scale).data;
    const points = [];
    for (let i=1; i<pixels.length; i+=4) if (pixels[i]<170) points.push((i-1)/4);
    return points;
  }
  function coverage(from, to, width, height, tolerance) {
    if (!from.length || !to.length) return Number(from.length === to.length);
    const hit = new Uint8Array(width*height);
    const radius = Math.ceil(tolerance*scale);
    for (const p of to) {
      const x = p%width, y = Math.floor(p/width);
      for (let dy=-radius;dy<=radius;dy++) for (let dx=-radius;dx<=radius;dx++) {
        if (dx*dx+dy*dy <= (tolerance*scale)**2 && x+dx>=0 && x+dx<width && y+dy>=0 && y+dy<height)
          hit[p+dy*width+dx] = 1;
      }
    }
    return from.reduce((sum,p) => sum+hit[p],0)/from.length;
  }
  function compare(ctx, box, tolerance) {
    const expected = mask(reference,box), observed = mask(ctx,box);
    const dims = [box[2]*scale,box[3]*scale,tolerance];
    const recall = coverage(expected,observed,...dims);
    const precision = coverage(observed,expected,...dims);
    const largest = Math.max(expected.length, observed.length);
    const balance = largest ? Math.min(expected.length,observed.length)/largest : 1;
    // At least 95% of both masks must be accounted for, with a 15%
    // area allowance for stroke weight. An empty slot must stay empty.
    const pass = expected.length === 0 ? observed.length === 0
      : recall >= .95 && precision >= .95 && balance >= .85;
    return { expected:expected.length, observed:observed.length, recall, precision, balance, pass };
  }

  const rows = [];
  const crops = [];
  const specimens = new Set(regions.map(r => r.id));
  for (const di of model.querySelectorAll('[bpmnElement]')) {
    const id = di.getAttribute('bpmnElement');
    if (!specimens.has(id)) continue;
    const element = ids.get(id);
    const band = di.getAttribute('participantBandKind');
    if (!band && element?.localName !== 'callActivity') continue;
    const box = di.firstElementChild;
    const x = +box.getAttribute('x')-left, y = +box.getAttribute('y')-top;
    const w = +box.getAttribute('width'), h = +box.getAttribute('height');
    const cx = x+w/2, cy = y+h/2;
    const row = { id, parts: [], failures: [], controls: [] };
    rows.push(row);
    crops.push(band ? [x-4,y-30,w+40,h+60] : [x-4,y-4,w+8,h+8]);
    // Replace only the area under test. The semantic XML, reference
    // painter and thresholds are identical in positive and negative trials.
    function trial(name, area, measure, mutation, replacement) {
      const metric = measure();
      row.parts.push({name,area,...metric});
      if (!metric.pass) row.failures.push(name);
      const [u,v,b,d] = area;
      const saved = actual.getImageData(u*scale,v*scale,b*scale,d*scale);
      paint(actual,u,v,c => {
        c.beginPath();
        c.rect(0,0,b,d);
        c.clip();
        c.save();
        c.fillStyle = 'white';
        c.fillRect(0,0,b,d);
        c.restore();
        paint(c,b/2,d/2,replacement);
      });
      const changed = measure();
      actual.putImageData(saved,u*scale,v*scale);
      row.controls.push({ name, mutation, rejected:!changed.pass });
    }
    function part(name, area, tolerance, mutation, replacement = () => {}) {
      trial(name,area,() => compare(actual,area,tolerance),mutation,replacement);
    }
    function tone(name, area, expected) {
      const [u,v,b,d] = area;
      trial(name,area,() => {
        const pixels = actual.getImageData(u*scale,v*scale,b*scale,d*scale).data;
        let count = 0;
        for (let i=1; i<pixels.length; i+=4) {
          if (expected === 'white' ? pixels[i]>243 : pixels[i]>=178 && pixels[i]<231) count++;
        }
        const fraction = count/(pixels.length/4);
        return { fraction, expected, pass:fraction >= .95 };
      }, 'invert shading', c => {
        c.fillStyle = expected === 'white' ? '#ccc' : 'white';
        c.fillRect(-b/2,-d/2,b,d);
      });
    }

    if (band) {
      const [side] = band.split('_');
      const reply = band.endsWith('non_initiating');
      const visible = yes(di,'isMessageVisible');
      Object.assign(row,{ kind:side, band, visible, table:'12.33' });
      paint(reference,x,y,c => {
        c.fillStyle = reply ? '#ccc' : 'white';
        c.beginPath();
        c.roundRect(0,0,w,h,side === 'top' ? [8,8,0,0] : side === 'bottom' ? [0,0,8,8] : 0);
        c.fill();
        c.stroke();
      });
      tone('participant shading',[x+5,y+4,w-10,h-8],reply ? 'gray' : 'white');
      const horizontal = side === 'middle';
      const sign = side === 'top' ? -1 : 1;
      const ax = horizontal ? x+w : cx, ay = horizontal ? cy : cy + sign*h/2;
      const ex = horizontal ? ax+24 : ax, ey = horizontal ? ay : ay + sign*20;
      if (visible) {
        paint(reference,ax,ay,c => { c.setLineDash([3,3]); line(c,[0,0],[ex-ax,ey-ay]); });
        paint(reference,ex,ey,c => {
          c.save(); c.fillStyle='white'; c.fillRect(-9,-6,18,12); c.restore();
          envelope(c,reply);
        });
      }
      const leader = horizontal ? [ax+2,ay-2,12,4] : [ax-2,Math.min(ay,ey)+ (sign===1 ? 2 : 7),4,11];
      part('leader',leader,.65,visible ? 'remove leader' : 'add leader',c => {
        if (!visible) {
          if (horizontal) line(c,[-5,0],[5,0]);
          else line(c,[0,-5],[0,5]);
        }
      });
      part('envelope',[ex-10,ey-7,20,14],.65,visible ? 'invert polarity' : 'add envelope',c => envelope(c,!reply));
      continue;
    }
    const ref = element.getAttribute('calledElement')?.split(':').pop();
    const target = ids.get(ref);
    const kind = !ref ? 'unspecifiedCall' : !target ? 'externalCall'
      : target.localName === 'process' ? 'processCall' : target.localName;
    const expanded = yes(di,'isExpanded');
    const process = kind === 'processCall' || kind === 'externalCall';
    const table = kind === 'externalCall' ? 'renderer fallback' : process ? expanded ? '12.20' : '12.19' : '12.18';
    Object.assign(row,{ kind, expanded, table });
    paint(reference,x,y,c => {
      // Context for the review image. The border does not enter the masks.
      c.lineWidth = 3;
      c.beginPath();
      c.roundRect(0,0,w,h,8);
      c.stroke();
    });
    paint(reference,x+16,y+16,c => task(c,kind));
    part('task pictogram',[x+4,y+4,24,24],1.5,'change task type',c => task(c,kind==='globalScriptTask' ? 'globalUserTask' : 'globalScriptTask'));
    if (kind === 'globalBusinessRuleTask') tone('table header',[x+9,y+10,14,2],'gray');
    const marks = [];
    const multi = element.querySelector('multiInstanceLoopCharacteristics');
    if (multi) marks.push(yes(multi,'isSequential') ? 'sequential' : 'parallel');
    if (element.querySelector('standardLoopCharacteristics')) marks.push('loop');
    if (yes(element,'isForCompensation')) marks.push('compensation');
    if (process && !expanded) marks.push('collapsed');
    row.marks = marks;
    const footer = y+h-10;
    marks.forEach((name,i) => {
      const mx = cx + (i-(marks.length-1)/2)*16;
      paint(reference,mx,footer,c => marker(c,name));
      const multiInstance = ['parallel','sequential'].includes(name);
      part(name,[mx-8,footer-8,16,16],.8,multiInstance ? 'rotate bars' : 'erase marker',c => {
        if (multiInstance) marker(c,name==='parallel' ? 'sequential' : 'parallel');
      });
    });
    // Also reject stray interior ink (e.g. a spurious plus in a global task).
    part('footer',[x+8,footer-8,w-16,16],.8,marks.length ? 'remove footer' : 'add plus',c => {
      if (!marks.length) marker(c,'collapsed');
    });
    part('body',[x+4,y+28,w-8,h-47],.8,'stray marker',c => marker(c,'collapsed'));
  }
  if (!rows.length) return {rows};
  // Compact side-by-side review sheets, including empty icon slots. Use only
  // the selected regions; the original gallery contains unrelated shapes.
  const columns = rows.length > 15 ? 2 : 1;
  const perColumn = Math.ceil(rows.length/columns);
  const review = document.createElement('canvas');
  review.width = columns * 620;
  review.height = 44 + perColumn * 136;
  const out = review.getContext('2d');
  out.fillStyle = 'white';
  out.fillRect(0,0,review.width,review.height);
  out.font = 'bold 16px sans-serif';
  out.fillStyle = '#23364c';
  for (let i=0; i<columns; ++i) {
    out.fillText('Specimen', i*620+16,28);
    out.fillText('Reference', i*620+230,28);
    out.fillText('Rendered', i*620+445,28);
  }
  rows.forEach((row,i) => {
    const left = Math.floor(i/perColumn)*620;
    const top = 44 + (i%perColumn)*136;
    const [x,y,w,h] = crops[i];
    out.fillStyle = '#e6ebf1';
    out.fillRect(left+12,top,596,1);
    out.fillStyle = '#23364c';
    out.font = 'bold 15px sans-serif';
    out.fillText(row.id, left+16, top+34);
    out.font = '14px sans-serif';
    out.fillText(row.band ?? row.kind, left+16, top+57);
    out.fillText(row.table, left+16, top+79);
    if (row.expanded !== undefined && !row.kind.startsWith('global')) {
      out.fillText('isExpanded = ' + row.expanded, left+16, top+101);
    }
    const ratio = Math.min(204/w,125/h);
    for (const [column,ctx] of [reference,actual].entries()) {
      out.drawImage(ctx.canvas,x*scale,y*scale,w*scale,h*scale,
        left+266+column*214-w*ratio/2,top+68-h*ratio/2,w*ratio,h*ratio);
    }
  });
  return { rows, comparison: review.toDataURL().split(',')[1] };
}
