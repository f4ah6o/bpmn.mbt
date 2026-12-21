import { useMemo, useState } from 'preact/hooks';
import { bpmn } from '../../dist/bindings/js.mjs';
import type { AnimationKind, Document, SvgMode, SvgOptions } from '../../dist/bindings/api.mjs';

export function SvgExportDialog({
  doc,
  filename,
  onClose,
}: {
  doc: Document;
  filename: string;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<SvgMode>('interactive');
  const [kind, setKind] = useState<AnimationKind>('process-playback');
  const [includeDocumentation, setIncludeDocumentation] = useState(true);
  const [includeLinks, setIncludeLinks] = useState(true);
  const [includePlayback, setIncludePlayback] = useState(true);
  const [semanticZoom, setSemanticZoom] = useState(true);
  const [duration, setDuration] = useState(350);
  const [repeat, setRepeat] = useState(true);
  const [expandDepth, setExpandDepth] = useState<string>('');

  const options = useMemo<SvgOptions>(() => {
    const parsedDepth = expandDepth.trim() === '' ? undefined : Number(expandDepth);
    return {
      mode,
      animation: { kind, duration, repeat },
      includeDocumentation,
      includeLinks,
      includePlayback,
      semanticZoom,
      expandDepth: Number.isFinite(parsedDepth) ? parsedDepth : undefined,
    };
  }, [mode, kind, includeDocumentation, includeLinks, includePlayback, semanticZoom, duration, repeat, expandDepth]);

  const previewSvg = useMemo(() => {
    try {
      return bpmn.renderSvgWithOptions(doc, options);
    } catch (err) {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 80"><text x="12" y="40" fill="#dc2626">${String(err)}</text></svg>`;
    }
  }, [doc, options]);

  const handleDownload = () => {
    const suffix = mode === 'static' ? '' : `.${mode}`;
    const url = URL.createObjectURL(new Blob([previewSvg], { type: 'image/svg+xml' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${filename}${suffix}.svg`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div
      role="dialog"
      aria-label="Export SVG options"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15,23,42,0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
      }}
      onClick={onClose}
    >
      <div
        class="panel"
        style={{
          width: 'min(920px, 94vw)',
          maxHeight: '90vh',
          overflow: 'auto',
          background: '#fff',
          padding: '16px',
          borderRadius: '10px',
          display: 'grid',
          gap: '12px',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>Export Animated / Interactive SVG</h3>
          <button type="button" onClick={onClose} aria-label="Close export dialog">×</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
          <label>
            Mode
            <select value={mode} onChange={(e) => setMode(e.currentTarget.value as SvgMode)}>
              <option value="static">Static SVG</option>
              <option value="autoplay">Autoplay SVG (No JS)</option>
              <option value="interactive">Interactive SVG (Single File)</option>
            </select>
          </label>
          <label>
            Animation Kind
            <select value={kind} onChange={(e) => setKind(e.currentTarget.value as AnimationKind)}>
              <option value="expand-collapse">Expand / Collapse</option>
              <option value="process-playback">Process Playback</option>
              <option value="path-highlight">Conditional Path</option>
              <option value="semantic-zoom">Semantic Zoom</option>
              <option value="guided-tour">Guided Tour</option>
            </select>
          </label>
          <label>
            Duration (ms)
            <input type="number" min={50} max={5000} step={50} value={duration} onInput={(e) => setDuration(Number(e.currentTarget.value) || 350)} />
          </label>
          <label>
            Initial Expansion Depth
            <input type="number" min={0} max={5} placeholder="Auto" value={expandDepth} onInput={(e) => setExpandDepth(e.currentTarget.value)} />
          </label>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px' }}>
          <label><input type="checkbox" checked={includeDocumentation} onChange={(e) => setIncludeDocumentation(e.currentTarget.checked)} /> Include Documentation</label>
          <label><input type="checkbox" checked={includeLinks} onChange={(e) => setIncludeLinks(e.currentTarget.checked)} /> Include Links</label>
          <label><input type="checkbox" checked={includePlayback} onChange={(e) => setIncludePlayback(e.currentTarget.checked)} /> Include Playback</label>
          <label><input type="checkbox" checked={semanticZoom} onChange={(e) => setSemanticZoom(e.currentTarget.checked)} /> Include Semantic Zoom</label>
          <label><input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.currentTarget.checked)} /> Repeat</label>
        </div>

        <div
          style={{
            border: '1px solid #cbd5e1',
            borderRadius: '8px',
            padding: '8px',
            maxHeight: '420px',
            overflow: 'auto',
            background: '#f8fafc',
          }}
          dangerouslySetInnerHTML={{ __html: previewSvg }}
        />

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '12px', color: '#475569' }}>
            Size: {(previewSvg.length / 1024).toFixed(1)} KB ({mode})
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" onClick={onClose}>Cancel</button>
            <button type="button" onClick={handleDownload}>Download SVG ↓</button>
          </div>
        </div>
      </div>
    </div>
  );
}
