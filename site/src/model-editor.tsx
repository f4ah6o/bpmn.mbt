import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { availableChildren, modelType, type ModelTypeInfo } from '../../dist/bindings/catalog.mjs';
import type { Command, Element, ModelElement, ModelPath, ModelTag, ModelXsiType } from '../../dist/bindings/api.mjs';
import './model-editor.css';

const bpmn = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const xsi = 'http://www.w3.org/2001/XMLSchema-instance';

type Row = {
  entry: Element; path: ModelPath; key: string; info: ModelTypeInfo;
  tags: string[]; counts: Map<string, number>; hasChildren: boolean; parent?: Row;
};

// Count same-name BPMN siblings even when an unsupported xsi:type hides a row.
// Never descend into foreign extension payloads.
function outline(elements: Element[]) {
  const indexed = new Map<number, Row>();
  for (const [index, entry] of elements.entries()) {
    const parent = entry.parent === undefined ? undefined : indexed.get(entry.parent);
    if (parent) parent.hasChildren = true;
    if (entry.uri !== bpmn || (!parent && index !== 0)) continue;
    const tag = entry.tag as ModelTag;
    const offset = parent?.counts.get(tag) ?? 0;
    parent?.counts.set(tag, offset + 1);
    parent?.tags.push(tag);
    const chosen = entry.attributes.find(a => a.uri === xsi && a.name === 'type')?.value.trim().split(':').pop();
    const info = modelType(tag, parent?.info.kind, chosen);
    if (!info) continue;
    const path = parent ? [...parent.path, { tag, index: offset }] : [];
    indexed.set(index, { entry, parent, info, path, key: JSON.stringify(path), tags: [], counts: new Map(), hasChildren: false });
  }
  return Array.from(indexed.values());
}

type Draft = {
  tag: ModelTag; xsiType?: ModelXsiType; attributes: Record<string, string>;
  text?: string; children: Draft[];
};
const blank = (tag: ModelTag, xsiType?: ModelXsiType): Draft => ({ tag, xsiType, attributes: {}, children: [] });

function Fields({ info, draft, change, row }: {
  info: ModelTypeInfo; draft: Draft; change: (draft: Draft) => void; row?: Row;
}) {
  return <div class="model-fields">
    {info.attributes.map(({ name, type, values, required, defaultValue }) => {
      const value = draft.attributes[name] ?? '';
      const set = (next: string) => change({ ...draft, attributes: { ...draft.attributes, [name]: next } });
      const choices = type === 'xsd:boolean' ? ['true', 'false', '1', '0'] : values;
      const locked = type === 'xsd:ID' && !!row?.entry.id;
      return <label key={name}>{name}{required && ' *'}
        {choices.length ? <select aria-label={name} required={required} value={value}
          onChange={e => set(e.currentTarget.value)}>
          <option value="">{defaultValue === undefined ? 'Unspecified' : 'Default: ' + defaultValue}</option>
          {value && !choices.includes(value) && <option value={value}>{value}</option>}
          {choices.map(v => <option key={v} value={v}>{v}</option>)}
        </select> : <input aria-label={name} required={required} readOnly={locked} value={value}
          placeholder={defaultValue ?? type} list={['xsd:IDREF', 'xsd:QName'].includes(type) ? 'model-ids' : undefined}
          onInput={e => set(e.currentTarget.value)} />}
      </label>;
    })}
    {info.text && <label class="model-wide">Text{info.textRequired && ' *'}
      {row?.hasChildren ? <small>Mixed XML content is preserved.</small> :
        <textarea aria-label="Text" required={info.textRequired} rows={3} value={draft.text ?? ''}
          onInput={e => change({ ...draft, text: e.currentTarget.value })}/>}
    </label>}
  </div>;
}

function ChildPicker({ info, tags, add }: { info: ModelTypeInfo; tags: string[]; add: (draft: Draft) => void }) {
  const options = availableChildren(info.kind, tags);
  const [choice, choose] = useState('');
  if (!options.length) return null;
  const child = options.find(item => item.tag === choice);
  return <div class="model-picker">
    <select aria-label="Child element" value={child?.tag ?? ''} onChange={e => choose(e.currentTarget.value)}>
      <option value="">Choose child element…</option>
      {options.map(item => <option key={item.tag} value={item.tag}>{item.tag}{item.min ? ' *' : ''}</option>)}
    </select>
    <button type="button" disabled={!child} onClick={() => {
      if (!child) return;
      const declared = modelType(child.tag, info.kind);
      add(blank(child.tag, declared?.abstract ? declared.xsiTypes[0] as ModelXsiType : undefined));
      choose('');
    }}>Add child</button>
  </div>;
}

function NewNode({ parent, draft, change, remove }: {
  parent: ModelTypeInfo; draft: Draft; change: (draft: Draft) => void; remove: () => void;
}) {
  const declared = modelType(draft.tag, parent.kind)!;
  const info = modelType(draft.tag, parent.kind, draft.xsiType)!;
  return <fieldset>
    <legend>New {draft.tag}</legend>
    <button class="model-remove" type="button" onClick={remove}>Discard {draft.tag}</button>
    {declared.xsiTypes.length > 0 && <label>Schema type
      <select value={draft.xsiType ?? ''} onChange={e => {
        const type = e.currentTarget.value as ModelXsiType;
        if ((!draft.children.length && !draft.text && !Object.keys(draft.attributes).length) ||
          confirm('Reset this draft to change its schema type?')) change(blank(draft.tag, type || undefined));
        else e.currentTarget.value = draft.xsiType ?? '';
      }}>
        {!declared.abstract && <option value="">{declared.kind}</option>}
        {declared.xsiTypes.map(t => <option key={t} value={t}>{t}</option>)}
      </select>
    </label>}
    <Fields info={info} draft={draft} change={change}/>
    {draft.children.map((nested, index) => <NewNode key={index + ':' + nested.tag} parent={info} draft={nested}
      change={next => change({ ...draft, children: draft.children.map((c, i) => i === index ? next : c) })}
      remove={() => change({ ...draft, children: draft.children.filter((_, i) => i !== index) })}/>)}
    <ChildPicker info={info} tags={draft.children.map(c => c.tag)}
      add={next => change({ ...draft, children: [...draft.children, next] })}/>
  </fieldset>;
}

function toElement(draft: Draft): ModelElement {
  return { ...draft, attributes: Object.fromEntries(Object.entries(draft.attributes).filter(([, value]) => value !== '')),
    children: draft.children.map(toElement) };
}

function attributes(entry: Element) {
  return Object.fromEntries(entry.attributes.filter(a => !a.uri).map(a => [a.name, a.value]));
}

export function ModelEditor({ elements, selected, apply, error }: {
  elements: Element[]; selected: string; apply: (command: Command, notice: string) => boolean; error?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState('');
  const [filter, setFilter] = useState('');
  const [draft, setDraft] = useState<Draft>();
  const [mode, setMode] = useState<'edit' | 'add' | 'rename'>('edit');
  const [result, setResult] = useState('');
  const rows = useMemo(() => open ? outline(elements) : [], [open, elements]);
  const row = rows.find(item => key ? item.key === key : selected && item.entry.id === selected) ?? rows[0];
  useLayoutEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  useLayoutEffect(() => {
    dialog.current?.querySelector('nav button[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [row]);
  function reset() {
    setDraft(undefined);
    setMode('edit');
    setResult('');
  }
  function discard() {
    return !draft || confirm('Discard unsaved model changes?');
  }
  function commit(command: Command, nextKey = row.key) {
    if (!apply(command, 'Model updated')) { setResult('error'); return; }
    reset();
    setKey(nextKey);
    setResult('Saved');
  }
  const step = row?.path.at(-1);
  const offset = step?.index ?? 0;
  const siblings = row?.parent?.counts.get(row.entry.tag) ?? 0;
  function move(index: number) {
    const next = [...row.path.slice(0, -1), { tag: step!.tag, index }];
    commit({ type: 'moveModelElement', path: row.path, index }, JSON.stringify(next));
  }
  function save() {
    if (!draft) return;
    if (mode === 'rename' && row.entry.id) {
      if (draft.attributes.id === row.entry.id) { reset(); return; }
      commit({ type: 'renameId', id: row.entry.id, newId: draft.attributes.id });
      return;
    }
    if (mode === 'add') {
      const path = [...row.path, { tag: draft.tag, index: row.counts.get(draft.tag) ?? 0 }];
      commit({ type: 'createModelElement', path: row.path, element: toElement(draft) }, JSON.stringify(path));
      return;
    }
    const before = attributes(row.entry);
    const changes = Object.fromEntries(Object.entries(draft.attributes)
      .filter(([name, value]) => (before[name] ?? '') !== value).map(([name, value]) => [name, value || null]));
    const text = draft.text !== row.entry.text ? draft.text : undefined;
    if (!Object.keys(changes).length && text === undefined) { reset(); return; }
    commit({ type: 'updateModelElement', path: row.path, attributes: changes, text });
  }
  return <>
    <button onClick={() => {
      setOpen(true);
      setFilter('');
      setKey('');
    }}>Edit model</button>
    {open && <dialog ref={dialog} aria-label="BPMN model" class="model-dialog"
      onKeyDown={e => e.stopPropagation()} onCancel={e => { if (!discard()) e.preventDefault(); }}
      onClose={() => { reset(); setOpen(false); }}>
      <header><h2>BPMN model</h2>
        <button onClick={() => { if (discard()) dialog.current?.close(); }}>Close model</button>
      </header>
      {!row ? <p>No supported BPMN definitions.</p> : <div class="model-body">
        <nav aria-label="Model outline">
          <input type="search" aria-label="Find model elements" placeholder="Tag, ID, name or text"
            value={filter} onInput={e => setFilter(e.currentTarget.value)}/>
          {rows.map(item => {
            const name = attributes(item.entry).name;
            const preview = name || (!item.entry.id && item.entry.text.trim().slice(0, 60));
            if (![item.entry.tag, item.entry.id, name, item.entry.text].some(s => s?.toLowerCase().includes(filter.trim().toLowerCase()))) return null;
            return <button key={item.key} aria-pressed={item === row} style={{ paddingLeft: 8 + Math.min(6, item.path.length) * 12 }}
              onClick={() => { if (item !== row && discard()) { reset(); setKey(item.key); } }}>
              {item.entry.tag} <small>{[preview, item.entry.id].filter(Boolean).join(' · ')}</small>
            </button>;
          })}
        </nav>
        <form onInput={() => { if (result === 'error') setResult(''); }} onSubmit={event => { event.preventDefault(); save(); }}>
          <section key={row.key}>
            <small>definitions{row.path.map(p => ' / ' + p.tag + '[' + ((p.index ?? 0) + 1) + ']')}</small>
            <h2>{row.entry.tag} {row.entry.id}</h2>
            <p>Semantic edits do not place shapes. Use the canvas for visible elements. * Required</p>
            {mode === 'rename' && draft ? <label>New ID
              <input required value={draft.attributes.id} onInput={e =>
                setDraft({ ...draft, attributes: { id: e.currentTarget.value } })}/>
              <small>Updates references to this element in the current file.</small>
            </label> : mode === 'add' && draft ? <NewNode parent={row.info} draft={draft} change={setDraft} remove={reset}/> :
              <>
                <Fields row={row} info={row.info} draft={draft ?? { ...blank(row.entry.tag as ModelTag),
                  attributes: attributes(row.entry), text: row.entry.text }} change={setDraft}/>
                {!draft && <>
                  <ChildPicker info={row.info} tags={row.tags} add={next => { setMode('add'); setDraft(next); setResult(''); }}/>
                  <div class="button-group">
                    {row.entry.id && <button type="button" onClick={() => {
                      setMode('rename');
                      setDraft({ ...blank(row.entry.tag as ModelTag), attributes: { id: row.entry.id! } });
                      setResult('');
                    }}>Rename ID</button>}
                    {siblings > 1 && <>
                      <button type="button" disabled={!offset} onClick={() => move(offset - 1)}>Move earlier</button>
                      <button type="button" disabled={offset >= siblings - 1} onClick={() => move(offset + 1)}>Move later</button>
                    </>}
                    {row.parent && <button type="button" class="model-remove" onClick={() => {
                      if (confirm('Remove ' + row.entry.tag + ' and its descendants?'))
                        commit({ type: 'removeModelElement', path: row.path }, row.parent!.key);
                    }}>Remove element</button>}
                  </div>
                </>}
              </>}
          </section>
          <footer>
            {result === 'error' ? <span role="alert">{error || 'Model change rejected'}</span> :
              <span role="status">{draft ? 'Unsaved' : result}</span>}
            {draft && <button type="button" onClick={reset}>Reset</button>}
            <button disabled={!draft} type="submit">Save model</button>
          </footer>
        </form>
        <datalist id="model-ids">{rows.map(item => item.entry.id &&
          <option key={item.key} value={item.entry.id}>{item.entry.tag}</option>)}</datalist>
      </div>}
    </dialog>}
  </>;
}
