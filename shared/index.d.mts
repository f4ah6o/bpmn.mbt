import type {
  BpmnApi,
  Diagnostic,
  DetailedDiff,
  DetailedDrawing,
  Editor,
  XmlDocument,
} from '../bindings/api.d.mts';

export type LayoutDirection = 'LR' | 'RL' | 'TB' | 'BT';
export type ValidationPreset = 'recommended' | 'correctness' | 'business-flow';
export type ViewConfig = Record<string, unknown>;
export type DiffResult = Record<string, unknown>;
export type DetailedDiffResult = DetailedDiff;
export type DetailedDrawingResult = DetailedDrawing;

export const REVISION_ALGORITHM: 'sha256';
export function computeRevision(xml: string): string;
export function computeRevisionAsync(xml: string): Promise<string>;

export interface SharedDiagnostic {
  code: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  elementId?: string;
}

export function createDiagnostic(
  code: string,
  message: string,
  severity?: 'error' | 'warning' | 'info',
  extra?: Record<string, unknown>,
): SharedDiagnostic;
export function sanitizeErrorMessage(message: unknown): string;
export function isAbortError(error: unknown): boolean;
export function errorFromException(error: unknown, fallbackCode?: string): SharedDiagnostic;

export const VALID_PRESETS: readonly ('recommended' | 'correctness' | 'business-flow' | 'none')[];

export interface ValidationRunOptions {
  preset?: ValidationPreset | 'none';
  strict?: boolean;
  semantics?: boolean;
  diagram?: boolean;
  appearance?: boolean;
  schema?: boolean;
  viewConfig?: ViewConfig;
  schemaValidator?: (xml: string) => Promise<SharedDiagnostic[]>;
}

export interface ValidationRunResult {
  ok: boolean;
  preset: string;
  strict: boolean;
  counts: { error: number; warning: number; info: number };
  checks: string[];
  diagnostics: Diagnostic[];
}

export function runValidation(
  api: Pick<BpmnApi, 'lint' | 'lintView' | 'validateSemantics' | 'validateDiagram' | 'validateAppearance'>,
  doc: XmlDocument,
  options?: ValidationRunOptions,
): Promise<ValidationRunResult>;

export interface CreateDiagramOptions {
  collaboration?: boolean;
  processId?: string;
  name?: string;
  targetNamespace?: string;
  direction?: LayoutDirection;
  lanes?: (string | { id: string; name: string })[];
  empty?: boolean;
}

export function escapeXmlAttr(value: string): string;
export function buildInitialXml(options?: CreateDiagramOptions): string;
export function buildInitialBpmnXml(options?: CreateDiagramOptions): string;
export function createDiagramDocument(
  api: Pick<BpmnApi, 'parse' | 'layout' | 'stringify'>,
  options?: CreateDiagramOptions,
): { doc: XmlDocument; xml: string; revision: string };

export type OperationKind = 'command' | 'editorMethod' | 'helper';
export interface OperationDefinition {
  type: string;
  kind: OperationKind;
  executor: string;
  description: string;
  schema: Record<string, unknown>;
}
export type SharedOperation = Record<string, unknown> & { type: string };

export const COMMAND_OPERATIONS: OperationDefinition[];
export const EDITOR_METHOD_OPERATIONS: OperationDefinition[];
export const HELPER_OPERATIONS: OperationDefinition[];
export const ALL_CLI_OPERATIONS: OperationDefinition[];
export const ALL_SHARED_OPERATIONS: OperationDefinition[];

export function normalizeOperationsPayload(payload: unknown): SharedOperation[] | null;
export function classifyOperation(op: unknown): { kind: OperationKind | 'invalid' | 'unknown'; def: OperationDefinition | null };
export function validateOperations(operations: unknown, options?: { allowHelpers?: boolean }): SharedDiagnostic[];

export interface PaletteExtensionSpec {
  namespace: string;
  element: string;
  prefix?: string;
  attributes?: Record<string, string>;
  mergeProperties?: boolean;
}

export interface CustomPaletteItem {
  id: string;
  label: string;
  description?: string;
  bpmnType?: string;
  category?: string;
  defaultProperties?: Record<string, string>;
  extensionNamespace?: string;
  extensionElement?: string;
  extensionPrefix?: string;
  extensions?: PaletteExtensionSpec[];
}

export function executeOperations(
  editor: Editor,
  operations: SharedOperation[],
  options?: { diagramId?: string; diagramKey?: string; palette?: CustomPaletteItem[]; api?: Pick<BpmnApi, 'drawDetailed'> },
): { state: XmlDocument; applied: { total: number; commands: number; editorMethods: number; helpers?: number } };

export function getOperationsSchema(options?: {
  kind?: 'all' | 'command' | 'editorMethod' | 'helper';
  name?: string;
  includeHelpers?: boolean;
}): {
  schemaVersion: string;
  format: string;
  distinction: Record<string, string>;
  counts: { total: number; command: number; editorMethod: number; helper?: number };
  operations: OperationDefinition[];
  jsonSchema: Record<string, unknown>;
};

export type InspectDetail = 'summary' | 'semantic' | 'geometry' | 'full';
export function collectDetailedDiagrams(api: Pick<BpmnApi, 'drawDetailed'>, doc: XmlDocument, options?: { diagramKey?: string }): DetailedDrawingResult[];
export function buildInspectSummary(doc: XmlDocument, detailedDiagrams: DetailedDrawingResult[], options?: { file?: string; revision?: string; elementId?: string }): Record<string, unknown>;
export function inspectDocument(api: Pick<BpmnApi, 'drawDetailed' | 'stringify'>, doc: XmlDocument, options?: { detail?: InspectDetail; diagramKey?: string; elementId?: string; file?: string; revision?: string }): Record<string, unknown>;

export type DiffMode = 'summary' | 'semantic' | 'di-identity' | 'xml' | 'standard';
export function buildDiffSummary(api: Pick<BpmnApi, 'diffDetailed' | 'stringify'>, beforeDoc: XmlDocument, afterDoc: XmlDocument, options?: { beforeMeta?: Record<string, unknown>; afterMeta?: Record<string, unknown>; beforeRevision?: string; afterRevision?: string }): Record<string, unknown>;
export function diffDocuments(api: Pick<BpmnApi, 'diff' | 'diffDetailed' | 'diffXml' | 'stringify'>, beforeDoc: XmlDocument, afterDoc: XmlDocument, options?: { mode?: DiffMode; beforeXml?: string; afterXml?: string; beforeMeta?: Record<string, unknown>; afterMeta?: Record<string, unknown>; beforeRevision?: string; afterRevision?: string }): Record<string, unknown> | DiffResult | DetailedDiffResult;

export function analyzeDocument(api: Pick<BpmnApi, 'drawDetailed' | 'lint' | 'lintView' | 'validateSemantics' | 'validateDiagram' | 'validateAppearance' | 'stringify'>, doc: XmlDocument, options?: { preset?: ValidationPreset | 'none'; palette?: CustomPaletteItem[]; revision?: string }): Promise<Record<string, unknown>>;

export interface AtomicTransactionOptions {
  api: BpmnApi;
  editor?: Editor;
  sourceXml?: string;
  operations: SharedOperation[] | { operations: SharedOperation[] };
  expectedRevision?: string;
  dryRun?: boolean;
  layout?: boolean;
  regenerateRootId?: string;
  direction?: LayoutDirection;
  diagramId?: string;
  diagramKey?: string;
  preset?: ValidationPreset | 'none';
  strict?: boolean;
  semantics?: boolean;
  diagram?: boolean;
  appearance?: boolean;
  schema?: boolean;
  viewConfig?: ViewConfig;
  schemaValidator?: (xml: string) => Promise<SharedDiagnostic[]>;
  palette?: CustomPaletteItem[];
  allowHelpers?: boolean;
  maxOperations?: number;
  maxXmlBytes?: number;
  beforeCommit?: (context: Record<string, unknown>) => boolean | { allow: boolean; reason?: string } | void | Promise<boolean | { allow: boolean; reason?: string } | void>;
  signal?: AbortSignal;
  commitFn?: (context: Record<string, unknown>) => void | Promise<void>;
}

export function runAtomicTransaction(options: AtomicTransactionOptions): Promise<Record<string, unknown>>;
