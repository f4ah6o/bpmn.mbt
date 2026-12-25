import { BusinessComparison, BusinessFlow, Profile } from './business-flow';
import { render } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { bpmn } from '../../dist/bindings/js.mjs';
import type {
  ArrangeMode, Bounds, Command, DetailedDiff, DetailedDrawing, DiAddress, Diagnostic, Document,
  DefaultFlowChoice, Drawing, Editor, EditorState, Element, Json, Point, Shape, SimulationState, Simulator,
} from '../../dist/bindings/api.mjs';
import { guideIndex, snapDrag, type GuideIndex, type SnapResult } from './drag-snapping';
import { localDocument, localKey } from './local-file';
import { readBpmnFile } from './bpmn-file';
import { poolPalettePosition, poolPaletteSize } from './pool-placement';
import sample from '../../compat/fixtures/intake.bpmn?raw';
import './styles.css';
import { ModelEditor } from './model-editor';
import { SvgExportDialog } from './svg-export-dialog';
import { WebMCPPanel } from './webmcp-panel';

const MODEL = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const BPMNDI = 'http://www.omg.org/spec/BPMN/20100524/DI';
const XSI = 'http://www.w3.org/2001/XMLSchema-instance';
const COLLABORATION_ROOT_TYPES = new Set([
  'bpmn:Collaboration', 'bpmn:Choreography', 'bpmn:GlobalChoreographyTask', 'bpmn:GlobalConversation',
]);
const NON_SINGLE_PROCESS_XSD_TYPES = new Set([
  'tProcess', 'tCollaboration', 'tChoreography', 'tGlobalChoreographyTask', 'tGlobalConversation',
]);
const EMPTY = `<bpmn:definitions xmlns:bpmn="${MODEL}" id="Definitions" targetNamespace="urn:bpmn-mbt:local"><bpmn:process id="Process_1" name="Untitled process"/></bpmn:definitions>`;
const palette = [
  ['StartEvent', 'Start event', '○'], ['EndEvent', 'End event', '◎'],
  ['Task', 'Task', '▭'], ['UserTask', 'User task', '▣'], ['ServiceTask', 'Service task', '⚙'],
  ['ExclusiveGateway', 'Exclusive gateway', '◇'], ['ParallelGateway', 'Parallel gateway', '✚'],
  ['SubProcess', 'Subprocess', '⊞'], ['IntermediateCatchEvent', 'Catch event', '◉'],
  ['BoundaryEvent', 'Boundary event', '◌'], ['TextAnnotation', 'Annotation', '└'],
  ['Participant', 'Pool', '▤'], ['Lane', 'Lane', '▱'],
] as const;
const taskTypes = [
  ['Task', 'Task'], ['UserTask', 'User task'], ['ServiceTask', 'Service task'], ['ManualTask', 'Manual task'],
  ['ScriptTask', 'Script task'], ['BusinessRuleTask', 'Business rule task'], ['SendTask', 'Send task'], ['ReceiveTask', 'Receive task'],
] as const;
const TEMPLATE_URI = 'http://camunda.org/schema/zeebe/1.0';
type Template = { [key: string]: Json };
const templateKey = (id: string, version: string) => JSON.stringify([id, version]);
const definitionKey = (template: Template) => templateKey(String(template.id), String(template.version ?? ''));
function templateFingerprint(value: Json): string {
  if (Array.isArray(value)) return '[' + value.map(templateFingerprint).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + templateFingerprint(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}
const value = (element: Element | undefined, name: string, uri = '') =>
  element?.attributes.find((attribute) => attribute.name === name && attribute.uri === uri)?.value ?? '';
function annotationBody(elements: Element[], annotation: Element) {
  const text = elements.find(element => element.uri === MODEL && element.tag === 'text' &&
    element.parent !== undefined && elements[element.parent] === annotation)?.text ?? '';
  // Compare against the textarea's line endings without rewriting the authored XML.
  return text.replace(/\r\n?/g, '\n');
}
const typeName = (element?: Element) => element?.type_name.split(':').at(-1)?.replace(/([a-z])([A-Z])/g, '$1 $2') || 'Element';
const flowChoiceLabel = ({ id, name }: DefaultFlowChoice) => name.trim() ? name + ' (' + id + ')' : id;
const displayName = (element?: Element) => value(element, 'name') || element?.id || typeName(element);
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
// Boundary events dock to their host, and containers can carry children.
const snappable = (shape: Shape) =>
  !['boundary', 'pool', 'lane', 'group'].includes(shape.kind) && !shape.expanded;

function fileName(name: string) {
  return name.replace(/\.bpmn$|\.xml$/i, '');
}

function download(name: string, contents: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function readFile(file: File): Promise<string> {
  return file.text();
}

function confirmBeforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = 'true'; // Legacy browsers also check returnValue.
}

type SelectionItem = { id: string; key: string };
type ReconnectOwner = SelectionItem & { diagramKey?: string; requestedDiagram: string };

function selectedEdgeIndex(details: DetailedDrawing, item: SelectionItem) {
  const { edges } = details.drawing;
  const index = item.key ? details.edge_keys.indexOf(item.key) : edges.findIndex(edge => edge.id === item.id);
  return edges[index]?.id === item.id ? index : -1;
}

function ownsReconnect(owner: ReconnectOwner, selection: SelectionItem[], details: DetailedDrawing) {
  return selection.length === 1 && selection[0].id === owner.id &&
    details.diagram_key === owner.diagramKey &&
    details.edge_keys[selectedEdgeIndex(details, selection[0])] === owner.key;
}

type DiagramPointer = {
  id: string; diKey?: string; pointerId: number; point: Point; original: Bounds;
  targets: SVGGElement[]; guides?: GuideIndex; grid: boolean; moved: boolean;
  preview?: SnapResult; overlay?: SVGGElement;
};
type PanPointer = { x: number; y: number; view: Bounds; moved: boolean };
type Tab = 'properties' | 'lint' | 'simulation' | 'webmcp';
const xorFlowOrderRule = 'xor-unconditional-flow-order';
type Mode = 'Modeler' | 'Viewer' | 'Compare';
type TaskType = typeof taskTypes[number][0];
type PoolProcessSettings = { id: string; key: string; processId: string; diagramKey: string };
type ProcessSettingsSelection = string | PoolProcessSettings;

type CanvasAppend = {
  source: string; bounds: Bounds; shapeKey: string; diagramKey: string;
  backgroundKeys: Set<string>; taskType?: TaskType;
};

function drawingPlane(preview: Document, details: DetailedDrawing) {
  const { diagram_key: key, diagram_keys: keys, drawing } = details;
  if (!key) return;
  const position = keys.indexOf(key);
  if (position < 0 || position !== keys.lastIndexOf(key)) return;

  const { elements } = preview.model;
  const planeParents = new Set(elements.filter(element => element.type_name === 'bpmndi:BPMNPlane')
    .map(element => element.parent));
  // Match the drawing's address order, which skips diagrams without a key.
  const diagrams = elements.flatMap((element, index) => element.type_name === 'bpmndi:BPMNDiagram' &&
    (element.id || (element.id === undefined && planeParents.has(index))) ? [index] : []);
  const diagramIndex = diagrams[position];
  const diagram = elements[diagramIndex];
  if (diagrams.length !== keys.length || !diagram || diagram.id !== drawing.diagram_id) return;

  const planes = elements.flatMap((element, index) => element.parent === diagramIndex &&
    (element.type_name === 'bpmndi:BPMNPlane' || (element.uri === BPMNDI && element.tag === 'BPMNPlane')) ? [index] : []);
  if (planes.length !== 1) return;
  const [planeIndex] = planes;
  const plane = elements[planeIndex];
  if (plane.type_name === 'bpmndi:BPMNPlane') return { diagram, plane, planeIndex, key };
}

function uniqueAttributeTarget(document: Document, owner: number, property: string) {
  const { elements, references } = document.model;
  if (elements[owner].attributes.filter(attribute => attribute.uri === '' && attribute.name === property).length !== 1) return;
  const refs = references.filter(ref => ref.owner === owner && ref.property === property);
  const target = refs[0]?.target;
  if (refs.length !== 1 || target === undefined) return;
  const id = elements[target]?.id;
  // The reference snapshot can point to the first occurrence of a duplicate ID.
  if (id && elements.filter(element => element.id === id).length === 1) return target;
}

function visibleParticipantPool(document: Document, details: DetailedDrawing, planeIndex: number, participant: number) {
  const { elements, references } = document.model;
  const id = elements[participant].id;
  if (!id || elements.filter(element => element.id === id).length !== 1) return;

  // Count authored DI as well as visible shapes: an invalid duplicate can be
  // omitted by the renderer and must not silently make the pool unique.
  const representations = references.filter(ref => ref.property === 'bpmnElement' && ref.target === participant &&
    elements[ref.owner].parent === planeIndex && elements[ref.owner].type_name === 'bpmndi:BPMNShape');
  if (representations.length !== 1) return;
  const pools = details.drawing.shapes.filter(shape => shape.id === id);
  if (pools.length === 1 && pools[0].kind === 'pool' && pools[0].pool_with_process) return pools[0];
}

function isPoolSelection(details: DetailedDrawing, pool: Shape, item: SelectionItem) {
  const first = details.shape_keys.indexOf(item.key);
  return item.id === pool.id && !!item.key && first >= 0 &&
    first === details.shape_keys.lastIndexOf(item.key) && !details.edge_keys.includes(item.key) &&
    details.drawing.shapes[first] === pool;
}

function selectedPoolProcessSettings(document: Document, details: DetailedDrawing, requestedKey: string,
  selection: SelectionItem[]): PoolProcessSettings | undefined {
  if (selection.length !== 1 || !selection[0].key || (requestedKey && requestedKey !== details.diagram_key)) return;
  const active = drawingPlane(document, details);
  if (!active) return;
  const { diagram, plane, planeIndex, key } = active;
  const { elements, references } = document.model;
  const root = elements[0];
  const uniqueId = (id: string) => elements.filter(element => element.id === id).length === 1;
  if (root?.type_name !== 'bpmn:Definitions' || root.uri !== MODEL || root.tag !== 'definitions' ||
      diagram.uri !== BPMNDI || diagram.tag !== 'BPMNDiagram' || diagram.parent !== 0 ||
      (diagram.id && (diagram.id !== key || !uniqueId(diagram.id))) ||
      plane.uri !== BPMNDI || plane.tag !== 'BPMNPlane' || (plane.id && !uniqueId(plane.id))) return;

  const owner = uniqueAttributeTarget(document, planeIndex, 'bpmnElement');
  if (owner === undefined) return;
  const collaboration = elements[owner];
  if (collaboration.type_name !== 'bpmn:Collaboration' || collaboration.uri !== MODEL ||
      collaboration.tag !== 'collaboration' || collaboration.parent !== 0) return;

  const item = selection[0];
  const participant = elements.findIndex(element => element.parent === owner && element.id === item.id &&
    element.type_name === 'bpmn:Participant' && element.uri === MODEL && element.tag === 'participant');
  if (participant < 0) return;
  const pool = visibleParticipantPool(document, details, planeIndex, participant);
  if (!pool || !isPoolSelection(details, pool, item)) return;
  const representations = references.filter(ref => ref.property === 'bpmnElement' && ref.target === participant &&
    elements[ref.owner].parent === planeIndex);
  if (representations.length !== 1) return;
  const shapeIndex = representations[0].owner;
  const shape = elements[shapeIndex];
  if (shape.uri !== BPMNDI || shape.tag !== 'BPMNShape' || (shape.id && !uniqueId(shape.id)) ||
      uniqueAttributeTarget(document, shapeIndex, 'bpmnElement') !== participant) return;

  const processTarget = uniqueAttributeTarget(document, participant, 'processRef');
  if (processTarget === undefined) return;
  const process = elements[processTarget];
  if (!process.id || process.type_name !== 'bpmn:Process' || process.uri !== MODEL || process.tag !== 'process' ||
      process.parent !== 0 || references.some(ref => ref.property === 'processRef' && ref.target === processTarget &&
        ref.owner !== participant && elements[ref.owner].type_name === 'bpmn:Participant')) return;
  return { id: item.id, key: item.key, processId: process.id, diagramKey: key };
}

function samePoolProcessSettings(expected: PoolProcessSettings, actual?: PoolProcessSettings) {
  return expected.id === actual?.id && expected.key === actual.key &&
    expected.processId === actual.processId && expected.diagramKey === actual.diagramKey;
}

function explicitPoolHasLanes(elements: Element[], drawing: Drawing, process: number, pool: Shape) {
  const authored = elements.some(element => {
    if (element.uri !== MODEL || element.type_name !== 'bpmn:Lane') return false;
    for (let parent = element.parent; parent !== undefined; parent = elements[parent].parent) {
      if (parent === process) return true;
    }
    return false;
  });
  const outer = pool.bounds;
  return authored || drawing.shapes.some(shape => {
    const box = shape.bounds;
    return shape.kind === 'lane' && box.x < outer.x + outer.width && box.x + box.width > outer.x &&
      box.y < outer.y + outer.height && box.y + box.height > outer.y;
  });
}

function activeProcess(state: Document, preview: Document, details: DetailedDrawing, requestedKey: string) {
  if (requestedKey && requestedKey !== details.diagram_key) return;
  if (preview !== state) {
    if (state.model.elements.some(element => element.uri === BPMNDI)) return;
    // Layout can generate several planes. An implicit first preview cannot choose a process.
    if (!requestedKey && details.diagram_keys.length !== 1) return;
  }

  const active = drawingPlane(preview, details);
  if (!active) return;
  const { diagram, plane, planeIndex, key } = active;
  const { elements } = preview.model;
  const uniqueId = (id: string) => elements.filter(element => element.id === id).length === 1;
  const root = elements[0];
  if (diagram.uri !== BPMNDI || diagram.tag !== 'BPMNDiagram' || diagram.parent !== 0 ||
      (diagram.id && (diagram.id !== key || !uniqueId(diagram.id))) ||
      root?.uri !== MODEL || root.tag !== 'definitions' || root.type_name !== 'bpmn:Definitions' ||
      plane.uri !== BPMNDI || plane.tag !== 'BPMNPlane' || (plane.id && !uniqueId(plane.id))) return;

  const target = uniqueAttributeTarget(preview, planeIndex, 'bpmnElement');
  if (target === undefined) return;
  const process = elements[target];
  if (process.type_name !== 'bpmn:Process' || process.uri !== MODEL || process.tag !== 'process' ||
      process.parent !== 0) return;
  // Preview layout appends DI. The resolved semantic target must exist in the editor document.
  const source = state.model.elements[target];
  if (source?.id === process.id && source.type_name === process.type_name && source.uri === MODEL &&
      source.tag === 'process' && source.parent === 0) return process.id;
}

function hasAdditionalTypedRoot(state: Document) {
  // The generic BPMN root can declare a process or collaboration-derived type.
  // Resolve its QName in the original XML's namespace scope for this download check.
  if (!state.model.elements.some(element => element.parent === 0 && element.uri === MODEL &&
      element.tag === 'rootElement' && value(element, 'type', XSI))) return false;

  const { documentElement } = new DOMParser().parseFromString(state.xml, 'application/xml');
  if (documentElement.namespaceURI !== MODEL || documentElement.localName !== 'definitions') return false;
  return Array.from(documentElement.children).some(candidate => {
    if (candidate.namespaceURI !== MODEL || candidate.localName !== 'rootElement') return false;
    const type = candidate.getAttributeNS(XSI, 'type')?.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
    if (!type) return false;
    const colon = type.indexOf(':');
    const prefix = colon < 0 ? null : type.slice(0, colon);
    return NON_SINGLE_PROCESS_XSD_TYPES.has(type.slice(colon + 1)) &&
      prefix !== '' && candidate.lookupNamespaceURI(prefix) === MODEL;
  });
}

function canSavePreviewLayout(state: Document, preview: Document, details: DetailedDrawing, activeProcessId?: string) {
  const { drawing, diagram_keys } = details;
  if (!activeProcessId || preview === state || diagram_keys.length !== 1 || !drawing.shapes.length ||
      state.diagnostics.length || preview.diagnostics.length || drawing.diagnostics.length) return false;

  const { elements } = state.model;
  const processes = elements.filter(element => element.type_name === 'bpmn:Process');
  if (processes.length !== 1 || elements.some(element =>
    element.uri === BPMNDI || element.type_name.startsWith('bpmndi:') ||
    element.type_name === 'bpmn:Participant' ||
    (element.parent === 0 && element.uri === MODEL && COLLABORATION_ROOT_TYPES.has(element.type_name)) ||
    // Layout appends DI, but BPMN definitions require relationships after diagrams.
    (element.parent === 0 && element.uri === MODEL && element.tag === 'relationship'))) return false;

  const [process] = processes;
  if (process.id !== activeProcessId || hasAdditionalTypedRoot(state)) return false;

  // Each visible element must identify a unique descendant outside opaque BPMN payloads.
  const ids = new Set<string>();
  const scopedIds = new Set<string>();
  const scope = new Set<number>();
  for (const [index, element] of elements.entries()) {
    const inScope = element.parent !== undefined && scope.has(element.parent) &&
      !(element.uri === MODEL && (element.tag === 'extensionElements' || element.tag === 'documentation'));
    if (element === process || inScope) scope.add(index);
    if (!element.id) continue;
    if (ids.has(element.id)) return false;
    ids.add(element.id);
    if (inScope) scopedIds.add(element.id);
  }
  const shapes = new Set(drawing.shapes.map(shape => shape.id));
  return drawing.shapes.every(shape => scopedIds.delete(shape.id)) &&
    drawing.edges.every(edge => scopedIds.delete(edge.id) &&
      edge.source_id !== undefined && shapes.has(edge.source_id) &&
      edge.target_id !== undefined && shapes.has(edge.target_id));
}

function canvasAppendSource(
  selected: Element, shape: Shape, selectedKey: string, document: Document, details: DetailedDrawing,
): CanvasAppend | undefined {
  const source = selected.id;
  const diagramKey = details.diagram_key;
  const taskType = taskTypes.find(([type]) => selected.type_name === 'bpmn:' + type)?.[0];
  if (!source || shape.id !== source || !diagramKey || (!taskType && selected.type_name !== 'bpmn:StartEvent')) return;
  if (details.diagram_keys.indexOf(diagramKey) !== details.diagram_keys.lastIndexOf(diagramKey)) return;

  const { elements, references } = document.model;
  const sourceEntries = elements.filter(element => element.id === source);
  if (sourceEntries.length !== 1) return;
  const planes = elements.filter(element => element.type_name === 'bpmndi:BPMNPlane');
  const diagrams = elements.filter((element, index) => element.type_name === 'bpmndi:BPMNDiagram' &&
    (element.id || planes.some(plane => plane.parent === index)));
  const diagramIndex = elements.indexOf(diagrams[details.diagram_keys.indexOf(diagramKey)]);
  const activePlanes = planes.filter(plane => plane.parent === diagramIndex);
  if (activePlanes.length !== 1) return;
  const planeIndex = elements.indexOf(activePlanes[0]);
  // Count authored representations too: the renderer omits shapes with invalid bounds.
  const representations = references.filter(ref => ref.property === 'bpmnElement' && ref.target !== undefined &&
    elements[ref.target].id === source && elements[ref.owner].parent === planeIndex);
  if (representations.length !== 1 || elements[representations[0].owner].type_name !== 'bpmndi:BPMNShape') return;

  const shapeKey = details.shape_keys[details.drawing.shapes.indexOf(shape)];
  if (!shapeKey || (selectedKey && selectedKey !== shapeKey) || details.edge_keys.includes(shapeKey) ||
    details.shape_keys.indexOf(shapeKey) !== details.shape_keys.lastIndexOf(shapeKey)) return;
  const di = elements[representations[0].owner];
  if (di.id && elements.some(element => element !== di && element.id === di.id &&
    (element.parent === planeIndex ||
      (element.parent === diagramIndex && element.type_name === 'bpmndi:BPMNLabelStyle')))) return;
  // Match the source's structural containers, including inherited lane membership
  // when the lane references the source's enclosing subprocess.
  function ancestors(index: number): number[] {
    const result: number[] = [];
    for (let current: number | undefined = index; current !== undefined; current = elements[current].parent) {
      result.push(current);
    }
    return result;
  }
  const sourceAncestors = new Set(ancestors(elements.indexOf(sourceEntries[0])));
  const containerIds = new Set([...sourceAncestors].map(index => elements[index].id));
  for (const { owner, target, property } of references) {
    if (target === undefined || !sourceAncestors.has(target)) continue;
    if (property === 'flowNodeRef' && elements[owner].type_name === 'bpmn:Lane') {
      for (const index of ancestors(owner)) {
        if (elements[index].type_name === 'bpmn:Lane') containerIds.add(elements[index].id);
      }
    } else if (property === 'processRef' && elements[owner].type_name === 'bpmn:Participant') {
      containerIds.add(elements[owner].id);
    }
  }
  const sourceBounds = shape.bounds;
  const backgroundKeys = new Set(details.drawing.shapes.flatMap(({ id, kind, expanded, bounds }, index) =>
    containerIds.has(id) && (kind === 'pool' || kind === 'lane' || (kind === 'subprocess' && expanded)) &&
    bounds.x <= sourceBounds.x && bounds.y <= sourceBounds.y &&
    bounds.x + bounds.width >= sourceBounds.x + sourceBounds.width &&
    bounds.y + bounds.height >= sourceBounds.y + sourceBounds.height ? [details.shape_keys[index]] : []));
  return { source, bounds: sourceBounds, shapeKey, diagramKey, backgroundKeys, taskType };
}

function segmentOverlaps(a: Point, b: Point, left: number, top: number, right: number, bottom: number) {
  const [start, end] = a.x <= b.x ? [a, b] : [b, a];
  if (end.x < left || start.x > right) return false;
  if (start.x === end.x) return Math.min(a.y, b.y) <= bottom && Math.max(a.y, b.y) >= top;
  const slope = (end.y - start.y) / (end.x - start.x);
  const firstY = start.y + slope * (Math.max(start.x, left) - start.x);
  const lastY = end.y - slope * (end.x - Math.min(end.x, right));
  return Math.min(firstY, lastY) <= bottom && Math.max(firstY, lastY) >= top;
}

function Diagram({
  drawing, shapeKeys, edgeKeys, svg, selection, lintIds, tokenIds, editable, onSelect, onSelectArea, onEdit, onMove, diagramKey, append, onAppend, onReplaceTask, onDeleteTask,
}: {
  drawing: Drawing; shapeKeys: string[]; edgeKeys: string[]; svg: string; selection: SelectionItem[]; lintIds: Set<string>; tokenIds: Set<string>;
  editable: boolean; onSelect: (id: string, diKey?: string, additive?: boolean) => void; onSelectArea: (items: SelectionItem[]) => void; onEdit: (id: string, diKey?: string) => void;
  onMove: (id: string, point: Point, diKey?: string) => void; diagramKey: string;
  append?: CanvasAppend; onAppend: (source: CanvasAppend) => boolean;
  onReplaceTask: (source: CanvasAppend, type: TaskType) => void;
  onDeleteTask?: () => boolean;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const appendButton = useRef<HTMLButtonElement>(null);
  const taskKindButton = useRef<HTMLButtonElement>(null);
  const taskKindOptions = useRef<HTMLDivElement>(null);
  const deleteTaskButton = useRef<HTMLButtonElement>(null);
  const [openTaskKind, setOpenTaskKind] = useState<CanvasAppend>();
  const taskKind = append?.taskType;
  const taskKindOpen = Boolean(taskKind && openTaskKind === append);
  const canDeleteTask = Boolean(onDeleteTask);
  const drag = useRef<DiagramPointer | null>(null);
  const pan = useRef<PanPointer | null>(null);
  const lasso = useRef<{ start: Point; rect: SVGRectElement } | null>(null);
  const [areaMode, setAreaMode] = useState(false);
  const [gridSnap, setGridSnap] = useState(false);
  const [shapeSnap, setShapeSnap] = useState(false);
  const [view, setView] = useState(drawing.viewport);
  const viewport = drawing.viewport;
  const fitted = useRef(viewport);

  useEffect(() => { setView(viewport); setAreaMode(false); }, [diagramKey]);
  useEffect(() => { if (!editable) setAreaMode(false); }, [editable]);
  useEffect(() => {
    const previous = fitted.current;
    setView((current) => current === previous ? viewport : current);
    fitted.current = viewport;
  }, [viewport]);
  useLayoutEffect(() => {
    const element = stage.current?.querySelector('svg');
    element?.setAttribute('viewBox', [view.x, view.y, view.width, view.height].join(' '));
    for (const group of element?.querySelectorAll<SVGGElement>('[data-element]') ?? []) {
      const id = group.dataset.element || '';
      group.classList.toggle('selected', selection.some(item => item.key ? group.dataset.diKey === item.key : id === item.id));
      group.classList.toggle('has-finding', lintIds.has(id));
      group.classList.toggle('has-token', tokenIds.has(id));
    }
  }, [svg, view, selection, lintIds, tokenIds]);

  function closeTaskKind() {
    setOpenTaskKind(undefined);
    stage.current?.focus({ preventScroll: true });
  }

  useLayoutEffect(() => {
    if (taskKindOpen && taskKindOptions.current?.hasAttribute('data-positioned')) {
      taskKindOptions.current.querySelector('button')?.focus({ preventScroll: true });
    }
  }, [taskKindOpen]);

  useLayoutEffect(() => {
    const viewport = stage.current;
    const button = appendButton.current;
    if (!append || !viewport || !button) return;
    const kindButton = taskKindButton.current;
    const options = taskKindOptions.current;
    const deleteButton = deleteTaskButton.current;
    function hideTaskKind() {
      if (document.activeElement === kindButton || options?.contains(document.activeElement)) closeTaskKind();
      kindButton?.removeAttribute('data-positioned');
      options?.removeAttribute('data-positioned');
    }
    function hideDeleteTask() {
      if (deleteButton && document.activeElement === deleteButton) viewport?.focus({ preventScroll: true });
      deleteButton?.removeAttribute('data-positioned');
    }
    function hideControls() {
      button?.removeAttribute('data-positioned');
      hideTaskKind();
      hideDeleteTask();
    }
    const root = viewport.querySelector('svg');
    const shapes = Array.from(root?.querySelectorAll<SVGGElement>('[data-element]:not([data-kind="edge"])') ?? []);
    const group = shapes.find(group => group.dataset.diKey === append.shapeKey);
    if (!root || !group) {
      hideControls();
      return;
    }
    const { x, y, width, height } = append.bounds;
    const shapeObstacles = (shape: SVGGElement) =>
      // The renderer draws the enclosing fill first. Keep its label and other
      // foreground details as obstacles, along with every unrelated shape.
      Array.from(shape.children).slice(append.backgroundKeys.has(shape.dataset.diKey ?? '') ? 1 : 0);
    const neighbors = shapes.filter(shape => shape !== group).flatMap(shapeObstacles);
    const edges = root.querySelectorAll('[data-kind="edge"] > *');
    const position = () => {
      const matrix = group.getScreenCTM();
      const rootMatrix = root.getScreenCTM();
      if (!matrix || !rootMatrix) {
        hideControls();
        return;
      }
      const frame = viewport.getBoundingClientRect();
      const size = button.getBoundingClientRect();
      // Keep the whole control and its focus ring in the viewport.
      const gap = 8;
      const start = new DOMPoint(x, y).matrixTransform(matrix);
      const end = new DOMPoint(x + width, y + height).matrixTransform(matrix);
      if (start.x >= frame.right || end.x <= frame.left || start.y >= frame.bottom || end.y <= frame.top) {
        hideControls();
        return;
      }
      const right = frame.right - size.width - gap;
      const bottom = frame.bottom - size.height - gap;
      const alignedX = Math.max(frame.left + gap, Math.min(start.x, right));
      const alignedY = Math.max(frame.top + gap, Math.min(start.y, bottom));
      const candidates = [
        { x: alignedX, y: start.y - size.height - gap },
        { x: alignedX, y: end.y + gap },
        { x: end.x + gap, y: alignedY },
        { x: start.x - size.width - gap, y: alignedY },
      ];
      const routes = drawing.edges.map(edge => edge.points.map(point =>
        new DOMPoint(point.x, point.y).matrixTransform(rootMatrix)));
      // DOM bounds include rendered geometry and labels. Allow for the 4px
      // focus outline, subpixel rounding, and up to 2 SVG units of half-stroke.
      const scale = Math.max(Math.hypot(rootMatrix.a, rootMatrix.b), Math.hypot(rootMatrix.c, rootMatrix.d));
      const clearance = 5 + 2 * scale;
      const obstacles = neighbors.map(neighbor => neighbor.getBoundingClientRect());
      const anchor = candidates.find(({ x, y }) =>
        x >= frame.left + gap && x <= right && y >= frame.top + gap && y <= bottom &&
        !obstacles.some(rect =>
          x - clearance < rect.right && x + size.width + clearance > rect.left &&
          y - clearance < rect.bottom && y + size.height + clearance > rect.top) &&
        !routes.some(points => points.some((point, index) => index > 0 &&
          segmentOverlaps(points[index - 1], point, x - 3, y - 3, x + size.width + 3, y + size.height + 3))));
      button.toggleAttribute('data-positioned', Boolean(anchor));
      if (anchor) {
        button.style.setProperty('--append-left', anchor.x - frame.left + 'px');
        button.style.setProperty('--append-top', anchor.y - frame.top + 'px');
      }
      if (!kindButton || !options) return;

      // Reserve the measured panel as well as its trigger. SVG route hit areas
      // use bounding boxes, and authored labels can lie outside their shapes.
      const hitAreas = [...obstacles, ...Array.from(group.children, node => node.getBoundingClientRect()),
        ...Array.from(edges, node => node.getBoundingClientRect())];
      const appendArea = anchor && new DOMRect(anchor.x, anchor.y, size.width, size.height);
      if (appendArea) hitAreas.push(appendArea);
      const overlaps = ({ x, y, width, height }: DOMRect, rect: DOMRect) =>
        x - clearance < rect.right && x + width + clearance > rect.left &&
        y - clearance < rect.bottom && y + height + clearance > rect.top;
      const safe = (area: DOMRect) =>
        area.left >= frame.left + gap && area.right <= frame.right - gap &&
        area.top >= frame.top + gap && area.bottom <= frame.bottom - gap &&
        !hitAreas.some(rect => overlaps(area, rect));
      const kindSize = kindButton.getBoundingClientRect();
      const menuSize = options.getBoundingClientRect();
      const spacing = clearance + 1;
      const near = ({ width, height }: DOMRect, origin: DOMRect, alignToFrame: boolean) => {
        const left = origin.left - width - spacing;
        const right = origin.right + spacing;
        const above = origin.top - height - spacing;
        const below = origin.bottom + spacing;
        const xs = [origin.left, origin.left + (origin.width - width) / 2, origin.right - width, left, right];
        const ys = [origin.top, origin.top + (origin.height - height) / 2, origin.bottom - height, above, below];
        if (alignToFrame) {
          xs.push(frame.left + gap, frame.right - width - gap);
          ys.push(frame.top + gap, frame.bottom - height - gap);
        }
        return [
          ...ys.flatMap(y => [{ x: right, y }, { x: left, y }]),
          ...xs.flatMap(x => [{ x, y: above }, { x, y: below }]),
        ].map(({ x, y }) => new DOMRect(
          Math.max(frame.left + gap, Math.min(x, frame.right - width - gap)),
          Math.max(frame.top + gap, Math.min(y, frame.bottom - height - gap)),
          width, height,
        ));
      };
      const sourceArea = new DOMRect(start.x, start.y, end.x - start.x, end.y - start.y);
      const candidatesFor = (size: DOMRect, alignToFrame: boolean) => [
        ...(appendArea ? near(size, appendArea, alignToFrame) : []),
        ...near(size, sourceArea, alignToFrame),
      ];
      const menuCandidates = candidatesFor(menuSize, true).filter(safe);
      let menu: DOMRect | undefined;
      const trigger = candidatesFor(kindSize, false).filter(safe).find(candidate => {
        menu = near(menuSize, candidate, false).find(area => safe(area) && !overlaps(area, candidate)) ??
          menuCandidates.find(area => !overlaps(area, candidate));
        return Boolean(menu);
      });
      const place = (control: HTMLElement, point: DOMRect) => {
        control.style.setProperty('--control-left', point.x - frame.left + 'px');
        control.style.setProperty('--control-top', point.y - frame.top + 'px');
        control.setAttribute('data-positioned', '');
      };
      if (trigger && menu) {
        place(kindButton, trigger);
        place(options, menu);
        hitAreas.push(trigger, menu);
      } else {
        hideTaskKind();
      }
      if (deleteButton) {
        const area = candidatesFor(deleteButton.getBoundingClientRect(), true).find(safe);
        if (area) place(deleteButton, area);
        else hideDeleteTask();
      }
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(viewport);
    observer.observe(button);
    if (deleteButton) observer.observe(deleteButton);
    if (kindButton && options) {
      observer.observe(kindButton);
      observer.observe(options);
      // A font swap can change the footprint of SVG labels without resizing the stage.
      document.fonts.addEventListener('loadingdone', position);
    }
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', position);
    };
  }, [append, canDeleteTask, drawing.edges, svg, view]);

  function zoom(scale: number) {
    setView((before) => {
      const width = Math.max(viewport.width / 8, Math.min(viewport.width * 4, before.width * scale));
      const nextScale = width / before.width;
      const height = before.height * nextScale;
      return { x: before.x + (before.width - width) / 2, y: before.y + (before.height - height) / 2, width, height };
    });
  }

  function coordinates(event: PointerEvent): Point {
    const svg = stage.current?.querySelector('svg');
    const matrix = svg?.getScreenCTM();
    if (!matrix) return { x: event.clientX, y: event.clientY };
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  }

  function renderGuides(moving: DiagramPointer, snapped: SnapResult) {
    const svg = stage.current?.querySelector('svg');
    if (!svg) return;
    if (snapped.guideX === undefined && snapped.guideY === undefined) {
      moving.overlay?.remove();
      moving.overlay = undefined;
      return;
    }
    if (!moving.overlay) {
      moving.overlay = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      moving.overlay.setAttribute('class', 'drag-snap-guides');
      moving.overlay.setAttribute('aria-hidden', 'true');
      svg.append(moving.overlay);
    }
    function line(x1: number, y1: number, x2: number, y2: number) {
      const node = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      for (const [name, value] of Object.entries({ x1, y1, x2, y2 })) node.setAttribute(name, String(value));
      return node;
    }
    const { x, y, width, height } = view;
    moving.overlay.replaceChildren(
      ...(snapped.guideX === undefined ? [] : [line(snapped.guideX, y, snapped.guideX, y + height)]),
      ...(snapped.guideY === undefined ? [] : [line(x, snapped.guideY, x + width, snapped.guideY)]),
    );
  }

  function dragPosition(moving: DiagramPointer, point: Point): SnapResult {
    const raw = { x: point.x - moving.point.x, y: point.y - moving.point.y };
    if (Math.hypot(raw.x, raw.y) <= 3) return { delta: { x: 0, y: 0 } };
    const matrix = stage.current?.querySelector('svg')?.getScreenCTM();
    const scale = matrix ? Math.hypot(matrix.a, matrix.b) : 1;
    return snapDrag(moving.original, raw, { grid: moving.grid, guides: moving.guides, tolerance: 6 / (scale || 1) });
  }

  function clearDrag(pointerId: number) {
    const moving = drag.current;
    if (!moving || moving.pointerId !== pointerId) return;
    drag.current = null;
    moving.overlay?.remove();
    for (const target of moving.targets) target.removeAttribute('transform');
    return moving;
  }

  function selectionBounds(start: Point, end: Point) {
    return {
      x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
      width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y),
    };
  }

  return <>
    <div class="stage-toolbar">
      <span>Diagram canvas</span>
      <div class="zoom-tools" aria-label="Canvas controls">
        <button onClick={() => zoom(1.25)} aria-label="Zoom out">−</button>
        <output aria-label="Zoom level">{Math.round(viewport.width / view.width * 100)}%</output>
        <button onClick={() => zoom(0.8)} aria-label="Zoom in">+</button>
        <button onClick={() => setView(viewport)}>Fit</button>
        {editable && <>
          <button aria-pressed={areaMode} onClick={() => setAreaMode(!areaMode)}>Select area</button>
          <button aria-pressed={gridSnap} onClick={() => setGridSnap(!gridSnap)}>Snap to grid</button>
          <button aria-pressed={shapeSnap} onClick={() => setShapeSnap(!shapeSnap)}>Snap to shapes</button>
        </>}
      </div>
    </div>
    <div class="stage" ref={stage} data-testid="diagram" tabIndex={0} role="region" aria-label="Diagram viewport"
      onKeyDown={(event) => {
        if (!event.altKey && editable && selection.length) return;
        const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!delta) return;
        event.preventDefault();
        const shift = view.width / 16;
        setView({ ...view, x: view.x + delta[0] * shift, y: view.y + delta[1] * shift });
      }}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        setOpenTaskKind(undefined);
        clearDrag(event.pointerId);
        const group = (event.target as globalThis.Element).closest<SVGGElement>('[data-element]');
        const id = group?.dataset.element ?? '';
        const diKey = group?.dataset.diKey;
        if (editable && areaMode && !event.altKey) {
          const svg = stage.current?.querySelector('svg');
          if (!svg) return;
          const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
          rect.setAttribute('class', 'selection-area');
          svg.append(rect);
          lasso.current = { start: coordinates(event), rect };
          event.currentTarget.setPointerCapture(event.pointerId);
          return;
        }
        const shape = diKey ? drawing.shapes[shapeKeys.indexOf(diKey)] : drawing.shapes.find((shape) => shape.id === id);
        const additive = editable && (event.shiftKey || event.ctrlKey || event.metaKey);
        const staysSelected = selection.length > 1 && selection.some(item => item.key ? item.key === diKey : item.id === id);
        if (id && (!staysSelected || additive)) onSelect(id, diKey, additive);
        if (additive && id) return;
        if (group && shape && editable && !event.altKey) {
          const point = coordinates(event);
          const targets = staysSelected
            ? Array.from(stage.current?.querySelectorAll<SVGGElement>('.selected[data-element]:not([data-kind="edge"])') ?? [])
            : [group];
          const targetKeys = new Set(targets.map(target => target.dataset.diKey));
          const canSnap = (gridSnap || shapeSnap) && snappable(shape) && !drawing.shapes.some((other, index) =>
            targetKeys.has(shapeKeys[index]) && !snappable(other),
          );
          const guides = shapeSnap && canSnap ? guideIndex(drawing.shapes.flatMap((other, index) =>
            !targetKeys.has(shapeKeys[index]) && snappable(other) ? [other.bounds] : [],
          )) : undefined;
          drag.current = {
            id, diKey, targets, point, pointerId: event.pointerId, original: shape.bounds,
            moved: false, grid: gridSnap && canSnap, guides,
          };
        } else if (!id || event.altKey) {
          const point = coordinates(event);
          pan.current = { x: point.x, y: point.y, view, moved: false };
          event.currentTarget.setPointerCapture(event.pointerId);
        }
      }}
      onPointerMove={(event) => {
        if (!event.isPrimary) return;
        const point = coordinates(event);
        if (lasso.current) {
          const { start, rect } = lasso.current;
          for (const [name, value] of Object.entries(selectionBounds(start, point))) rect.setAttribute(name, String(value));
        } else if (drag.current) {
          const moving = drag.current;
          if (moving.pointerId !== event.pointerId) return;
          // Capture starts only for a drag so ordinary clicks still target the
          // shape. A release outside the stage before capture can be missed.
          if ((event.buttons & 1) === 0) {
            clearDrag(event.pointerId);
            return;
          }
          moving.moved ||= Math.hypot(point.x - moving.point.x, point.y - moving.point.y) > 3;
          if (moving.moved) {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
            const snapped = dragPosition(moving, point);
            moving.preview = snapped;
            for (const target of moving.targets) target.setAttribute('transform', `translate(${snapped.delta.x} ${snapped.delta.y})`);
            renderGuides(moving, snapped);
          }
        } else if (pan.current) {
          const moving = pan.current;
          const next = { ...view, x: view.x + moving.x - point.x, y: view.y + moving.y - point.y };
          moving.moved ||= Math.hypot(moving.view.x - next.x, moving.view.y - next.y) > 2;
          setView(next);
        }
      }}
      onPointerUp={(event) => {
        if (!event.isPrimary) return;
        if (lasso.current) {
          const { start, rect } = lasso.current;
          lasso.current = null;
          rect.remove();
          setAreaMode(false);
          const area = selectionBounds(start, coordinates(event));
          const contains = ({ x, y }: Point) => x >= area.x && y >= area.y &&
            x <= area.x + area.width && y <= area.y + area.height;
          const shapes = drawing.shapes.flatMap(({ id, bounds: b }, index) =>
            contains(b) && contains({ x: b.x + b.width, y: b.y + b.height }) ? [{ id, key: shapeKeys[index] }] : []);
          const edges = drawing.edges.flatMap(({ id, points }, index) =>
            points.length && points.every(contains) ? [{ id, key: edgeKeys[index] }] : []);
          onSelectArea([...shapes, ...edges]);
          return;
        }
        const moving = clearDrag(event.pointerId);
        if (moving) {
          const { preview, original } = moving;
          if (!preview || (!preview.delta.x && !preview.delta.y)) return;
          const x = original.x + preview.delta.x;
          const y = original.y + preview.delta.y;
          // Free drags keep their existing integer commit; guides may land at fractions.
          const next = {
            x: moving.grid || preview.guideX !== undefined ? x : Math.round(x),
            y: moving.grid || preview.guideY !== undefined ? y : Math.round(y),
          };
          if (next.x !== original.x || next.y !== original.y) onMove(moving.id, next, moving.diKey);
        } else if (pan.current && !pan.current.moved) onSelect('');
        pan.current = null;
      }}
      onPointerCancel={(event) => {
        if (!event.isPrimary) return;
        lasso.current?.rect.remove();
        lasso.current = null;
        clearDrag(event.pointerId);
        pan.current = null;
      }}
      onLostPointerCapture={(event) => clearDrag(event.pointerId)}
      onDblClick={(event) => {
        const item = (event.target as globalThis.Element).closest<SVGGElement>('[data-element]');
        if (editable && item?.dataset.element) onEdit(item.dataset.element, item.dataset.diKey);
      }}
    >
      <div class="stage-drawing" dangerouslySetInnerHTML={{ __html: svg }} />
      {append && <button type="button" class="canvas-append" ref={appendButton}
        onPointerDown={event => event.stopPropagation()}
        onPointerMove={event => event.stopPropagation()}
        onPointerUp={event => event.stopPropagation()}
        onPointerCancel={event => event.stopPropagation()}
        onKeyDown={event => {
          if (!event.ctrlKey && !event.metaKey) event.stopPropagation();
          if (event.key === 'Enter' && event.repeat) event.preventDefault();
        }}
        onClick={() => {
          if (lasso.current || pan.current || drag.current?.moved) return;
          if (onAppend(append)) stage.current?.focus({ preventScroll: true });
        }}
      >Append user task</button>}
      {taskKind && append && <div class="canvas-task-kind" data-open={taskKindOpen ? '' : undefined}
        onPointerDown={event => event.stopPropagation()}
        onPointerMove={event => event.stopPropagation()}
        onPointerUp={event => event.stopPropagation()}
        onPointerCancel={event => event.stopPropagation()}
        onKeyDown={event => {
          event.stopPropagation();
          if (event.key === 'Escape') {
            event.preventDefault();
            closeTaskKind();
          }
          if (event.key === 'Enter' && event.repeat) event.preventDefault();
        }}
        onFocusOut={event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpenTaskKind(undefined);
        }}
      >
        <button type="button" class="canvas-kind-trigger" ref={taskKindButton}
          aria-expanded={taskKindOpen} aria-controls="canvas-task-kinds"
          onClick={() => {
            if (taskKindOpen) closeTaskKind();
            else if (!lasso.current && !pan.current && !drag.current?.moved) setOpenTaskKind(append);
          }}
        >Change task type</button>
        <div id="canvas-task-kinds" class="canvas-kind-options" role="group" aria-label="Task types"
          ref={taskKindOptions} inert={!taskKindOpen} aria-hidden={!taskKindOpen}>
          {taskTypes.filter(([type]) => type !== taskKind).map(([type, label]) =>
            <button type="button" key={type} onClick={() => {
              if (!taskKindOpen || lasso.current || pan.current || drag.current?.moved) return;
              closeTaskKind();
              onReplaceTask(append, type);
            }}>{label}</button>)}
        </div>
      </div>}
      {canDeleteTask && <button type="button" class="canvas-delete-task danger" ref={deleteTaskButton}
        // A gesture that starts on the diagram can still move across this button.
        onPointerDown={event => event.stopPropagation()}
        onKeyDown={event => {
          if (!event.ctrlKey && !event.metaKey) event.stopPropagation();
          if (event.key === 'Enter' && event.repeat) event.preventDefault();
        }}
        onClick={() => {
          if (lasso.current || pan.current || drag.current?.moved) return;
          if (onDeleteTask?.()) stage.current?.focus({ preventScroll: true });
        }}
      >Delete task</button>}
    </div>
  </>;
}

function Compare() {
  const route = bpmn.readComparisonLink(location.hash);
  const [business, setBusiness] = useState(!!route);
  const [files, setFiles] = useState<(Document | null)[]>([null, null]);
  const [names, setNames] = useState(['', '']);
  const [error, setError] = useState('');
  const [view, setView] = useState('semantic');
  const [sources, setSources] = useState(['','']);
  const fileRequests = useRef([0, 0]);
  const result: DetailedDiff | null = useMemo(() => files[0] && files[1] ? bpmn.diffDetailed(files[0], files[1]) : null, [files]);
  return <main class="comparison">
    <h1>Compare diagrams</h1>
    {route && <p>Shared comparison settings. Select the same two local files in order. The link contains no files.</p>}
    <Profile active={business} change={setBusiness}/>
    <div class="compare-files">
      {['Before', 'After'].map((label, index) => <section class="panel compare-file" key={label}>
        <label class="file-button">{label}
          <input type="file" accept=".bpmn,.xml" aria-label={label + ' BPMN file'} onChange={async (event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (!file) return;
            const request = ++fileRequests.current[index];
            try {
              const source = await readBpmnFile(file);
              if (request !== fileRequests.current[index]) return;
              const parsed = bpmn.parse(source);
              setSources((old) => old.map((item,i) => index === i ? source : item));
              setFiles((old) => old.map((item, i) => index === i ? parsed : item));
              setNames((old) => old.map((item, i) => index === i ? file.name : item));
              setError('');
            } catch (error) {
              if (request === fileRequests.current[index]) setError(errorText(error));
            }
          }} />
        </label>
        <span>{names[index] || 'Choose a BPMN file'}</span>
      </section>)}
    </div>
    {error && <p role="alert" class="error">{error}</p>}
    {business && files[0] && files[1] ? <BusinessComparison key={JSON.stringify(files.map(f=>f?.xml))} before={files[0]} after={files[1]}/> : business && <div class="compare-files">{files.map((doc,i)=>doc ? <BusinessFlow key={i+names[i]} doc={doc}/> : <div key={i}/>)}</div>}
    {result && <>
      <div class="summary-row">
        {Object.entries(result).map(([key, changes]) =>
          <div key={key} class="panel summary-item"><strong>{changes.length}</strong><span>{key}</span></div>)}
      </div>
      <label>Difference view <select value={view} onChange={e => setView(e.currentTarget.value)}>
        <option value="semantic">Semantic</option><option value="geometry">Geometry</option><option value="xml">XML</option>
      </select></label>
      {view === 'geometry' && result.geometry.length === 0 && <p>No geometry changes.</p>}
      {view === 'xml' && <pre class="panel report xml-diff">{bpmn.diffXml(sources[0],sources[1]).join('\n')}</pre>}
      {view === 'semantic' && (result.added.length > 0 || result.removed.length > 0) && <section class="panel report">
        <h2>Element changes</h2>
        <ul>{result.added.map((id) => <li key={id}>Added {id}</li>)}{result.removed.map((id) => <li key={id}>Removed {id}</li>)}</ul>
      </section>}
      {(['semantic', 'geometry'] as const).map((name) => view === name && result[name].length > 0 && <section class="panel report" key={name}>
        <h2>{name === 'semantic' ? 'Semantic changes' : 'Geometry changes'}</h2>
        <div class="table-wrap"><table><thead><tr><th>Element</th>{name === 'geometry' && <th>DI identity</th>}<th>Property</th><th>Before</th><th>After</th></tr></thead>
          <tbody>{result[name].map((change, index) => <tr key={index}>
            <td>{change.id || 'Definitions'}{change.diagram_id && <small>{change.diagram_id}</small>}</td>
            {'di_key' in change && <td>{change.di_key}<small>{change.di_kind}</small></td>}
            {(change.property === '$conditionalBranchOrder' || change.property === '$branchSelectionOrder') &&
              Array.isArray(change.before) && Array.isArray(change.after)
              ? <><td>{change.property === '$branchSelectionOrder' ? 'Branch selection order' : 'Conditional branch order'}</td>
                  <td>{change.before.join(' → ')}</td><td>{change.after.join(' → ')}</td></>
              : <><td>{change.property}</td><td>{JSON.stringify(change.before)}</td><td>{JSON.stringify(change.after)}</td></>}
          </tr>)}</tbody>
        </table></div>
      </section>)}
    </>}
  </main>;
}

type ExecutableValue = '' | 'true' | 'false';

function executableValue(rawValue: string | undefined): ExecutableValue | 'invalid' {
  if (rawValue === undefined) return '';
  const token = rawValue.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
  if (token === 'true' || token === '1') return 'true';
  if (token === 'false' || token === '0') return 'false';
  return 'invalid';
}

function ProcessExecutableSelect({ rawValue, onSave }: {
  rawValue: string | undefined;
  onSave: (value: ExecutableValue) => void;
}) {
  const initialValue = executableValue(rawValue);
  const [draft, setDraft] = useState(initialValue);
  const invalid = draft === 'invalid';
  return <form class="property-field" onSubmit={(event) => {
    event.preventDefault();
    if (draft !== 'invalid') onSave(draft);
  }}>
    <label>isExecutable
      <select name="property" value={draft} aria-invalid={invalid || undefined}
        aria-describedby={invalid ? 'process-executable-help' : undefined}
        onChange={(event) => {
          const value = event.currentTarget.value;
          if (value === '' || value === 'true' || value === 'false') setDraft(value);
        }}>
        {initialValue === 'invalid' && <option value="invalid" disabled>Invalid</option>}
        <option value="">Unspecified</option>
        <option value="true">Yes</option>
        <option value="false">No</option>
      </select>
    </label>
    <button type="submit" aria-label="Save isExecutable" disabled={invalid}>Save</button>
    {invalid && <small id="process-executable-help">Choose Unspecified, Yes, or No to replace the invalid value.</small>}
  </form>;
}

function App() {
  const [revision, setRevision] = useState('');
  const [busy, setBusy] = useState(false);
  const [localStatus, setLocalStatus] = useState('');
  useEffect(() => { if (localKey) void reloadLocal(); }, []);

  async function reloadLocal() {
    const before = editorRef.current.state().xml;
    setBusy(true);
    try {
      const data = await localDocument();
      if (editorRef.current.state().xml !== before) {
        setLocalStatus('Edits made during reload. Retry when ready.');
        return;
      }
      if (replaceDocument(data.xml, fileName(data.name), 'Open')) {
        setRevision(data.revision);
        setLocalStatus('Loaded from disk');
      }
    } catch (error) {
      setLocalStatus(errorText(error));
    } finally { setBusy(false); }
  }

  async function saveLocal() {
    setBusy(true);
    const xml = editorRef.current.state().xml;
    try {
      const saved = await localDocument({ revision, xml });
      setRevision(saved.revision);
      checkpointXml.current = xml;
      const current = editorRef.current.state().xml;
      syncBeforeUnload(current);
      setLocalStatus(current === xml ? 'Saved to disk' : 'Saved. New edits pending.');
    } catch (error) {
      setLocalStatus(errorText(error));
    } finally { setBusy(false); }
  }

  const [business, setBusiness] = useState(false);
  const [editor, setEditor] = useState(() => bpmn.createEditor(bpmn.layout(bpmn.parse(import.meta.env.MODE === 'local-cli' ? EMPTY : sample))));
  const [state, setState] = useState<EditorState>(() => editor.state());
  const editorRef = useRef(editor);
  const checkpointXml = useRef(state.xml);
  useLayoutEffect(() => () => window.removeEventListener('beforeunload', confirmBeforeUnload), []);
  const [filename, setFilename] = useState(import.meta.env.MODE === 'local-cli' ? 'Local document' : 'Request intake');
  const [mode, setMode] = useState<Mode>(bpmn.readComparisonLink(location.hash) ? 'Compare' : 'Modeler');
  const [svgExportOpen, setSvgExportOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('properties');
  const [diagramKey, setDiagramKey] = useState('');
  const [generation, setGeneration] = useState(0);
  const [selection, setSelection] = useState<SelectionItem[]>([]);
  const selectionRef = useRef(selection);
  const [processSettingsSelection, setProcessSettingsSelectionState] = useState<ProcessSettingsSelection>('');
  const processSettingsRef = useRef<ProcessSettingsSelection>('');
  function setProcessSettingsSelection(target: ProcessSettingsSelection) {
    processSettingsRef.current = target;
    setProcessSettingsSelectionState(target);
  }
  const [clipboard, setClipboard] = useState({ xml: '', pastes: 0 });
  const selectedDi = selection.length === 1 ? selection[0].key : '';
  const [message, setMessage] = useState('');
  const [error, setAppError] = useState<{ text: string; source: 'document' | 'open' } | null>(null);
  function setError(text: string, source: 'document' | 'open' = 'document') {
    setAppError(text ? { text, source } : null);
  }
  const [editLabel, setEditLabel] = useState('');
  const [labelDraft, setLabelDraft] = useState('');
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');
  const [connectionType, setConnectionType] = useState<'SequenceFlow' | 'MessageFlow' | 'Association'>('SequenceFlow');
  const [reconnect, setReconnect] = useState<ReconnectOwner | null>(null);
  const reconnectRef = useRef(reconnect);
  const [reconnectOccurrence, setReconnectOccurrence] = useState('');
  const connectionDetails = useRef<HTMLDetailsElement>(null);
  const connectionSummary = useRef<HTMLElement>(null);
  const [showLint, setShowLint] = useState(false);
  const [simulation, setSimulation] = useState<SimulationState | null>(null);
  const [serial, setSerial] = useState('');
  const [choice, setChoice] = useState('');
  const [inclusiveChoices, setInclusiveChoices] = useState<string[]>([]);
  const [boundaryChoice, setBoundaryChoice] = useState('');
  const simulator = useRef<Simulator | null>(null);
  const [templates, setTemplates] = useState(() => new Map<string, Template>());
  // File reads can finish between renders. Commit against this Map, then publish it for rendering.
  const templateCatalog = useRef(templates);
  const templateApplyTokens = useRef(new Map<string, symbol>());
  const pendingTemplateApplies = useRef(new Set<{ editor: Editor; id: string }>());
  const nameInput = useRef<HTMLInputElement>(null);
  const annotationInput = useRef<HTMLTextAreaElement>(null);
  const selectionTitle = useRef<HTMLHeadingElement>(null);
  const propertyFocus = useRef('');
  const importRequest = useRef(0);
  const [simulationProcess, setSimulationProcess] = useState('');
  const [simulationStart, setSimulationStart] = useState('');
  const [startedSimulationProcess, setStartedSimulationProcess] = useState('');
  const canvas = useRef<HTMLElement>(null);

  const editable = mode === 'Modeler';
  const preview = useMemo(() => state.model.elements.some((e) => e.type_name === 'bpmndi:BPMNDiagram') ? state : bpmn.layout(state), [state]);
  const details = useMemo(() => editor.drawDetailed(diagramKey || undefined), [editor, state, diagramKey]);
  const drawing = details.drawing;
  const activeProcessId = useMemo(() => mode !== 'Compare' ? activeProcess(state, preview, details, diagramKey) : undefined,
    [mode, state, preview, details, diagramKey]);
  const processSettingsId = editable ? activeProcessId : undefined;
  const savePreviewLayout = useMemo(() => canSavePreviewLayout(state, preview, details, processSettingsId),
    [state, preview, details, processSettingsId]);
  const poolProcessSettings = useMemo(() => editable && preview === state
    ? selectedPoolProcessSettings(state, details, diagramKey, selection) : undefined,
    [editable, state, preview, details, diagramKey, selection]);
  const pinnedPoolProcessSettings = useMemo(() => {
    if (!editable || preview !== state || typeof processSettingsSelection === 'string') return;
    const current = selectedPoolProcessSettings(state, details, diagramKey, [processSettingsSelection]);
    if (samePoolProcessSettings(processSettingsSelection, current)) return current;
  }, [editable, state, preview, details, diagramKey, processSettingsSelection]);
  const displayedPoolProcessSettings = poolProcessSettings ?? pinnedPoolProcessSettings;
  const settingsProcess = processSettingsSelection === processSettingsId ? processSettingsId
    : pinnedPoolProcessSettings?.processId;
  const selected = settingsProcess ?? (selection.length === 1 ? selection[0].id : '');
  const arrangeShapeKeys = useMemo(() => [...new Set(selection.flatMap(item => {
    const index = item.key ? details.shape_keys.indexOf(item.key) : details.drawing.shapes.findIndex(s => s.id === item.id);
    return index >= 0 ? [details.shape_keys[index]] : [];
  }))], [details, selection]);
  const svg = useMemo(() => editor.renderSvgDetailed(diagramKey || undefined), [editor, state, diagramKey]);
  const lint = useMemo(() => editor.lint({ rules: { [xorFlowOrderRule]: 'warning' } }), [editor, state]);
  const issues = [...state.diagnostics, ...drawing.diagnostics, ...lint];
  const lintIds = new Set(showLint ? issues.flatMap((issue) => issue.element_id ? [issue.element_id] : []) : []);
  const tokenIds = new Set(simulation?.tokens.map((token) => token.at));
  const elements = state.model.elements;
  const processes = elements.filter((e) => e.type_name === 'bpmn:Process' && e.id);
  const implicitSimProcess = simulation ? startedSimulationProcess : activeProcessId;
  const simProcess = simulationProcess || implicitSimProcess || processes[0]?.id || '';
  const simStarts = elements.filter((e) => e.type_name === 'bpmn:StartEvent' && e.id && e.parent !== undefined && elements[e.parent]?.id === simProcess);
  const startId = simulationStart || simStarts[0]?.id;
  const preflight = useMemo(() => tab === 'simulation' && simProcess ? bpmn.validateSimulation(state, simProcess, startId) : [], [tab, state, simProcess, startId]);
  const byId = new Map(elements.flatMap((entry) => entry.id ? [[entry.id, entry] as const] : []));
  const visible = [
    ...drawing.shapes.map((shape, index) => ({ id: shape.id, key: details.shape_keys[index] })),
    ...drawing.edges.map((edge, index) => ({ id: edge.id, key: details.edge_keys[index] })),
  ];
  const representationCounts = new Map<string, number>();
  for (const { id } of visible) representationCounts.set(id, (representationCounts.get(id) ?? 0) + 1);
  const entry = byId.get(selected);
  let templateApplyToken: symbol | undefined;
  if (entry && editable && !settingsProcess && tab === 'properties') {
    const tokens = templateApplyTokens.current;
    templateApplyToken = tokens.get(selected);
    if (templateApplyToken === undefined) {
      templateApplyToken = Symbol();
      tokens.set(selected, templateApplyToken);
    }
  }
  const savedAnnotationBody = entry?.type_name === 'bpmn:TextAnnotation' ? annotationBody(elements, entry) : undefined;
  const { canAddBoundaryTimer, boundaryTimerMinutes } = useMemo(
    () => {
      if (!editable || tab !== 'properties' || entry?.type_name !== 'bpmn:BoundaryEvent') {
        return { canAddBoundaryTimer: false, boundaryTimerMinutes: null };
      }
      const boundaryTimerMinutes = editor.boundaryTimerMinutes(selected);
      return { canAddBoundaryTimer: boundaryTimerMinutes === null && editor.canAddBoundaryTimer(selected), boundaryTimerMinutes };
    },
    [editor, state, editable, tab, selected, entry?.type_name],
  );
  const defaultFlowCommand = entry?.type_name === 'bpmn:UserTask' ? 'setUserTaskDefault' : 'setGatewayDefault';
  const defaultFlow = useMemo(() => {
    if (!editable || tab !== 'properties') return null;
    if (entry?.type_name === 'bpmn:UserTask') return editor.userTaskDefaultOptions(selected);
    if (entry?.type_name === 'bpmn:ExclusiveGateway') return editor.gatewayDefaultOptions(selected);
    return null;
  }, [editor, state, editable, tab, selected, entry?.type_name]);
  const { currentMessage, messageOptions } = useMemo(() => {
    if (!editable || tab !== 'properties' || entry?.type_name !== 'bpmn:IntermediateCatchEvent') {
      return { currentMessage: null, messageOptions: null };
    }
    const rebinding = editor.messageRebindingOptions(selected);
    return {
      currentMessage: rebinding?.current ?? null,
      messageOptions: rebinding?.alternatives ?? editor.messageBindingOptions(selected),
    };
  }, [editor, state, editable, tab, selected, entry?.type_name]);
  const selectionShape = selectedDi ? drawing.shapes[details.shape_keys.indexOf(selectedDi)] : drawing.shapes.find((shape) => shape.id === selected);
  const semanticParent = entry?.parent === undefined ? undefined : elements[entry.parent];
  const canGrowSubprocess = Boolean(selectedDi && selectionShape && semanticParent?.id &&
    /^bpmn:[A-Za-z]*Task$/.test(entry?.type_name ?? '') &&
    drawing.shapes.some(shape => shape.id === semanticParent.id && shape.kind === 'subprocess' && shape.expanded));

  const laneDestinations = (() => {
    if (!selectedDi || !selectionShape || !semanticParent ||
        !/^bpmn:([A-Za-z]*Task|CallActivity|SubProcess|Transaction|AdHocSubProcess)$/.test(entry?.type_name ?? '') ||
        selection.length !== 1 || representationCounts.get(selected) !== 1) return [];
    const isLeafLane = (e: Element, index: number) => e.type_name === 'bpmn:Lane' &&
      !elements.some(child => child.parent === index && child.tag === 'childLaneSet');
    const memberships = state.model.references.filter(r =>
      r.property === 'flowNodeRef' && r.target !== undefined && elements[r.target] === entry &&
      isLeafLane(elements[r.owner], r.owner));
    if (memberships.length !== 1) return [];
    const lane = elements[memberships[0].owner];
    if (!lane.id || representationCounts.get(lane.id) !== 1) return [];
    function container(e: Element) {
      while (e.parent !== undefined && ['bpmn:LaneSet', 'bpmn:Lane'].includes(e.type_name)) {
        e = elements[e.parent];
      }
      return e;
    }
    if (container(lane) !== semanticParent) return [];
    return elements.flatMap((e, i) => {
      if (!e.id || e === lane || !isLeafLane(e, i) || representationCounts.get(e.id) !== 1) return [];
      const owner = container(e);
      if (owner !== semanticParent && (owner.type_name !== 'bpmn:Process' || semanticParent.type_name !== 'bpmn:Process')) return [];
      const shape = drawing.shapes.find(shape => shape.id === e.id);
      return shape ? [{ id: e.id, name: displayName(e), shape }] : [];
    });
  })();

  const edgeIndex = selectedEdgeIndex(details, { id: selected, key: selectedDi });
  const selectionEdge = drawing.edges[edgeIndex];
  function associationSources(association?: Element) {
    if (!association || !['bpmn:DataInputAssociation', 'bpmn:DataOutputAssociation'].includes(association.type_name)) return [];
    const owner = elements.indexOf(association);
    const references = state.model.references.filter((ref) => ref.owner === owner && ref.property === 'sourceRef');
    let next = 0;
    return elements.filter((element) => element.parent === owner && element.uri === MODEL && element.tag === 'sourceRef')
      .map((element) => {
        const text = element.text.trim();
        const resolved = text ? references[next++]?.target : undefined;
        return { text, id: resolved === undefined ? '' : elements[resolved]?.id ?? '' };
      });
  }
  const selectedSources = associationSources(entry);
  const reconnectEntry = reconnect ? byId.get(reconnect.id) : undefined;
  const reconnectSources = reconnectEntry?.type_name === 'bpmn:DataInputAssociation' ? associationSources(reconnectEntry) : [];
  const requireSourceOccurrence = reconnectSources.length > 1;
  const outputOwner = entry?.type_name === 'bpmn:DataOutputAssociation' && entry.parent !== undefined
    ? elements[entry.parent] : undefined;
  const outputPorts = outputOwner ? elements.filter((candidate) => {
    if (candidate.type_name !== 'bpmn:DataOutput' || !candidate.id || candidate.parent === undefined) return false;
    const parent = elements[candidate.parent];
    return parent === outputOwner || (parent.type_name === 'bpmn:InputOutputSpecification' &&
      parent.parent !== undefined && elements[parent.parent] === outputOwner);
  }) : [];

  const appliedTemplateId = value(entry, 'modelerTemplate', TEMPLATE_URI);
  const appliedTemplateVersion = value(entry, 'modelerTemplateVersion', TEMPLATE_URI);
  const currentTemplate = templates.get(templateKey(appliedTemplateId, appliedTemplateVersion));
  const templateUpdates = useMemo(() => currentTemplate && selected
    ? [...templates.values()].filter(template => template.id === appliedTemplateId &&
      typeof template.version === 'number' && template.version > (appliedTemplateVersion === '' ? -1 : Number(appliedTemplateVersion)) &&
      bpmn.templateCompatible(state, selected, template)).sort((a, b) => Number(a.version) - Number(b.version))
    : [], [templates, currentTemplate, state, selected]);
  const boundTemplateFields = useMemo(() => currentTemplate && selected
    ? editor.templateFields(selected, currentTemplate) : [], [editor, state, selected, currentTemplate]);

  const rawExecutable = settingsProcess ? entry?.attributes.find(attribute =>
    attribute.uri === '' && attribute.name === 'isExecutable')?.value : undefined;
  const propertyFields = entry && !settingsProcess ? editor.properties(selected).filter(field => field.key !== 'name') : [];
  const append = useMemo(
    () => editable && entry && selectionShape
      ? canvasAppendSource(entry, selectionShape, selectedDi, preview, details) : undefined,
    [editable, entry, selectionShape, selectedDi, preview, details],
  );
  const token = simulation?.tokens.find((item) => String(item.serial) === serial) ?? simulation?.tokens[0];
  const outgoing = token ? state.model.references.flatMap((reference) => {
    const flow = elements[reference.owner];
    return reference.property === 'sourceRef' && flow.type_name === 'bpmn:SequenceFlow' &&
      reference.target !== undefined && elements[reference.target]?.id === token.at ? [flow] : [];
  }) : [];
  const boundaryTargets = simulation ? simulator.current?.boundaryTargets() ?? [] : [];

  useLayoutEffect(() => { if (editLabel) (annotationInput.current ?? nameInput.current)?.focus(); }, [editLabel]);
  useLayoutEffect(() => {
    if (reconnect && connectionDetails.current) connectionDetails.current.open = true;
  }, [reconnect, tab, editable]);
  useLayoutEffect(() => {
    if (tab === 'properties' && selected && propertyFocus.current === selected) {
      propertyFocus.current = '';
      selectionTitle.current?.focus();
    }
  }, [selected, tab, settingsProcess]);

  function stopSimulation() {
    simulator.current?.dispose();
    simulator.current = null;
    setSimulation(null);
    setStartedSimulationProcess('');
    setSerial('');
    setChoice('');
    setInclusiveChoices([]);
    setBoundaryChoice('');
  }

  function resetConnection() {
    reconnectRef.current = null;
    setReconnect(null);
    setReconnectOccurrence('');
    setSource('');
    setTarget('');
  }

  function updateSelection(items: SelectionItem[]) {
    selectionRef.current = items;
    const owner = reconnectRef.current;
    if (owner && !ownsReconnect(owner, items, details)) resetConnection();
    setEditLabel(id => items.length === 1 && items[0].id === id ? id : '');
    setSelection(items);
  }

  function updateDocumentState(next: EditorState, defaultDetails?: DetailedDrawing) {
    syncBeforeUnload(next.xml);
    const tokens = templateApplyTokens.current;
    const pending = pendingTemplateApplies.current;
    // Invalidate removed targets synchronously, even if Undo restores them before rendering.
    if (tokens.size || pending.size) {
      const present = new Set(next.model.elements.map(entry => entry.id));
      for (const id of tokens.keys()) {
        if (!present.has(id)) tokens.delete(id);
      }
      for (const request of pending) {
        if (!present.has(request.id)) pending.delete(request);
      }
    }
    const owner = reconnectRef.current;
    if (owner) {
      if (!next.model.elements.some(entry => entry.id === owner.id)) {
        resetConnection();
      } else {
        const fallback = defaultDetails ?? editor.drawDetailed();
        const requested = owner.requestedDiagram;
        // Undo and redo can replace a generated diagram while keeping its semantic edge.
        const ownerDetails = !requested ? fallback
          : fallback.diagram_keys.includes(requested) ? editor.drawDetailed(requested) : undefined;
        if (!ownerDetails || !ownsReconnect(owner, selectionRef.current, ownerDetails)) resetConnection();
      }
    }
    const settings = processSettingsRef.current;
    if (typeof settings !== 'string') {
      const current = selectedPoolProcessSettings(next, editor.drawDetailed(diagramKey || undefined), diagramKey, [settings]);
      if (!samePoolProcessSettings(settings, current)) setProcessSettingsSelection('');
    }
    setState(next);
  }

  function select(id: string, key = '', additive = false) {
    setProcessSettingsSelection('');
    const current = selectionRef.current;
    const previous = additive && current.find(item => key && item.key ? item.key === key : item.id === id);
    updateSelection(!id ? [] : !additive ? [{ id, key }]
      : previous ? current.filter(item => item !== previous) : [...current, { id, key }]);
  }

  function armReconnect() {
    if (!selectionEdge || editor !== editorRef.current) return;
    const owner = { id: selected, key: details.edge_keys[edgeIndex], diagramKey: details.diagram_key, requestedDiagram: diagramKey };
    if (!ownsReconnect(owner, selectionRef.current, editor.drawDetailed(diagramKey || undefined))) return;
    reconnectRef.current = owner;
    setReconnect(owner);
    setReconnectOccurrence('');
    setSource(entry?.type_name === 'bpmn:DataInputAssociation' && selectedSources.length > 1 ? '' : selectionEdge.source_id ?? '');
    setTarget(selectionEdge.target_id ?? '');
  }

  function openProcessSettings(id: string) {
    if (settingsProcess === id && tab === 'properties') {
      selectionTitle.current?.focus();
      return;
    }
    select('');
    setProcessSettingsSelection(id);
    propertyFocus.current = id;
    setTab('properties');
  }

  function openPoolProcessSettings(owner: PoolProcessSettings) {
    if (!editable || editor !== editorRef.current) return;
    if (pinnedPoolProcessSettings && samePoolProcessSettings(owner, pinnedPoolProcessSettings) && tab === 'properties') {
      selectionTitle.current?.focus();
      return;
    }
    const pinned = processSettingsRef.current;
    const items = typeof pinned !== 'string' && samePoolProcessSettings(pinned, owner)
      ? [pinned] : selectionRef.current;
    if (!samePoolProcessSettings(owner, selectedPoolProcessSettings(editor.state(),
      editor.drawDetailed(diagramKey || undefined), diagramKey, items))) return;
    select('');
    setProcessSettingsSelection(owner);
    propertyFocus.current = owner.processId;
    setTab('properties');
  }

  function saveProcessExecutable(target: ProcessSettingsSelection, id: string, value: string) {
    if (!editable || editor !== editorRef.current || !target || target !== processSettingsRef.current) return;
    if (typeof target === 'string') {
      if (target !== id) return;
    } else {
      const current = editor.state();
      if (target.processId !== id || !samePoolProcessSettings(target, selectedPoolProcessSettings(current,
        editor.drawDetailed(diagramKey || undefined), diagramKey, [target]))) return;
      const raw = current.model.elements.find(element => element.id === id)?.attributes
        .find(attribute => attribute.uri === '' && attribute.name === 'isExecutable')?.value;
      if (executableValue(raw) === value) {
        selectionTitle.current?.focus();
        return;
      }
    }
    if (apply({ type: 'setProperty', id, property: 'isExecutable', value })) selectionTitle.current?.focus();
  }

  function edit(id: string, diKey = selected === id ? selectedDi : '') {
    const item = byId.get(id);
    if (!item) return;
    select(id, diKey);
    setLabelDraft(item.type_name === 'bpmn:TextAnnotation' ? annotationBody(elements, item) : value(item, 'name'));
    setTab('properties');
    setEditLabel(id);
  }

  function apply(command: Command, notice?: string, activeDiagram = diagramKey) {
    try {
      const next = activeDiagram ? editor.applyOnDiagram(command, activeDiagram) : editor.apply(command);
      stopSimulation();
      updateDocumentState(next);
      if (selectionRef.current.length > 1) updateSelection([]);
      setEditLabel('');
      setError('');
      setMessage(notice || 'Diagram updated');
      if (command.type === 'delete') select('');
      if (command.type === 'create' || command.type === 'append' || command.type === 'appendAuto' || command.type === 'connect' || command.type === 'reconnect' || command.type === 'reconnectDataSource') select(command.id);
      if (command.type === 'renameId') select(command.newId);
      return true;
    } catch (error) {
      setError(errorText(error));
      return false;
    }
  }

  function deleteSelectedElement() {
    if (!editable || !entry || settingsProcess || selection.length !== 1) return false;
    return apply({ type: 'delete', id: selected });
  }

  function address(diKey: string): DiAddress | undefined {
    return diKey && details.diagram_key ? { diagramKey: details.diagram_key, diKey } : undefined;
  }

  function applySelection(edit: () => EditorState) {
    try {
      const next = edit();
      stopSimulation();
      updateDocumentState(next);
      setEditLabel('');
      setError('');
      setMessage('Selection updated');
      return true;
    } catch (error) {
      setError(errorText(error));
      return false;
    }
  }

  function copySelection(cut: boolean) {
    const key = details.diagram_key;
    if (!key || !selection.length) return;
    const ids = [...new Set(selection.map(item => item.id))];
    try {
      const xml = cut ? editor.cutSelection(ids, key) : editor.copySelection(ids, key);
      setClipboard({ xml, pastes: 0 });
      if (cut) {
        stopSimulation();
        updateDocumentState(editor.state());
        select('');
      }
      setError('');
      setMessage(cut ? 'Selection cut' : 'Selection copied');
    } catch (error) { setError(errorText(error)); }
  }

  function pasteSelection() {
    const key = details.diagram_key;
    if (!key || !clipboard.xml) return;
    try {
      const offset = 32 * (clipboard.pastes + 1);
      const next = editor.pasteSelection(clipboard.xml, key, offset, offset);
      stopSimulation();
      updateDocumentState(next);
      select('');
      setClipboard({ ...clipboard, pastes: clipboard.pastes + 1 });
      setError('');
      setMessage('Selection pasted');
    } catch (error) { setError(errorText(error)); }
  }

  function arrangeSelection(mode: ArrangeMode) {
    const diagram = details.diagram_key;
    if (!diagram) return;
    try {
      const next = editor.arrangeSelection(arrangeShapeKeys, diagram, mode);
      if (next.xml !== state.xml) stopSimulation();
      updateDocumentState(next);
      setEditLabel('');
      setError('');
      setMessage(next.xml === state.xml ? 'Selection already arranged' : 'Selection arranged');
    } catch (error) { setError(errorText(error)); }
  }

  function moveSelection(dx: number, dy: number) {
    const keyForDiagram = details.diagram_key;
    if (!keyForDiagram) return;
    const shapes = selection.flatMap(item => {
      const index = item.key ? details.shape_keys.indexOf(item.key) : drawing.shapes.findIndex(shape => shape.id === item.id);
      return index === -1 ? [] : [{ shape: drawing.shapes[index], key: details.shape_keys[index] }];
    });
    if (!shapes.length) return;
    const hasNestedSelection = shapes.some(({ shape: parent }) =>
      ['pool', 'lane', 'subprocess'].includes(parent.kind) &&
      shapes.some(({ shape }) => shape !== parent &&
        shape.bounds.x >= parent.bounds.x && shape.bounds.y >= parent.bounds.y &&
        shape.bounds.x + shape.bounds.width <= parent.bounds.x + parent.bounds.width &&
        shape.bounds.y + shape.bounds.height <= parent.bounds.y + parent.bounds.height));
    if (hasNestedSelection) {
      setError('Select the container or its contents for a group move.');
      return;
    }
    // Moving a host already carries its boundary events along. Apply each
    // boundary's absolute target after the hosts so it cannot be moved twice.
    shapes.sort((a, b) => Number(a.shape.kind === 'boundary') - Number(b.shape.kind === 'boundary'));
    applySelection(() => editor.moveSelection(shapes.map(({ shape, key }) => ({
      diKey: key, x: shape.bounds.x + dx, y: shape.bounds.y + dy,
    })), keyForDiagram, { x: dx, y: dy }));
  }

  function deleteSelection() {
    const order = new Map(elements.map((item, index) => [item.id, index]));
    const ids = [...new Set(selection.map(item => item.id))];
    const edgeIds = new Set(drawing.edges.map(edge => edge.id));
    // Remove explicitly selected edges before their endpoints and descendants before parents.
    ids.sort((a, b) => Number(edgeIds.has(b)) - Number(edgeIds.has(a)) ||
      (order.get(b) ?? 0) - (order.get(a) ?? 0));
    const commands: Command[] = ids.map(id => ({ type: 'delete', id }));
    if (applySelection(() => details.diagram_key
      ? editor.applyBatchOnDiagram(commands, details.diagram_key) : editor.applyBatch(commands))) select('');
  }

  function moveGrowingSubprocess(point: Point) {
    const di = address(selectedDi);
    if (!di) return;
    try {
      const next = editor.moveTaskGrowingSubprocess(di, point);
      if (next.xml !== state.xml) stopSimulation();
      updateDocumentState(next);
      setEditLabel('');
      setError('');
      setMessage(next.xml === state.xml ? 'Position unchanged' : 'Task position updated');
    } catch (error) { setError(errorText(error)); }
  }

  function moveToLane(laneId: string, point: Point) {
    const di = address(selectedDi);
    if (!di || !laneDestinations.some(lane => lane.id === laneId)) {
      setError('Choose a destination lane.');
      return;
    }
    try {
      const next = editor.moveTaskToLane(di, laneId, point);
      stopSimulation();
      updateDocumentState(next);
      setEditLabel('');
      setError('');
      setMessage('Task moved to lane');
    } catch (error) { setError(errorText(error)); }
  }

  function move(id: string, point: Point, diKey = '') {
    if (selection.length > 1) {
      const shape = drawing.shapes[details.shape_keys.indexOf(diKey)];
      if (shape) moveSelection(point.x - shape.bounds.x, point.y - shape.bounds.y);
      return;
    }
    const di = address(diKey);
    apply(di ? { type: 'moveDi', ...di, ...point } : { type: 'move', id, ...point });
  }

  function history(direction: 'undo' | 'redo') {
    try {
      const next = editor[direction]();
      stopSimulation();
      const defaultDetails = editor.drawDetailed();
      updateDocumentState(next, defaultDetails);
      if (selection.length > 1 || !next.model.elements.some((e) => e.id === selected)) select('');
      else if (selectedDi.startsWith('#')) select(selected);
      if (!defaultDetails.diagram_keys.includes(diagramKey)) setDiagramKey('');
      setEditLabel('');
      setError('');
      setMessage(direction === 'undo' ? 'Edit undone' : 'Edit restored');
    } catch (error) { setError(errorText(error)); }
  }

  function hasUnsavedChanges(xml: string) {
    return xml !== checkpointXml.current;
  }

  function syncBeforeUnload(xml: string) {
    if (hasUnsavedChanges(xml)) window.addEventListener('beforeunload', confirmBeforeUnload);
    else window.removeEventListener('beforeunload', confirmBeforeUnload);
  }

  function confirmReplacement(action: 'New' | 'Open') {
    return !hasUnsavedChanges(editorRef.current.state().xml) || window.confirm(
      `You have unsaved BPMN changes. Choose OK to discard them and continue with ${action}, or Cancel to keep editing.`,
    );
  }

  function replaceDocument(xml: string, filename: string, action: 'New' | 'Open') {
    if (action === 'New' && !confirmReplacement(action)) return false;
    // Validate with the candidate editor so recoverable diagnostics still open normally.
    const next = bpmn.createEditor({ xml });
    let nextState: EditorState;
    try {
      next.draw();
      nextState = next.state();
    } catch (error) {
      next.dispose();
      throw error;
    }
    if (action === 'Open' && !confirmReplacement(action)) {
      next.dispose();
      return false;
    }
    templateApplyTokens.current.clear();
    pendingTemplateApplies.current.clear();
    editorRef.current.dispose();
    stopSimulation();
    editorRef.current = next;
    checkpointXml.current = nextState.xml;
    syncBeforeUnload(nextState.xml);
    setEditor(next);
    setState(nextState);
    setFilename(filename);
    setDiagramKey('');
    setSimulationProcess('');
    setSimulationStart('');
    setGeneration((value) => value + 1);
    resetConnection();
    updateSelection([]);
    setProcessSettingsSelection('');
    setEditLabel('');
    setError('');
    setMessage('Diagram opened');
    return true;
  }

  function freshId(base: string) {
    let i = 1;
    while (byId.has(base + '_' + i)) i++;
    return base + '_' + i;
  }

  function add(type: string, label: string) {
    const incompatibleOwner = 'Select a compatible process, subprocess or collaboration.';
    const active = drawingPlane(preview, details);
    const target = active && uniqueAttributeTarget(preview, active.planeIndex, 'bpmnElement');
    if (!active || target === undefined) { setError(incompatibleOwner); return; }
    const planeElements = preview.model.elements;
    const planeRoot = planeElements[target];
    const useParent = entry?.type_name === 'bpmn:SubProcess' && type !== 'BoundaryEvent';
    let parent: string | undefined;
    let placementPool: Shape | undefined;
    const poolSize = poolPaletteSize(type);
    if (type === 'Participant') {
      if (planeRoot.type_name === 'bpmn:Collaboration') parent = planeRoot.id;
    } else if (useParent) {
      parent = selected;
    } else if (type === 'BoundaryEvent') {
      if (entry?.parent !== undefined) parent = elements[entry.parent]?.id;
    } else if (planeRoot.type_name === 'bpmn:Process') {
      parent = planeRoot.id;
    } else if (planeRoot.type_name === 'bpmn:Collaboration' && planeRoot.uri === MODEL && planeRoot.parent === 0) {
      const participants = planeElements.flatMap((element, index) =>
        element.parent === target && element.uri === MODEL && element.type_name === 'bpmn:Participant' ? [index] : []);
      const multiPool = participants.length > 1;
      const ambiguous = `Cannot add a standalone ${label} on a collaboration diagram with multiple pools.`;
      const needPool = ambiguous + ' Select one visible pool with its own process and no lanes.';
      const item = multiPool && poolSize && selection.length === 1 ? selection[0] : undefined;
      const participant = multiPool
        ? (item?.key ? participants.find(index => planeElements[index].id === item.id) : undefined)
        : participants[0];
      if (multiPool && participant === undefined) { setError(poolSize ? needPool : ambiguous); return; }
      // Resolve the displayed collaboration's processRef in the participant's
      // own namespace scope, rather than deriving an owner from a selected task.
      if (participant !== undefined) {
        const processTarget = uniqueAttributeTarget(preview, participant, 'processRef');
        const process = processTarget === undefined ? undefined : planeElements[processTarget];
        if (processTarget !== undefined && process?.type_name === 'bpmn:Process' && process.uri === MODEL && process.parent === 0) {
          parent = process.id;
          if (multiPool && item) {
            const pool = visibleParticipantPool(preview, details, active.planeIndex, participant);
            const sharedOwner = preview.model.references.some(ref => ref.property === 'processRef' &&
              ref.target === processTarget && ref.owner !== participant && planeElements[ref.owner].uri === MODEL &&
              planeElements[ref.owner].type_name === 'bpmn:Participant');
            if (!pool || !isPoolSelection(details, pool, item) || sharedOwner ||
                explicitPoolHasLanes(planeElements, drawing, processTarget, pool)) { setError(needPool); return; }
            placementPool = pool;
          } else if (poolSize) {
            const laneSets = new Set(planeElements.flatMap((element, index) =>
              element.parent === processTarget && element.uri === MODEL && element.type_name === 'bpmn:LaneSet' ? [index] : []));
            const hasLanes = planeElements.some(element => element.parent !== undefined && laneSets.has(element.parent) &&
              element.uri === MODEL && element.type_name === 'bpmn:Lane') || drawing.shapes.some(shape => shape.kind === 'lane');
            if (!hasLanes) {
              placementPool = visibleParticipantPool(preview, details, active.planeIndex, participant);
              if (!placementPool) {
                setError(`Cannot place ${label} without one visible pool shape on this diagram.`);
                return;
              }
            }
          }
        } else if (multiPool) { setError(needPool); return; }
      }
    }
    if (!parent) { setError(incompatibleOwner); return; }
    const host = type === 'BoundaryEvent' ? selectionShape : undefined;
    const parentShape = useParent ? selectionShape : undefined;
    let position = {
      x: host ? host.bounds.x + host.bounds.width - 44 : parentShape ? parentShape.bounds.x + 30 : drawing.viewport.x + 70,
      y: host ? host.bounds.y + host.bounds.height - 18 : parentShape ? parentShape.bounds.y + 45 : drawing.viewport.y + drawing.viewport.height - 36,
    };
    if (placementPool && poolSize) {
      const rendered = canvas.current?.querySelector<SVGSVGElement>('.stage-drawing > svg');
      const free = poolPalettePosition(placementPool, drawing.shapes, poolSize, label, rendered);
      if (!free) {
        setError(`No free space in this pool for ${label}. Move existing elements or enlarge the pool, then try again.`);
        return;
      }
      position = free;
    }
    // Use the resolved drawing's address even when the diagram was selected implicitly.
    apply({ type: 'create', id: freshId(type), parent, elementType: type, name: label,
      ...position, attachedTo: host?.id }, label + ' added', active.key);
  }

  function keyboard(event: KeyboardEvent) {
    if (event.defaultPrevented || !editable || (event.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable]')) return;
    const command = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (command && (key === 'c' || key === 'x') && selection.length && window.getSelection()?.isCollapsed !== false) {
      event.preventDefault();
      copySelection(key === 'x');
    } else if (command && key === 'v' && clipboard.xml) {
      event.preventDefault();
      pasteSelection();
    } else if (command && key === 'z') {
      event.preventDefault();
      if (event.shiftKey ? state.canRedo : state.canUndo) history(event.shiftKey ? 'redo' : 'undo');
    } else if (command && key === 'y') {
      event.preventDefault();
      if (state.canRedo) history('redo');
    } else if (selection.length > 1 && event.key === 'Delete') {
      event.preventDefault();
      deleteSelection();
    } else if (selection.length > 1 && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      const step = event.shiftKey ? 20 : 4;
      moveSelection(event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0,
        event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0);
    } else if (selected && !settingsProcess && (event.key === 'Delete' || event.key === 'F2')) {
      event.preventDefault();
      if (event.key === 'Delete') apply({ type: 'delete', id: selected });
      else edit(selected);
    } else if (!settingsProcess && selectionShape && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      const distance = event.shiftKey ? 20 : 4;
      event.preventDefault();
      move(selected, {
        x: selectionShape.bounds.x + (event.key === 'ArrowLeft' ? -distance : event.key === 'ArrowRight' ? distance : 0),
        y: selectionShape.bounds.y + (event.key === 'ArrowUp' ? -distance : event.key === 'ArrowDown' ? distance : 0),
      }, selectedDi);
    }
  }

  function mergeCatalog(input: Json) {
    const next = new Map(templateCatalog.current);
    const definitions = Array.isArray(input) ? input : [input];
    for (const definition of definitions) {
      const issues = bpmn.validateTemplate(definition);
      if (!definition || typeof definition !== 'object' || Array.isArray(definition) || issues.length) {
        throw new Error(issues.map((issue) => issue.message).join('. ') || 'Invalid template definition');
      }
      const key = definitionKey(definition);
      const existing = next.get(key);
      if (!existing) {
        next.set(key, definition);
      } else if (templateFingerprint(existing) !== templateFingerprint(definition)) {
        throw new Error('Conflicting template definition for ' + definition.id + ' version ' + (definition.version ?? 'unversioned'));
      }
    }
    return next;
  }

  function publishCatalog(next: Map<string, Template>) {
    templateCatalog.current = next;
    setTemplates(next);
  }

  async function templateFile(file: File, id: string, token: symbol) {
    if (editor !== editorRef.current || templateApplyTokens.current.get(id) !== token ||
      !editor.state().model.elements.some(entry => entry.id === id)) return;
    const request = { editor, id };
    const pending = pendingTemplateApplies.current;
    const isCurrent = () => request.editor === editorRef.current && pending.has(request);
    pending.add(request);
    try {
      const text = await readFile(file);
      if (!isCurrent()) return;
      const input: Json = JSON.parse(text);
      const next = mergeCatalog(input);
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Choose one template definition to apply');
      const appliedKey = templateKey(appliedTemplateId, appliedTemplateVersion);
      const previous = templateCatalog.current.get(appliedKey);
      if (appliedTemplateId && !previous && definitionKey(input) !== appliedKey) {
        throw new Error('Load the exact applied template definition before changing it.');
      }
      if (apply({ type: 'applyTemplate', id, template: input, previous }, 'Template applied')) publishCatalog(next);
    } catch (error) {
      if (isCurrent()) setError(errorText(error));
    } finally {
      pending.delete(request);
    }
  }

  function beginSimulation() {
    try {
      stopSimulation();
      const next = bpmn.createSimulator(state, simProcess, startId);
      simulator.current = next;
      setStartedSimulationProcess(simProcess);
      setSimulation(next.state());
      setError('');
    } catch (error) { setError(errorText(error)); }
  }

  function step(trigger: boolean) {
    try {
      const options = inclusiveChoices.length && byId.get(token?.at ?? '')?.type_name === 'bpmn:InclusiveGateway'
        ? { serial: token?.serial, choices: inclusiveChoices }
        : { serial: token?.serial, choice: choice || undefined, trigger };
      const next = simulator.current?.step(options);
      if (next) {
        setSimulation(next);
        if (token && !next.tokens.some((t) => t.serial === token.serial)) {
          setSerial('');
          setChoice('');
          setInclusiveChoices([]);
        }
        setBoundaryChoice('');
      }
      setError('');
    } catch (error) { setError(errorText(error)); }
  }

  function triggerBoundary() {
    const target = boundaryTargets[Number(boundaryChoice)];
    if (!target || !simulator.current) return;
    try {
      const host = target.token_serial !== undefined ? { tokenSerial: target.token_serial } : { frameId: target.frame_id! };
      setSimulation(simulator.current.triggerBoundary(target.boundary_id, host));
      setSerial('');
      setChoice('');
      setInclusiveChoices([]);
      setBoundaryChoice('');
      setError('');
    } catch (error) { setError(errorText(error)); }
  }

  function diagnosticList(items: Diagnostic[]) {
    return <ul class="diagnostics">{items.map((issue, index) => <li key={index}>
      <button class={issue.severity} disabled={!issue.element_id} onClick={() => {
        select(issue.element_id ?? '');
        if (issue.code === xorFlowOrderRule && issue.element_id) {
          propertyFocus.current = issue.element_id;
          setTab('properties');
        }
      }}>
        <span>{issue.message}</span><small>{issue.element_id || issue.code}</small>
      </button>
    </li>)}</ul>;
  }

  useLayoutEffect(() => {
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  });

  const errorNotice = error && <div class="notice error" role="alert">
    {error.text}<button aria-label="Dismiss error" onClick={() => setError('')}>×</button>
  </div>;

  return <div class="app">
    <header class="topbar">
      <div class="brand"><span aria-hidden="true">◇</span>BPMN Workbench</div>
      <nav aria-label="Workspace">
        {(['Modeler', 'Viewer', 'Compare'] as const).map((item) =>
          <button key={item} aria-pressed={mode === item} onClick={() => {
            if (item !== 'Modeler') setProcessSettingsSelection('');
            setMode(item);
          }}>{item}</button>)}
        {mode === 'Viewer' && <Profile active={business} change={setBusiness}/>}
      </nav>
      <div class="file-actions">
        {localKey ? <>
          <span role="status" title={revision}>{localStatus === 'Saved to disk' && state.xml !== checkpointXml.current
            ? 'Unsaved edits' : localStatus}</span>
          <button disabled={busy} onClick={reloadLocal}>Reload from disk</button>
          <button class="primary" disabled={busy || !revision || state.xml === checkpointXml.current}
            onClick={saveLocal}>Save to disk</button>
        </> : <>
        <button onClick={() => {
          // Cancel keeps the current document, so an earlier read must not replace it later.
          importRequest.current++;
          if (replaceDocument(EMPTY, 'Untitled process', 'New')) setMode('Modeler');
        }}>New</button>
        <label class="file-button primary">Open BPMN<input type="file" accept=".bpmn,.xml" aria-label="Open BPMN"
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') importRequest.current++;
          }}
          onClick={() => { importRequest.current++; }} onChange={async (event) => {
          const request = ++importRequest.current;
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!file) return;
          try {
            const xml = await readBpmnFile(file);
            if (request !== importRequest.current) return;
            if (replaceDocument(xml, fileName(file.name), 'Open')) {
              setMode(current => current === 'Compare' ? 'Viewer' : current);
            }
          } catch (error) {
            if (request === importRequest.current) setError(errorText(error), 'open');
          }
        }} /></label>
        </>}
      </div>
    </header>
    {mode === 'Compare' ? <>
      {error?.source === 'open' && errorNotice}
      <Compare />
    </> : mode === 'Viewer' && business ? <main class="comparison">{errorNotice}<BusinessFlow key={generation} doc={state}/></main> : <>
      <div class="document-bar">
        <div class="document-title"><h1>{filename}</h1><span>{drawing.shapes.length} shapes · {drawing.edges.length} connections</span></div>
        <div class="document-actions">
          {details.diagram_keys.length > 1 && <label>Diagram <select aria-label="Diagram" value={details.diagram_key}
            onChange={(event) => { setDiagramKey(event.currentTarget.value); select(''); }}>
            {details.diagram_keys.map((key, index) => <option key={index} value={key} disabled={details.diagram_keys.indexOf(key) !== details.diagram_keys.lastIndexOf(key)}>{key.startsWith('#') ? 'Diagram ' + (index + 1) : key}</option>)}
          </select></label>}
          {processSettingsId && <button onClick={() => openProcessSettings(processSettingsId)}>Process settings</button>}
          {displayedPoolProcessSettings && <button onClick={() => openPoolProcessSettings(displayedPoolProcessSettings)}>
            Process settings for pool {displayName(byId.get(displayedPoolProcessSettings.id))}
          </button>}
          {editable && <div class="button-group">
            <button disabled={!state.canUndo} onClick={() => history('undo')}>Undo</button>
            <button disabled={!state.canRedo} onClick={() => history('redo')}>Redo</button>
          </div>}
          <button onClick={() => {
            download(filename + '.bpmn', state.xml, 'application/xml');
            if (!localKey) checkpointXml.current = state.xml;
            syncBeforeUnload(editorRef.current.state().xml);
          }}>BPMN ↓</button>
          <button onClick={() => {
            try {
              download(filename + '.interoperable.bpmn', bpmn.stringifyInteroperable(state), 'application/xml');
            } catch (error) {
              setError(errorText(error));
            }
          }}>Interoperable BPMN ↓</button>
          {savePreviewLayout && <button onClick={() => {
            try {
              download(filename + '.preview-layout.bpmn',
                bpmn.stringifyInteroperable(preview, { preserveDocumentation: true }), 'application/xml');
            } catch (error) {
              setError(errorText(error));
            }
          }}>Save BPMN with preview layout</button>}
          <button onClick={() => download(filename + '.svg', svg, 'image/svg+xml')}>SVG ↓</button>
          <button type="button" onClick={() => setSvgExportOpen(true)}>Interactive SVG…</button>
          {editable && <ModelEditor key={generation} elements={elements} selected={selected} apply={apply} error={error?.text}/>}
        </div>
      </div>
      {errorNotice}
      <main class="workspace">
        <aside class="sidebar panel" aria-label="Diagram elements">
          {editable && <section>
            <h2>Add elements</h2>
            <div class="palette">{palette.map(([type, label, glyph]) =>
              <button key={type} onClick={() => add(type, label)}><span aria-hidden="true">{glyph}</span>{label}</button>)}
            </div>
          </section>}
          <section>
            <h2>Elements</h2>
            {visible.length ? <ul class="element-list">{visible.map(({ id, key }, index) => {
              const element = byId.get(id);
              return <li key={id + index}><button aria-pressed={selection.some(item => item.key ? item.key === key : item.id === id)}
                onClick={event => select(id, key, editable && (event.shiftKey || event.ctrlKey || event.metaKey))}
                onDblClick={() => editable && edit(id, key)}><span>{displayName(element)}</span><small>{typeName(element)}{(representationCounts.get(id) ?? 0) > 1 ? ' · ' + key : ''}</small></button></li>;
            })}</ul> : <p class="muted">This diagram is empty.</p>}
          </section>
        </aside>
        <section ref={canvas} class="canvas panel" aria-label="BPMN drawing">
          <Diagram drawing={drawing} shapeKeys={details.shape_keys} edgeKeys={details.edge_keys} svg={svg} selection={selection} lintIds={lintIds} tokenIds={tokenIds}
            editable={editable} onSelect={select} onSelectArea={items => { setProcessSettingsSelection(''); updateSelection(items); }} onEdit={edit}
            onMove={move} append={append} onAppend={({ source, diagramKey }) => apply({
              type: 'appendAuto', source, id: freshId('UserTask'), flowId: freshId('SequenceFlow'), elementType: 'UserTask',
            }, 'User task appended', diagramKey)}
            onReplaceTask={({ source, diagramKey }, type) =>
              apply({ type: 'replaceTask', id: source, elementType: type }, 'Task type changed', diagramKey)}
            onDeleteTask={append?.taskType && selection.length === 1 && !settingsProcess ? deleteSelectedElement : undefined}
            diagramKey={generation + ':' + diagramKey} />
          <div class="canvas-footer"><span>{selection.length > 1 ? selection.length + ' selected' : selected ? displayName(entry) : 'Nothing selected'}</span>
            <span role="status">{message || (editable ? 'Drag to move · F2 to rename' : 'Drag the background to pan')}</span></div>
        </section>
        <aside class="inspector panel" aria-label="Inspector">
          <div class="tabs" aria-label="Inspector sections">
            {(['properties', 'lint', 'simulation', 'webmcp'] as const).map((item) =>
              <button key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>
                {item === 'properties' ? 'Properties' : item === 'lint' ? 'Lint (' + issues.length + ')' : item === 'simulation' ? 'Simulate' : 'WebMCP'}
              </button>)}
          </div>
          {tab === 'properties' && <section class="inspect-content">
            {editable && (selection.length > 0 || clipboard.xml) && <div class="button-group" aria-label="Clipboard">
              <button disabled={!selection.length} onClick={() => copySelection(false)}>Copy selection</button>
              <button disabled={!selection.length} onClick={() => copySelection(true)}>Cut selection</button>
              <button disabled={!clipboard.xml} onClick={pasteSelection}>Paste selection</button>
            </div>}
            {editable && arrangeShapeKeys.length >= 2 && <details>
              <summary>Arrange selection</summary>
              <div class="button-group">
                <button onClick={() => arrangeSelection('alignLeft')}>Align left</button>
                <button onClick={() => arrangeSelection('alignTop')}>Align top</button>
                <button disabled={arrangeShapeKeys.length < 3} onClick={() => arrangeSelection('distributeHorizontal')}>Distribute horizontally</button>
                <button disabled={arrangeShapeKeys.length < 3} onClick={() => arrangeSelection('distributeVertical')}>Distribute vertically</button>
              </div>
            </details>}
            {entry ? <>
              <div class="selection-title"><h2 ref={selectionTitle} tabIndex={-1}>{displayName(entry)}</h2><span>{typeName(entry)} · {entry.id}</span></div>
              {(canAddBoundaryTimer || boundaryTimerMinutes !== null) && <form class="stack"
                key={selected + '-boundary-timer-' + (boundaryTimerMinutes ?? 'new')} onSubmit={(event) => {
                event.preventDefault();
                const minutes = String(new FormData(event.currentTarget).get('minutes') ?? '');
                if (minutes === boundaryTimerMinutes) {
                  setError('');
                  selectionTitle.current?.focus();
                  return;
                }
                const updating = boundaryTimerMinutes !== null;
                if (apply({ type: updating ? 'updateBoundaryTimer' : 'addBoundaryTimer', id: selected, minutes },
                  updating ? 'Boundary timer updated' : 'Boundary timer added')) {
                  selectionTitle.current?.focus();
                }
              }}>
                <label>Timer duration (minutes)<input name="minutes" type="text" inputMode="numeric"
                  defaultValue={boundaryTimerMinutes ?? ''} aria-describedby="boundary-timer-minutes-help" required /></label>
                <small id="boundary-timer-minutes-help">Enter 1–1440 using digits 0–9, with no leading zeros.</small>
                <button type="submit">{boundaryTimerMinutes === null ? 'Add boundary timer' : 'Update boundary timer'}</button>
              </form>}
              {defaultFlow && <details open key={selected + '-default-flow'}>
                <summary>Default sequence flow</summary>
                <p>Current default {defaultFlow.current
                  ? flowChoiceLabel(defaultFlow.current)
                  : defaultFlow.reference === undefined ? 'None' : `Unavailable reference (${defaultFlow.reference || 'empty'})`}</p>
                {defaultFlow.alternatives.length > 0 && <form class="stack" key={state.xml} onSubmit={(event) => {
                  event.preventDefault();
                  const flowId = new FormData(event.currentTarget).get('flowId');
                  if (typeof flowId === 'string' && flowId &&
                    apply({ type: defaultFlowCommand, id: selected, flowId }, 'Default flow saved')) {
                    selectionTitle.current?.focus();
                  }
                }}>
                  <label>Outgoing sequence flow<select name="flowId" required defaultValue="">
                    <option value="">Choose a flow</option>
                    {defaultFlow.alternatives.map(flow =>
                      <option key={flow.id} value={flow.id}>{flowChoiceLabel(flow)}</option>)}
                  </select></label>
                  <button type="submit">Save default flow</button>
                </form>}
                {defaultFlow.reference !== undefined && <button type="button" onClick={() => {
                  if (apply({ type: defaultFlowCommand, id: selected, flowId: null }, 'Default flow cleared')) {
                    selectionTitle.current?.focus();
                  }
                }}>Clear default flow</button>}
              </details>}
              {currentMessage && <p class="current-message">
                Current message <strong>{currentMessage.name}</strong> ({currentMessage.id})
              </p>}
              {editable && !settingsProcess && <>
                <form class="stack" key={'name-' + selected + state.xml} onSubmit={(event) => {
                  event.preventDefault();
                  const name = savedAnnotationBody === undefined
                    ? new FormData(event.currentTarget).get('name')?.toString() || ''
                    : annotationInput.current?.value ?? savedAnnotationBody;
                  if (name === savedAnnotationBody) {
                    setEditLabel('');
                    return;
                  }
                  apply({ type: 'setName', id: selected, name });
                }}>
                  <label>Name{savedAnnotationBody === undefined
                    ? <input ref={nameInput} name="name" value={editLabel === selected ? labelDraft : undefined}
                      defaultValue={value(entry, 'name')} onInput={(event) => setLabelDraft(event.currentTarget.value)} />
                    : <textarea class="annotation-body" ref={annotationInput} name="name" rows={3} value={editLabel === selected ? labelDraft : undefined}
                      defaultValue={savedAnnotationBody} onInput={(event) => setLabelDraft(event.currentTarget.value)} />}
                  </label>
                  <div class="button-group"><button type="submit">Save name</button>
                    <button type="button" class="danger" onClick={deleteSelectedElement}>Delete</button></div>
                </form>
                {selectionShape && <details key={'size-' + (selectedDi || selected)}>
                  <summary>Size and position</summary>
                  <form class="stack" key={'position-' + state.xml} onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    const position = { x: Number(form.get('x')), y: Number(form.get('y')) };
                    const action = event.submitter?.getAttribute('value');
                    if (action === 'grow') moveGrowingSubprocess(position);
                    else if (action === 'lane') moveToLane(String(form.get('laneId') ?? ''), position);
                    else move(selected, position, selectedDi);
                  }}>
                    <div class="field-pair">
                      <label>X<input type="number" name="x" step="any" defaultValue={selectionShape.bounds.x} required /></label>
                      <label>Y<input type="number" name="y" step="any" defaultValue={selectionShape.bounds.y} required /></label>
                    </div>
                    <div class="button-group">
                      <button>Move</button>
                      {canGrowSubprocess && <button value="grow">Move and expand subprocess</button>}
                    </div>
                    {laneDestinations.length > 0 && <>
                      <label>Destination lane<select name="laneId" onChange={(event) => {
                        const field = event.currentTarget;
                        const destination = laneDestinations.find(lane => lane.id === field.value);
                        if (!destination) return;
                        const x = field.form?.elements.namedItem('x');
                        const y = field.form?.elements.namedItem('y');
                        const bounds = destination.shape.bounds;
                        if (x instanceof HTMLInputElement) x.value = String(bounds.x + (bounds.width - selectionShape.bounds.width) / 2);
                        if (y instanceof HTMLInputElement) y.value = String(bounds.y + (bounds.height - selectionShape.bounds.height) / 2);
                      }}>
                        <option value="">Choose a lane</option>
                        {laneDestinations.map(lane => <option value={lane.id} key={lane.id}>{lane.name} · {lane.id}</option>)}
                      </select></label>
                      <button value="lane">Move to lane</button>
                    </>}
                  </form>
                  <form class="stack" key={state.xml} onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    const di = address(selectedDi);
                    const size = { width: Number(form.get('width')), height: Number(form.get('height')) };
                    apply(di ? { type: 'resizeDi', ...di, ...size } : { type: 'resize', id: selected, ...size });
                  }}>
                    <div class="field-pair">
                      <label>Width<input type="number" name="width" min="16" step="any" defaultValue={selectionShape.bounds.width} required /></label>
                      <label>Height<input type="number" name="height" min="16" step="any" defaultValue={selectionShape.bounds.height} required /></label>
                    </div>
                    <button>Resize</button>
                  </form>
                </details>}
                {selectionShape && entry.parent !== undefined && entry.type_name !== 'bpmn:EndEvent' &&
                  ['activity', 'start', 'intermediate', 'boundary', 'gateway', 'subprocess'].includes(selectionShape.kind) &&
                  <details key={selected + '-append'}>
                    <summary>Append connected task</summary>
                    <form class="stack" onSubmit={(event) => {
                      event.preventDefault();
                      const data = new FormData(event.currentTarget);
                      const elementType = String(data.get('taskType'));
                      const task = { source: selected, id: freshId(elementType), flowId: freshId('SequenceFlow'),
                        elementType, name: String(data.get('taskName')) };
                      if (event.submitter?.getAttribute('value') === 'auto') {
                        apply({ type: 'appendAuto', ...task });
                      } else {
                        apply({ type: 'append', ...task, x: Number(data.get('x')), y: Number(data.get('y')) });
                      }
                    }}>
                      <label>New task type<select name="taskType">{taskTypes.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
                      <label>New task name<input name="taskName" /></label>
                      <div class="field-pair">
                        <label>Append X<input type="number" name="x" step="any" defaultValue={selectionShape.bounds.x + selectionShape.bounds.width + 40} required /></label>
                        <label>Append Y<input type="number" name="y" step="any" defaultValue={selectionShape.bounds.y} required /></label>
                      </div>
                      <div class="button-group">
                        <button type="submit">Append task</button>
                        <button type="submit" value="auto" formNoValidate>Auto-place task</button>
                      </div>
                    </form>
                  </details>}
                {messageOptions !== null &&
                  <details key={selected + '-message'}>
                    <summary>{currentMessage ? 'Rebind message' : 'Bind message'}</summary>
                    {messageOptions.length > 0 && <form class="stack" key={'existing-' + (currentMessage?.id ?? '')} onSubmit={(event) => {
                      event.preventDefault();
                      const id = String(new FormData(event.currentTarget).get('messageId'));
                      if (apply({ type: currentMessage ? 'rebindMessage' : 'bindMessage', id: selected, binding: { kind: 'existing', id } },
                        currentMessage ? 'Message rebound' : 'Message bound')) {
                        selectionTitle.current?.focus();
                      }
                    }}>
                      <label>Existing message<select name="messageId" required defaultValue="">
                        <option value="">Choose a message</option>
                        {messageOptions.map(({ id, name }) => <option key={id} value={id}>{name} ({id})</option>)}
                      </select></label>
                      <button type="submit">{currentMessage ? 'Rebind to existing message' : 'Use existing message'}</button>
                    </form>}
                    <form class="stack" key={'new-' + (currentMessage?.id ?? '')} onSubmit={(event) => {
                      event.preventDefault();
                      const name = String(new FormData(event.currentTarget).get('messageName'));
                      if (apply({ type: currentMessage ? 'rebindMessage' : 'bindMessage', id: selected, binding: { kind: 'create', name } },
                        currentMessage ? 'Message created and rebound' : 'Message created and bound')) {
                        selectionTitle.current?.focus();
                      }
                    }}>
                      <label>New message name<input name="messageName" required /></label>
                      <button type="submit">{currentMessage ? 'Create and rebind message' : 'Create and bind message'}</button>
                    </form>
                  </details>}
                {taskTypes.some(([type]) => 'bpmn:' + type === entry.type_name) &&
                  <details key={selected + '-replace'}>
                    <summary>Replace task type</summary>
                    <form class="stack" key={entry.type_name} onSubmit={(event) => {
                      event.preventDefault();
                      apply({ type: 'replaceTask', id: selected, elementType: String(new FormData(event.currentTarget).get('taskType')) });
                    }}>
                      <label>Replacement type<select name="taskType" required defaultValue="">
                        <option value="">Choose a task type</option>
                        {taskTypes.filter(([type]) => 'bpmn:' + type !== entry.type_name).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                      </select></label>
                      <button>Replace task</button>
                    </form>
                  </details>}
                {selectionEdge && address(selectedDi) && selectionEdge.kind !== 'unsupported' &&
                  <details key={selectedDi + '-waypoints'}>
                    <summary>Edit waypoints</summary>
                    <form class="stack" key={state.xml} onSubmit={(event) => {
                      event.preventDefault();
                      const di = address(selectedDi);
                      if (!di) return;
                      const raw = String(new FormData(event.currentTarget).get('waypoints'));
                      const pairs = raw.trim().split(/\r?\n/).map((line) => line.trim().split(/\s*,\s*/));
                      if (pairs.some((pair) => pair.length !== 2 || pair.some((value) => !value || !Number.isFinite(Number(value))))) {
                        setError('Enter one x, y coordinate pair per line.');
                        return;
                      }
                      apply({ type: 'updateWaypoints', ...di, points: pairs.map(([x, y]) => ({ x: Number(x), y: Number(y) })) });
                    }}>
                      <label>Waypoints (x, y per line)<textarea name="waypoints" rows={5} required
                        defaultValue={selectionEdge.points.map(({ x, y }) => x + ', ' + y).join('\n')} /></label>
                      <button>Update waypoints</button>
                    </form>
                  </details>}
                {selectedSources.length > 0 && <details key={selected + '-sources'}>
                  <summary>Source references</summary>
                  <ol>{selectedSources.map((item, index) => <li key={index}>{item.text || 'Empty reference'}</li>)}</ol>
                  {outputPorts.length > 0 && <form class="stack" onSubmit={(event) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    apply({ type: 'setDataSource', id: selected, occurrence: Number(data.get('occurrence')), source: String(data.get('port')) });
                  }}>
                    <label>Source reference<select name="occurrence" required defaultValue={selectedSources.length === 1 ? '0' : ''}>
                      <option value="">Choose a reference</option>
                      {selectedSources.map((item, index) => <option key={index} value={index}>{index + 1}. {item.text}</option>)}
                    </select></label>
                    <label>Output port<select name="port" required defaultValue="">
                      <option value="">Choose an output port</option>
                      {outputPorts.map((port) => <option key={port.id} value={port.id}>{displayName(port)}</option>)}
                    </select></label>
                    <button>Update source reference</button>
                  </form>}
                </details>}
                {selectionEdge && <button onClick={armReconnect}>Reconnect flow</button>}
              </>}
              {settingsProcess && <ProcessExecutableSelect key={JSON.stringify([settingsProcess, rawExecutable])}
                rawValue={rawExecutable} onSave={(value) => saveProcessExecutable(processSettingsSelection, settingsProcess, value)} />}
              {propertyFields.map((field) => field.key === 'documentation'
                ? <form key={JSON.stringify([selected, field.key, field.value, editable])} class="property-field" onSubmit={(event) => {
                  event.preventDefault();
                  const value = String(new FormData(event.currentTarget).get('property') ?? '');
                  // A textarea uses LF even when imported documentation contains CR.
                  if (editable && value !== field.value.replace(/\r\n?/g, '\n')) {
                    apply({ type: 'setProperty', id: selected, property: field.key, value }, 'Work instructions saved');
                  }
                }}>
                  <label>Work instructions<textarea name="property" defaultValue={field.value} readOnly={!editable} rows={3} /></label>
                  {editable && <button type="submit" aria-label="Save work instructions">Save</button>}
                </form>
                : <form key={selected + field.key + field.value + (field.condition_edit ?? '')} class="property-field" onSubmit={(event) => {
                event.preventDefault();
                if (field.condition_edit) return;
                const value = new FormData(event.currentTarget).get('property')?.toString() || '';
                apply({ type: 'setProperty', id: selected, property: field.key, value });
              }}>
                <label>{field.kind === 'Expression' ? 'Condition expression' : field.key}
                  {field.kind === 'Boolean' ? <select name="property" disabled={!editable} defaultValue={field.value}>
                      <option value="">Default</option><option value="true">True</option><option value="false">False</option>
                    </select> : field.kind === 'Expression'
                    ? <textarea name="property" readOnly={!editable || !!field.condition_edit} defaultValue={field.value} rows={3}
                        aria-describedby={field.condition_edit ? 'default-flow-condition-help' : undefined} />
                    : <input name="property" readOnly={!editable} defaultValue={field.value} />}
                </label>
                {field.condition_edit && <p id="default-flow-condition-help">Change or clear the gateway’s default flow before adding or editing a condition.</p>}
                {editable && field.condition_edit === 'clear-only' && <button type="button" onClick={() => {
                  if (apply({ type: 'setProperty', id: selected, property: field.key, value: '' }, 'Condition expression cleared')) {
                    selectionTitle.current?.focus();
                  }
                }}>Clear condition expression</button>}
                {editable && !field.condition_edit && <button type="submit" aria-label={'Save ' + (field.kind === 'Expression' ? 'condition expression' : field.key)}>Save</button>}
              </form>)}
              {!settingsProcess && appliedTemplateId && <details open key={'template-' + appliedTemplateId + appliedTemplateVersion}>
                <summary>Element template</summary>
                <p>{currentTemplate ? String(currentTemplate.name) : appliedTemplateId}{appliedTemplateVersion && ' · Version ' + appliedTemplateVersion}</p>
                {!currentTemplate && <p>Load the exact applied template definition to update or remove its values.</p>}
                {editable && templateUpdates.length > 0 && <form class="stack" onSubmit={(event) => {
                  event.preventDefault();
                  const template = templates.get(String(new FormData(event.currentTarget).get('templateVersion')));
                  if (template && currentTemplate) apply({ type: 'applyTemplate', id: selected, template, previous: currentTemplate }, 'Template updated');
                }}>
                  <label>Template update<select name="templateVersion" required defaultValue="">
                    <option value="">Choose a version</option>
                    {templateUpdates.map((template) => <option key={definitionKey(template)} value={definitionKey(template)}>Version {String(template.version)}</option>)}
                  </select></label>
                  <button>Update template</button>
                </form>}
                {boundTemplateFields.map((field) => <form class="property-field" key={field.id + JSON.stringify(field.value)} onSubmit={(event) => {
                  event.preventDefault();
                  if (!currentTemplate) return;
                  const text = String(new FormData(event.currentTarget).get('value'));
                  const value: Json = ['Boolean', 'Dropdown'].includes(field.kind) ? JSON.parse(text)
                    : field.kind === 'Number' && !text.startsWith('=') ? Number(text) : text;
                  apply({ type: 'setTemplateField', id: selected, template: currentTemplate, fieldId: field.id, value }, 'Template field updated');
                }}>
                  <label>{field.label}{field.kind === 'Boolean' ? <select name="value" defaultValue={JSON.stringify(field.value)} disabled={!editable}>
                    <option value="true">True</option><option value="false">False</option>
                  </select> : field.kind === 'Dropdown' ? <select name="value" defaultValue={JSON.stringify(field.value)} disabled={!editable}>
                    {field.choices.flatMap((choice, index) => choice && typeof choice === 'object' && !Array.isArray(choice)
                      ? [<option key={index} value={JSON.stringify(choice.value)}>{String(choice.name ?? choice.value)}</option>] : [])}
                  </select> : field.kind === 'Text' ? <textarea name="value" readOnly={!editable} defaultValue={String(field.value ?? '')} />
                    : <input name="value" readOnly={!editable} defaultValue={String(field.value ?? '')} />}</label>
                  {editable && <button aria-label={'Save template field ' + field.label}>Save</button>}
                </form>)}
                {editable && <div class="button-group">
                  <button onClick={() => apply({ type: 'unlinkTemplate', id: selected }, 'Template unlinked')}>Unlink template</button>
                  <button disabled={!currentTemplate} onClick={() => currentTemplate &&
                    apply({ type: 'removeTemplate', id: selected, template: currentTemplate }, 'Template removed')}>Remove template values</button>
                </div>}
              </details>}
              {templateApplyToken && <label class="file-button template">Apply template<input type="file" accept=".json" aria-label="Apply template"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (file && templateApplyToken) void templateFile(file, selected, templateApplyToken);
                }} /></label>}
            </> : selection.length > 1 && editable
              ? <button class="danger" onClick={deleteSelection}>Delete selected elements</button>
              : <p class="muted">Select an element to see its properties.</p>}
            {editable && <label class="file-button template">Load template catalog<input type="file" accept=".json" aria-label="Load template catalog"
              onChange={async (event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (!file) return;
                try {
                  publishCatalog(mergeCatalog(JSON.parse(await readFile(file))));
                  setError('');
                  setMessage('Template catalog loaded');
                } catch (error) { setError(errorText(error)); }
              }} /></label>}
            {editable && drawing.shapes.length >= 2 && <details ref={connectionDetails}>
              <summary ref={connectionSummary}>{reconnect ? 'Reconnect ' + reconnect.id : 'Connect elements'}</summary>
              <form class="stack" onSubmit={(event) => {
                event.preventDefault();
                // Selection and document changes can invalidate this rendered form before Preact commits.
                if (reconnect !== reconnectRef.current || editor !== editorRef.current) return;
                const data = new FormData(event.currentTarget);
                const source = String(data.get('source') ?? '');
                const target = String(data.get('target') ?? '');
                const occurrence = String(data.get('occurrence') ?? '');
                if (!source || !target) return;
                // The DOM occurrence can change before Preact renders its matching source.
                if (requireSourceOccurrence && (!occurrence || occurrence !== reconnectOccurrence)) return;
                const success = apply(reconnect
                  ? requireSourceOccurrence
                    ? { type: 'reconnectDataSource', id: reconnect.id, occurrence: Number(occurrence), source, target }
                    : { type: 'reconnect', id: reconnect.id, source, target }
                  : { type: 'connect', id: freshId(connectionType), source, target, elementType: connectionType });
                if (success) resetConnection();
              }}>
                {requireSourceOccurrence && <label>Source reference<select name="occurrence" required value={reconnectOccurrence} onChange={(event) => {
                  const occurrence = event.currentTarget.value;
                  setReconnectOccurrence(occurrence);
                  setSource(occurrence ? reconnectSources[Number(occurrence)]?.id ?? '' : '');
                }}>
                  <option value="">Choose a reference</option>
                  {reconnectSources.map((item, index) => <option key={index} value={index}>{index + 1}. {item.text}</option>)}
                </select></label>}
                <label>From<select name="source" required disabled={requireSourceOccurrence && !reconnectOccurrence} value={source} onChange={(event) => setSource(event.currentTarget.value)}>
                  <option value="">Choose an element</option>{drawing.shapes.map((shape) => <option key={shape.id} value={shape.id}>{displayName(byId.get(shape.id))}</option>)}
                </select></label>
                <label>To<select name="target" required value={target} onChange={(event) => setTarget(event.currentTarget.value)}>
                  <option value="">Choose an element</option>{drawing.shapes.map((shape) => <option key={shape.id} value={shape.id}>{displayName(byId.get(shape.id))}</option>)}
                </select></label>
                {!reconnect && <label>Flow type<select value={connectionType}
                  onChange={(event) => setConnectionType(event.currentTarget.value as typeof connectionType)}>
                  <option value="SequenceFlow">Sequence flow</option><option value="MessageFlow">Message flow</option><option value="Association">Association</option>
                </select></label>}
                {reconnect ? <div class="button-group">
                  <button type="submit">Reconnect</button>
                  <button type="button" onClick={() => {
                    resetConnection();
                    connectionSummary.current?.focus();
                  }}>Cancel reconnect</button>
                </div> : <button type="submit">Connect</button>}
              </form>
            </details>}
          </section>}
          {tab === 'lint' && <section class="inspect-content">
            <label class="checkbox"><input type="checkbox" checked={showLint} onChange={(e) => setShowLint(e.currentTarget.checked)} />Show findings on canvas</label>
            {issues.length ? diagnosticList(issues) : <p class="muted">No findings.</p>}
          </section>}
          {tab === 'simulation' && <section class="inspect-content">
            <div class="stack">
              <label>Process<select value={simProcess} onChange={(e) => { setSimulationProcess(e.currentTarget.value); setSimulationStart(''); stopSimulation(); }}>
                {processes.map((process) => <option key={process.id} value={process.id}>{displayName(process)}</option>)}
              </select></label>
              {simStarts.length > 1 && <label>Start event<select value={simulationStart}
                onChange={(e) => {
                  setSimulationProcess(simProcess);
                  setSimulationStart(e.currentTarget.value);
                  stopSimulation();
                }}>
                {simStarts.map((start) => <option key={start.id} value={start.id}>{displayName(start)}</option>)}
              </select></label>}
              {!simulation && preflight.length > 0 && diagnosticList(preflight)}
              {!simulation ? <button disabled={!simProcess || preflight.length > 0} onClick={beginSimulation}>Start simulation</button> : <>
                {simulation.tokens.length > 0 && <label>Token<select value={token?.serial} onChange={(e) => { setSerial(e.currentTarget.value); setChoice(''); setInclusiveChoices([]); }}>
                  {simulation.tokens.map((token) => <option value={token.serial} key={token.serial}>{token.serial} · {displayName(byId.get(token.at))}</option>)}
                </select></label>}
                {token && byId.get(token.at)?.type_name === 'bpmn:ExclusiveGateway' && <label>Outgoing flow<select value={choice}
                  onChange={(e) => setChoice(e.currentTarget.value)}>
                  <option value="">Choose a flow</option>{outgoing.map((flow) => <option value={flow.id} key={flow.id}>{displayName(flow)}</option>)}
                </select></label>}
                {token && byId.get(token.at)?.type_name === 'bpmn:InclusiveGateway' && outgoing.length > 1 &&
                  <fieldset><legend>Outgoing flows</legend>{outgoing.map((flow) => flow.id && <label class="checkbox" key={flow.id}>
                    <input type="checkbox" checked={inclusiveChoices.includes(flow.id)} onChange={(event) => {
                      const id = flow.id!;
                      setInclusiveChoices(event.currentTarget.checked ? [...inclusiveChoices, id] : inclusiveChoices.filter((value) => value !== id));
                    }} />{displayName(flow)}
                  </label>)}</fieldset>}
                {boundaryTargets.length > 0 && <div class="stack">
                  <label>Boundary timer<select value={boundaryChoice} onChange={(event) => setBoundaryChoice(event.currentTarget.value)}>
                    <option value="">Choose an active timer</option>
                    {boundaryTargets.map((target, index) => <option key={index} value={index}>
                      {displayName(byId.get(target.boundary_id))} · {displayName(byId.get(target.host_id))} · {target.token_serial !== undefined
                        ? 'Token ' + target.token_serial : 'Frame ' + target.frame_id}
                    </option>)}
                  </select></label>
                  <button disabled={!boundaryChoice} onClick={triggerBoundary}>Trigger boundary timer</button>
                </div>}
                <div class="button-group">
                  <button disabled={!token} onClick={() => step(false)}>Step</button>
                  <button disabled={!token} onClick={() => step(true)}>Trigger</button>
                  <button onClick={() => { setSimulation(simulator.current?.reset() ?? null); setSerial(''); setChoice(''); setInclusiveChoices([]); setBoundaryChoice(''); }}>Reset</button>
                </div>
                {simulation.diagnostics.length > 0 && diagnosticList(simulation.diagnostics)}
                <ol class="trace" aria-label="Token transitions">{simulation.transitions.map((transition, index) =>
                  <li key={index}>{transition.action} <strong>{transition.to ?? transition.from}</strong></li>)}</ol>
              </>}
            </div>
          </section>}
          {tab === 'webmcp' && <WebMCPPanel
            editorRef={editorRef}
            selectionRef={selectionRef}
            state={state}
            editable={editable}
            workspaceMode={mode}
            onExternalChange={(event) => {
              const next = editorRef.current.state();
              updateDocumentState(next);
              setError('');
              setMessage(`Updated via WebMCP (${event.tool})`);
            }}
          />}
        </aside>
      </main>
    </>}
    {svgExportOpen && <SvgExportDialog doc={state} filename={filename} onClose={() => setSvgExportOpen(false)} />}
  </div>;
}

render(<App />, document.getElementById('app')!);
