export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export interface Diagnostic {
  code: string;
  severity: 'warning' | 'error' | 'info';
  message: string;
  element_id?: string;
  line?: number;
  column?: number;
}
export class BpmnError extends Error {
  readonly diagnostic: Diagnostic;
  constructor(diagnostic: Diagnostic);
}
export interface Element {
  id?: string;
  type_name: string;
  tag: string;
  uri: string;
  property: string;
  parent?: number;
  text: string;
  attributes: { uri: string; name: string; value: string }[];
}
export interface XmlDocument { xml: string; extensions?: Json[] }
export interface Document extends XmlDocument {
  diagramIds: string[];
  diagnostics: Diagnostic[];
  model: {
    elements: Element[];
    references: { owner: number; property: string; text: string; target?: number }[];
  };
}
export interface Point { x: number; y: number }
export interface Bounds extends Point { width: number; height: number }
export interface LabelStyle { color: string; family: string; size?: number; bold: boolean; italic: boolean; underline: boolean; strike: boolean }
export interface Shape {
  di_id: string; band_kind: string; band_owner: string;
  pool_with_process: boolean; band_message: string; throwing: boolean; dashed: boolean; markers: string[]; label_style: LabelStyle;
  id: string; kind: string; label: string; bounds: Bounds; label_bounds?: Bounds;
  expanded: boolean; horizontal: boolean; marked: boolean; symbol: string; fill: string; stroke: string;
}
export interface Drawing {
  diagram_id?: string;
  viewport: Bounds;
  diagnostics: Diagnostic[];
  shapes: Shape[];
  edges: { id: string; source_id?: string; target_id?: string; kind: string; label: string; points: Point[]; label_bounds?: Bounds; marker: string; stroke: string; label_style: LabelStyle }[];
}
export interface LintOptions {
  preset?: 'recommended' | 'correctness' | 'none' | 'business-flow';
  rules?: Record<string, 'warn' | 'warning' | 'error' | 'off'>;
}
export interface LayoutOptions { dataStorePlacement?: 'outside' | 'related-lane'; storeLanes?: Record<string, string>; laneRoles?: Record<string, 'human' | 'system'>; rootId?: string; regenerate?: boolean; direction?: 'LR' | 'RL' | 'TB' | 'BT' }
export interface Change { id: string; diagram_id?: string; property: string; before: Json; after: Json }
export interface Diff { added: string[]; removed: string[]; semantic: Change[]; geometry: Change[] }
export interface GeometryChange extends Change {
  diagram_id: string;
  di_kind: string;
  di_key: string;
  di_id?: string;
}
export interface DetailedDiff extends Diff { geometry: GeometryChange[] }
export interface TemplateField { id: string; label: string; kind: string; value: Json; choices: Json[] }
export interface Property {
  key: string;
  kind: string;
  value: string;
  /** Condition editing on an active exclusive-gateway default flow. */
  condition_edit?: 'clear-only' | 'locked';
}
export interface DiAddress { diagramKey: string; diKey: string }
export interface DefaultFlowChoice { id: string; name: string }
export interface GatewayDefaultOptions {
  reference?: string;
  current?: DefaultFlowChoice;
  alternatives: DefaultFlowChoice[];
}
export type UserTaskDefaultOptions = GatewayDefaultOptions;
export interface MessageChoice { id: string; name: string }
export interface MessageRebindingOptions { current: MessageChoice; alternatives: MessageChoice[] }
export type MessageBinding =
  | { kind: 'existing'; id: string }
  | { kind: 'create'; name: string };
export interface DetailedDrawing {
  drawing: Drawing;
  diagram_key?: string;
  diagram_keys: string[];
  shape_keys: string[];
  edge_keys: string[];
}
import type { ModelTag, ModelXsiType } from './model-tags.mjs';
export type { ModelTag, ModelXsiType };
/** XML local names. A typed role such as loopCondition can specialize tExpression. */
export interface ModelElement {
  tag: ModelTag;
  xsiType?: ModelXsiType;
  attributes?: Readonly<Record<string, string>>;
  children?: readonly ModelElement[];
  text?: string;
}
/** Direct BPMN children of the anchor (definitions when omitted), zero-based by tag. */
export type ModelPath = readonly { tag: ModelTag; index?: number }[];

export type Command =
  | { type: 'removeModelElement'; path: ModelPath }
  | { type: 'moveModelElement'; path: ModelPath; index: number }
  | { type: 'createModelElement'; parent?: string; path?: ModelPath; element: ModelElement }
  | { type: 'updateModelElement'; id?: string; path?: ModelPath; attributes?: Readonly<Record<string, string | null>>; text?: string }
  /** DataInput and DataOutput use the parent Process or SubProcess IO. Specify zero-based ioSetIndex for multiple sets. */
  | { type: 'create'; id: string; parent: string; elementType: string; name?: string; x: number; y: number; attachedTo?: string; laneId?: string; ioSetIndex?: number }
  | { type: 'createChoreographyParticipant'; id: string; parent: string; name?: string }
  /** First participant initiates. Omit message IDs to retain them or use an empty response ID to remove the reply. */
  | { type: 'configureChoreographyActivity'; id: string; participants: string[]; requestMessageId?: string; responseMessageId?: string }
  | { type: 'createChoreographyActivity'; additionalParticipants?: string[]; requestMessageId?: string; responseMessageId?: string; id: string; parent: string; elementType?: 'ChoreographyTask' | 'SubChoreography' | 'CallChoreography'; initiator: string; receiver: string; name?: string; x: number; y: number }
  /** Create a participant and a new top-level process in the same undo step. */
  | { type: 'createPool'; id: string; processId: string; parent: string; name?: string; x: number; y: number }
  /** Creates a visible reference and creates or reuses the same-container DataObject in one edit. */
  | { type: 'createDataObjectReference'; id: string; dataObjectId: string; parent: string; name?: string; x: number; y: number }
  /** Assigns an existing DataObject in the reference's container without changing its DI. */
  | { type: 'bindDataObject'; id: string; dataObjectId: string }
  /** Create or reuse a definitions-level DataStore and place its reference on the diagram. */
  | { type: 'createDataStoreReference'; id: string; dataStoreId: string; parent: string; name?: string; x: number; y: number }
  /** Assigns an existing DataStore in the definitions without changing its DI. */
  | { type: 'bindDataStore'; id: string; dataStoreId: string }
  | { type: 'append'; id: string; flowId: string; source: string; elementType?: string; name?: string; x: number; y: number }
  | { type: 'appendAuto'; id: string; flowId: string; source: string; elementType?: string; name?: string }
  /** Morph a task, gateway, subprocess, conversation or compatible event within its family. */
  | { type: 'replaceElement'; id: string; elementType: string }
  /** Set one inline trigger. Supply a timeDuration, condition, link name or local reference ID. */
  /** Indices follow XML order. Provide ref or an inline definition for add and replace. */
  | { type: 'editEventDefinition'; parallelMultiple?: boolean; id: string; action: 'add' | 'replace' | 'remove' | 'clear'; index?: number; ref?: string; timerKind?: 'timeDate' | 'timeCycle' | 'timeDuration'; definitionType?: 'TimerEventDefinition' | 'ConditionalEventDefinition' | 'MessageEventDefinition' | 'SignalEventDefinition' | 'ErrorEventDefinition' | 'EscalationEventDefinition' | 'CancelEventDefinition' | 'CompensateEventDefinition' | 'TerminateEventDefinition' | 'LinkEventDefinition'; value?: string }
  | { type: 'setEventDefinition'; id: string; definitionType: 'TimerEventDefinition' | 'ConditionalEventDefinition' | 'MessageEventDefinition' | 'SignalEventDefinition' | 'ErrorEventDefinition' | 'EscalationEventDefinition' | 'CancelEventDefinition' | 'CompensateEventDefinition' | 'TerminateEventDefinition' | 'LinkEventDefinition'; value?: string }
  | { type: 'replaceTask'; id: string; elementType: string }
  | { type: 'bindMessage'; id: string; binding: MessageBinding }
  | { type: 'rebindMessage'; id: string; binding: MessageBinding }
  | { type: 'addBoundaryTimer'; id: string; minutes: string }
  | { type: 'updateBoundaryTimer'; id: string; minutes: string }
  | ({ type: 'updateWaypoints'; points: Point[] } & DiAddress)
  | { type: 'delete'; id: string }
  | { type: 'move'; id: string; x: number; y: number }
  | { type: 'resize'; id: string; width: number; height: number }
  | ({ type: 'moveDi'; x: number; y: number } & DiAddress)
  | ({ type: 'resizeDi'; width: number; height: number } & DiAddress)
  | { type: 'connect'; id: string; source: string; target: string; elementType?: 'SequenceFlow' | 'MessageFlow' | 'Association' | 'ConversationLink' | 'DataInputAssociation' | 'DataOutputAssociation' }
  /** Input associations reconnect sourceRef occurrence 0. Use reconnectDataSource to select an occurrence. */
  | { type: 'reconnect'; id: string; source: string; target: string }
  | { type: 'setDataSource'; id: string; occurrence: number; source: string }
  | { type: 'reconnectDataSource'; id: string; occurrence: number; source: string; target: string }
  | { type: 'setName'; id: string; name: string }
  | { type: 'renameId'; id: string; newId: string }
  | { type: 'setGatewayDefault'; id: string; flowId: string | null }
  | { type: 'setUserTaskDefault'; id: string; flowId: string | null }
  | { type: 'setProperty'; id: string; property: string; value: string }
  /** Upsert by namespace URI and XML local name. Existing unmentioned attributes are preserved. */
  | { type: 'setExtensionElement'; id: string; namespace: string; element: string; prefix?: string; attributes: Record<string, string> }
  /** Remove one direct extension. An ambiguous match is rejected. */
  | { type: 'removeExtensionElement'; id: string; namespace: string; element: string }
  | { type: 'applyTemplate'; id: string; template: Json; previous?: Json }
  | { type: 'unlinkTemplate'; id: string }
  | { type: 'removeTemplate'; id: string; template: Json }
  | { type: 'setTemplateField'; id: string; template: Json; fieldId: string; value: Json };
export type ArrangeMode = 'alignLeft' | 'alignTop' | 'distributeHorizontal' | 'distributeVertical';
export interface EditorState extends Document { canUndo: boolean; canRedo: boolean }
export interface Editor {
  state(): EditorState;
  canAddBoundaryTimer(id: string): boolean;
  boundaryTimerMinutes(id: string): string | null;
  gatewayDefaultOptions(id: string): GatewayDefaultOptions | null;
  userTaskDefaultOptions(id: string): UserTaskDefaultOptions | null;
  messageBindingOptions(id: string): MessageChoice[] | null;
  messageRebindingOptions(id: string): MessageRebindingOptions | null;
  apply(command: Command, diagramId?: string): EditorState;
  applyOnDiagram(command: Command, diagramKey: string): EditorState;
  applyBatch(commands: readonly Command[], diagramId?: string): EditorState;
  applyBatchOnDiagram(commands: readonly Command[], diagramKey: string): EditorState;
  /** A shared delta preserves routes only when it matches the final endpoint positions. */
  moveSelection(moves: readonly (Point & { diKey: string })[], diagramKey: string, delta?: Point): EditorState;
  moveTaskGrowingSubprocess(address: DiAddress, point: Point): EditorState;
  moveTaskToLane(address: DiAddress, laneId: string, point: Point): EditorState;
  arrangeSelection(diKeys: string[], diagramKey: string, mode: ArrangeMode): EditorState;
  copySelection(ids: readonly string[], diagramKey: string): string;
  cutSelection(ids: readonly string[], diagramKey: string): string;
  pasteSelection(fragment: string, diagramKey: string, dx: number, dy: number): EditorState;
  /** Atomically commit a validated candidate document as a single undoable history entry. */
  commitDocument(doc: XmlDocument): EditorState;
  undo(): EditorState;
  redo(): EditorState;
  draw(diagramId?: string): Drawing;
  renderSvg(diagramId?: string): string;
  drawDetailed(diagramKey?: string): DetailedDrawing;
  renderSvgDetailed(diagramKey?: string): string;
  validateAppearance(): Diagnostic[];
  validateDiagram(): Diagnostic[];
  validateSemantics(): Diagnostic[];
  lint(options?: LintOptions): Diagnostic[];
  properties(id: string): Property[];
  templateFields(id: string, template: Json): TemplateField[];
  dispose(): void;
}
export interface SimulationState {
  tokens: { serial: number; at: string; arrived_by?: string; frame: number }[];
  transitions: { token: number; from?: string; to?: string; via?: string; action: string }[];
  diagnostics: Diagnostic[];
}
export type BoundaryHost = { tokenSerial: number } | { frameId: number };
export interface BoundaryTarget { boundary_id: string; host_id: string; token_serial?: number; frame_id?: number }
export interface Simulator {
  state(): SimulationState;
  step(options?: { serial?: number; choice?: string; choices?: string[]; trigger?: boolean }): SimulationState;
  boundaryTargets(): BoundaryTarget[];
  triggerBoundary(boundaryId: string, host?: BoundaryHost): SimulationState;
  reset(): SimulationState;
  dispose(): void;
}
export interface ComparisonLinkState {
  primary:string; secondary:string; zoom?:number; fontSize?:number; highlight?:boolean; align?:boolean;
  standard?:readonly [boolean,boolean]; expanded?:boolean;
}
export interface ViewOptions {
  locale?: 'en'|'ja'; fontSize?: number; wrapTitles?: boolean;
  profile?: 'business-flow'; direction?: 'vertical'; systemLane?: 'right';
  icons?:Record<string,{path:string;color?:string}>;
  scope?:string; directedAssociations?:boolean;
  hidePlainMerges?:boolean; mergePlaceholder?:string;
  expanded?: string[]; collapseProcedures?: boolean; optimizeServicePlacement?: boolean;
  config?: {version:'1.0'; profile:'business-flow'; elements:Record<string,{
    icon?:string; medium?:'paper'|'electronic'; role?:'human'|'system'; system?:string;
    collapse?:'auto'|'never'; handoff?:string; operation?:'reentry'|'import'|'export'|'send'|'receive'|'share'|'approve'|'print'|'scan'|'handoff'|'independent'
  }>};
}
export interface BusinessView {
  width:number; height:number; diagnostics:Diagnostic[];
  counts:Record<'human'|'automatic'|'stores'|'electronic'|'paper',number>;
  lanes:{id:string;pool:string;name:string;system:boolean;x:number}[];
  nodes:{id:string;name:string;kind:string;lane:string;column:string;icon:string;descendants:string[];members:string[];steps:string[];label:string;lines:string[];height:number;medium:string;x:number;y:number}[];
  edges:{id:string;kind:string;name:string;source:string;target:string;omitted:string;caption:string;points:number[][];path:string[];inherited:string[];anchor:number[];origin:string[]}[];
}
export interface ProcessMetrics {
  tasks: number;
  human_tasks: number;
  automatic_tasks: number;
  subprocesses: number;
  gateways: number;
  events: number;
  lanes: number;
  pools: number;
  lane_handoffs: number;
  pool_handoffs: number;
  system_handoffs: number;
  data_objects: number;
  paper_objects: number;
  electronic_objects: number;
  data_stores: number;
  approvals: number;
  reentries: number;
  prints: number;
  scans: number;
  systems: string[];
}
export interface MetricsDiff {
  as_is: ProcessMetrics;
  to_be: ProcessMetrics;
  delta: Record<string, number>;
}
export type CorrespondenceKind =
  | 'unchanged' | 'modified' | 'automated' | 'manualized' | 'digitized'
  | 'consolidated' | 'split' | 'replaced' | 'transferred' | 'removed' | 'added';
export interface CompareMappingEntry {
  asIs?: string[];
  toBe?: string[];
  kind?: CorrespondenceKind;
  note?: string;
}
export interface CompareEffortOptions {
  monthlyVolume?: number;
  hourlyRate?: number;
  currency?: string;
  defaultHumanMinutes?: number;
  defaultAutoMinutes?: number;
  asIsMinutes?: Record<string, number>;
  toBeMinutes?: Record<string, number>;
}
export interface CompareOptions {
  asIsConfig?: ViewOptions['config'];
  toBeConfig?: ViewOptions['config'];
  matchByLabel?: boolean;
  suggestMinScore?: number;
  effort?: CompareEffortOptions;
  mapping?: CompareMappingEntry[];
}
export interface ProcessCorrespondence {
  as_is: string[];
  to_be: string[];
  source: 'explicit' | 'id' | 'label' | 'unmatched';
  kind: CorrespondenceKind;
  tags: string[];
  note: string;
}
export interface SuggestedMapping {
  as_is: string[];
  to_be: string[];
  score: number;
  confidence: 'high' | 'medium' | 'low';
  suggested_kind: CorrespondenceKind;
  reasons: string[];
}
export interface LaneEffortSummary {
  lane: string;
  as_is_minutes: number;
  to_be_minutes: number;
  delta_minutes: number;
}
export interface EffortSummary {
  enabled: boolean;
  currency: string;
  monthly_volume: number;
  hourly_rate: number;
  as_is_minutes_per_case: number;
  to_be_minutes_per_case: number;
  saved_minutes_per_case: number;
  as_is_hours_per_month: number;
  to_be_hours_per_month: number;
  saved_hours_per_month: number;
  as_is_cost_per_month: number;
  to_be_cost_per_month: number;
  saved_cost_per_month: number;
  saved_cost_per_year: number;
  by_lane: LaneEffortSummary[];
}
export interface TransitionRisk {
  code: string;
  severity: 'warning' | 'info';
  element_id: string;
  message: string;
}
export interface ManualUpdateItem {
  id: string;
  name: string;
  lane: string;
  reason: string;
  as_is_ids: string[];
}
export interface ProcessComparison {
  metrics: MetricsDiff;
  correspondences: ProcessCorrespondence[];
  suggested_mappings: SuggestedMapping[];
  effort: EffortSummary;
  summary: Record<string, number>;
  transition_risks: TransitionRisk[];
  manual_updates: ManualUpdateItem[];
  diagnostics: Diagnostic[];
}
export type SvgMode = 'static' | 'autoplay' | 'interactive';
export type AnimationKind = 'expand-collapse' | 'process-playback' | 'path-highlight' | 'diff' | 'semantic-zoom' | 'guided-tour';
export interface SvgAnimationOptions {
  kind?: AnimationKind;
  duration?: number;
  delay?: number;
  stagger?: number;
  easing?: string;
  repeat?: boolean;
  speed?: number;
  reducedMotion?: boolean;
}
export interface SvgLink { label: string; href: string; }
export interface SvgElementMeta {
  documentation?: string;
  procedures?: string[];
  inputs?: string[];
  outputs?: string[];
  systems?: string[];
  forms?: string[];
  notes?: string[];
  assignee?: string;
  department?: string;
  links?: SvgLink[];
}
export interface TourStep {
  action: 'fit' | 'zoom' | 'pan' | 'focus' | 'unfocus' | 'expand' | 'collapse' | 'highlight' | 'clear-highlight' | 'play-path' | 'show-documentation' | 'hide-documentation' | 'wait';
  target?: string;
  duration?: number;
  label?: string;
}
export interface SvgOptions {
  mode?: SvgMode;
  diagramId?: string;
  animation?: SvgAnimationOptions;
  scope?:string; directedAssociations?:boolean;
  hidePlainMerges?:boolean; mergePlaceholder?:string;
  expanded?: string[];
  collapsedPools?: string[];
  collapsedLanes?: string[];
  focusedLanes?: string[];
  focusedElements?: string[];
  highlightedPaths?: string[];
  expandDepth?: number;
  collapseAll?: boolean;
  dimOthers?: boolean;
  collapseOthers?: boolean;
  semanticZoom?: boolean;
  zoomThresholds?: [number, number, number, number];
  documentation?: boolean;
  includeDocumentation?: boolean;
  links?: boolean;
  includeLinks?: boolean;
  enableExternalLinks?: boolean;
  playback?: boolean;
  includePlayback?: boolean;
  maxPlaybackSteps?: number;
  scenario?: Record<string, string> | { name?: string; choices: Record<string, string> };
  metadata?: { elements?: Record<string, SvgElementMeta> } | Record<string, SvgElementMeta>;
  tour?: { steps: TourStep[] } | TourStep[];
  instanceId?: string;
}
export interface BpmnApi {
  lintView(doc:XmlDocument, options?:ViewOptions): Diagnostic[];
  formatView(doc:XmlDocument, options?:ViewOptions): BusinessView;
  viewSnapshot(doc:XmlDocument, options?:ViewOptions): ViewSnapshot;
  compareViewXml(before:string, after:string, options?:ViewComparisonOptions): ViewComparison;
  compareViews(before:XmlDocument, after:XmlDocument, options?:ViewComparisonOptions): ViewComparison;
  createIconRegistry<T>(entries?:Record<string,T>):ViewIconRegistry<T>;
  viewTarget(view:BusinessView, issue:Diagnostic|string):ViewTarget|null;
  focusViewTarget(root:ParentNode,target:ViewTarget|null):boolean;
  activityIOXml(ports:ActivityPort[]):string;
  procedureXml(parent:string,steps:ProcedureXmlStep[]):{body:string;diagram:string;shapeAttributes:string};
  readProcedureXml(sub:globalThis.Element):{steps:Array<{id:string;name:string;x:number;y:number;nextLabel?:string;element:globalThis.Element}>;nested:globalThis.Element[]}|null;
  groupProcedures<N,E>(graph:ProcedureGraph<N,E>,options?:ProcedureOptions<N,E>):ProcedureGraph<N,E>;
  ungroupProcedure<N,E>(graph:ProcedureGraph<N,E>,id:string):ProcedureGraph<N,E>;
  compareViewModels(before:ViewSnapshot,after:ViewSnapshot,options?:{matches?:readonly ViewMatch[]}):ViewDiff;
  comparisonLink(base:string, state:ComparisonLinkState, baseKey?:string):string;
  readComparisonLink(fragment:string, baseKey?:string):ComparisonLinkState|null;
  clearComparisonLink(fragment:string, baseKey?:string):string;
  connectViewScroll(root: globalThis.Element, panes: () => Iterable<globalThis.Element>, axis?: "both"|"x"|"y"): () => void;
  comparisonZoom(current: number|null|undefined, action: "in"|"out"|"fit", options?: {fit?:number;min?:number;max?:number;step?:number}): number;
  connectViewGuides(overlay:SVGSVGElement,before:GuidePane,after:GuidePane):()=>void;
  mapViewY(shifts:RowShift[],y:number):number;
  renderView(doc:XmlDocument, options?:ViewOptions): string;
  processMetrics(doc: XmlDocument, options?: { config?: ViewOptions['config'] }): ProcessMetrics;
  compareProcesses(asIs: XmlDocument, toBe: XmlDocument, options?: CompareOptions): ProcessComparison;
  renderComparisonMarkdown(asIs: XmlDocument, toBe: XmlDocument, options?: CompareOptions): string;
  renderComparisonSvg(asIs: XmlDocument, toBe: XmlDocument, options?: CompareOptions): string;
  parse(xml: string, extensions?: Json[]): Document;
  stringify(doc: XmlDocument): string;
  stringifyInteroperable(doc: XmlDocument, options?: { preserveDocumentation?: boolean }): string;
  /** BPMN graph constraints, independent of XML Schema validation and lint presets. */
  validateAppearance(doc: XmlDocument): Diagnostic[];
  validateDiagram(doc: XmlDocument): Diagnostic[];
  validateSemantics(doc: XmlDocument): Diagnostic[];
  exportProcessIR(doc: XmlDocument, options?: ProcessIROptions): ProcessIRDocument;
  lint(doc: XmlDocument, options?: LintOptions): Diagnostic[];
  layout(doc: XmlDocument, options?: LayoutOptions): Document;
  renderSvg(doc: XmlDocument, diagramIdOrOptions?: string | SvgOptions): string;
  renderSvgWithOptions(doc: XmlDocument, options?: SvgOptions): string;
  renderAnimatedSvg(doc: XmlDocument, options?: SvgOptions): string;
  renderInteractiveSvg(doc: XmlDocument, options?: SvgOptions): string;
  renderSimulationSvg(doc: XmlDocument, options?: SvgOptions): string;
  renderDiffSvg(before: XmlDocument, after: XmlDocument, options?: SvgOptions): string;
  buildScene(doc: XmlDocument, options?: SvgOptions): Json;
  planTransition(doc: XmlDocument, optionsA?: SvgOptions, optionsB?: SvgOptions): Json;
  draw(doc: XmlDocument, diagramId?: string): Drawing;
  drawDetailed(doc: XmlDocument, diagramKey?: string): DetailedDrawing;
  renderSvgDetailed(doc: XmlDocument, diagramKey?: string): string;
  diff(before: XmlDocument, after: XmlDocument): Diff;
  diffDetailed(before: XmlDocument, after: XmlDocument): DetailedDiff;
  properties(doc: XmlDocument, id: string): Property[];
  templateCompatible(doc: XmlDocument, id: string, template: Json): boolean;
  templateFields(doc: XmlDocument, id: string, template: Json): TemplateField[];
  validateTemplate(template: Json): Diagnostic[];
  diffXml(before: string, after: string): string[];
  validateSimulation(doc: XmlDocument, processId: string, startId?: string): Diagnostic[];
  createEditor(doc: XmlDocument, options?: { historyLimit?: number }): Editor;
  createSimulator(doc: XmlDocument, processId: string, startId?: string): Simulator;
}
export function createApi(invoke: (input: string) => string): BpmnApi;

export type ViewCategory = 'task' | 'paper' | 'electronic' | 'store' | 'unknown';
export type ViewStatus = 'added' | 'removed' | 'modified';
export interface ViewMatch { before:string; after:string }
export interface ViewComparisonOptions { before?:ViewOptions; after?:ViewOptions; align?:boolean; matches?:readonly ViewMatch[] }
export interface ViewSnapshot {
  elements: {id:string; category:ViewCategory; name:string; role?:string; fields?:Record<string,string>}[];
  rows: {members:string[]; kind?:string; y:number}[];
  connections?: ViewConnection[];
}
export interface ViewConnection { source:string; target:string; name?:string }
export interface RowShift { from:number; offset:number }
export interface ViewDiff {
  summary:Partial<Record<ViewCategory,Record<ViewStatus,number>>>;
  groups:{members:string[];changes:ViewDiff['changes'];y:number}[][];
  procedures:{steps:{id:string;name:string;y:number;status:ViewStatus|null}[][];before:string[];after:string[];guides:ViewDiff['guides'];shifts:ViewDiff['shifts']}[];
  matches:[string,string][];
  changes:{category:ViewCategory; status:ViewStatus; before:string|null; after:string|null;
    fields:string[]; removed:ViewConnection[]; added:ViewConnection[]}[];
  guides:{before:number;after:number;y:number}[];
  shifts:[RowShift[],RowShift[]];
}
export interface ComparedView extends BusinessView {
  nodes:(BusinessView['nodes'][number] & {changes:ViewStatus[]})[];
  edges:(BusinessView['edges'][number] & {change:ViewStatus|null})[];
}
export interface ViewComparison extends ViewDiff { before:ComparedView; after:ComparedView }
export type GuidePane = { viewport:globalThis.Element; drawing:globalThis.Element; guides:ArrayLike<globalThis.Element> };

export interface ViewIconRegistry<T> {
  register(key:string,value:T):void;
  resolve(key:string):T|undefined;
  resolve(key:string,fallback:T):T;
  entries():Record<string,T>;
}
export type ViewTarget={kind:'lane'|'node'|'edge';id:string;source:string;node?:string};
export interface ProcedureNode<N=unknown,E=unknown> {
  id:string; kind:string; name?:string; lane?:string; pool?:string; system?:string;
  independent?:boolean; operation?:string; attachedToRef?:string;
  value?:N; body?:ProcedureGraph<N,E>;
}
export interface ProcedureEdge<E=unknown> {
  id?:string; kind:string; source:string; target:string; name?:string;
  writer?:string; reader?:string; condition?:string; default?:boolean; value?:E;
}
export interface ProcedureGraph<N=unknown,E=unknown>{
  nodes:ProcedureNode<N,E>[]; edges:ProcedureEdge<E>[];
}
export interface ProcedureOptions<N,E>{
  allowInput?:boolean;
  id?:(steps:ProcedureNode<N,E>[])=>string;
  name?:(steps:ProcedureNode<N,E>[])=>string;
}

export interface ActivityPort { k:number; input:boolean; label?:string; ref:string; associationId?:string }
export interface ProcedureXmlStep {
  id:string; name?:string; x?:number; y?:number; nextLabel?:string;
  /** Trusted, already serialized extensionElements including its wrapper. */
  extensionXml?:string;
  stores?:Array<Omit<ActivityPort,'ref'|'associationId'> & {storeId:string; name?:string}>;
}

export interface ProcessIROptions {
  processId?: string;
  includeExtensions?: boolean;
}
export interface ProcessIRCondition {
  expression: string;
  language: string | null;
}
export interface ProcessIREventDefinition {
  kind: string;
  time_duration: string | null;
  time_date: string | null;
  time_cycle: string | null;
  message_ref: string | null;
  signal_ref: string | null;
  error_ref: string | null;
}
export interface ProcessIRExtension {
  namespace: string;
  local_name: string;
  attributes: Record<string, string>;
  text: string;
}
export interface ProcessIRNode {
  id: string;
  kind: string;
  bpmn_type: string;
  name: string;
  default_flow: string;
  incoming: string[];
  outgoing: string[];
  event_definitions: ProcessIREventDefinition[];
  attached_to_ref: string | null;
  cancel_activity: boolean | null;
  extensions: ProcessIRExtension[];
}
export interface ProcessIRFlow {
  id: string;
  name: string;
  source: string;
  target: string;
  is_default: boolean;
  condition: ProcessIRCondition | null;
}
export interface ProcessIRLane {
  id: string;
  name: string;
  flow_node_refs: string[];
}
export interface ProcessIRProcess {
  id: string;
  name: string;
  is_executable: boolean;
  nodes: ProcessIRNode[];
  flows: ProcessIRFlow[];
  lanes: ProcessIRLane[];
}
export interface ProcessIRDocument {
  ir_version: 'bpmn.mbt/process-ir@1';
  definitions_id: string;
  expression_language: string | null;
  processes: ProcessIRProcess[];
  diagnostics: Diagnostic[];
}
