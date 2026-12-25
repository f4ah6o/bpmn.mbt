import type { ViewMatch, ViewSnapshot, BpmnApi, Editor, XmlDocument } from '../bindings/api.d.mts';
import type { CustomPaletteItem, SharedDiagnostic } from '../shared/index.d.mts';

export type WebMCPMode = 'read-only' | 'edit';
export type WebMCPApiStyle = 'toolManager' | 'documentModelContext' | 'navigatorModelContext' | 'custom';

export interface WebMCPSpecInfo {
  readonly spec: string;
  readonly verifiedDate: string;
  readonly specUrl: string;
  readonly supportedSurfaces: readonly string[];
}

export const WEBMCP_SPEC_INFO: WebMCPSpecInfo;
export const READ_ONLY_TOOL_NAMES: readonly string[];
export const EDITING_TOOL_NAMES: readonly string[];
export const WEBMCP_TOOL_NAMES: readonly string[];

export interface WebMCPSurfaceInfo {
  supported: boolean;
  apiStyle: WebMCPApiStyle | null;
  target: WebMCPTargetSurface | null;
}

export interface WebMCPTargetSurface {
  apiStyle?: WebMCPApiStyle;
  registerTool(descriptor: Record<string, unknown>, options?: { signal?: AbortSignal; exposedTo?: unknown }): void | Promise<void>;
  unregisterTool?(name: string): void;
  waitForToolsUntil?(promise: Promise<unknown>): void;
}

export interface WebMCPPermissions {
  canEdit?: boolean;
  allowCreateDiagram?: boolean;
  allowApply?: boolean;
  allowLayout?: boolean;
  allowUndoRedo?: boolean;
  allowedTools?: string[];
  deniedTools?: string[];
}

export interface WebMCPLimits {
  maxOperations?: number;
  maxXmlBytes?: number;
}

export interface WebMCPChangeEvent {
  tool: string;
  beforeRevision: string;
  revision: string;
  changed: boolean;
  xml: string;
  document: XmlDocument;
  applied?: Record<string, unknown>;
  layout?: Record<string, unknown>;
  diff?: Record<string, unknown>;
  validation?: Record<string, unknown>;
}

export interface BpmnWebMCPHost {
  getEditor(): Editor | null | undefined;
  getSelection?(): string[];
  getPalette?(): CustomPaletteItem[];
  getPermissions?(): WebMCPPermissions | null | undefined;
  beforeCommit?(context: Record<string, unknown>): boolean | { allow: boolean; reason?: string } | void | Promise<boolean | { allow: boolean; reason?: string } | void>;
  onChange?(event: WebMCPChangeEvent): void;
}

export interface WebMCPToolEvent {
  tool: string;
  baseName: string;
  ok: boolean;
  durationMs: number;
  result: Record<string, unknown>;
}

export interface ViewComparisonHost {
  get(): {before:ViewSnapshot; after:ViewSnapshot; matches:readonly ViewMatch[]};
  setMatches?(matches:ViewMatch[]):void;
}
export interface WebMCPOptions {
  comparison?: ViewComparisonHost;
  editor?: Editor;
  host?: BpmnWebMCPHost;
  api?: BpmnApi;
  mode?: WebMCPMode;
  includeWriteTools?: boolean;
  prefix?: string;
  tools?: string[];
  palette?: CustomPaletteItem[];
  permissions?: WebMCPPermissions;
  limits?: WebMCPLimits;
  getSelection?: () => string[];
  beforeCommit?: BpmnWebMCPHost['beforeCommit'];
  onChange?: (event: WebMCPChangeEvent) => void;
  onToolEvent?: (event: WebMCPToolEvent) => void;
  schemaValidator?: (xml: string) => Promise<SharedDiagnostic[]>;
  target?: WebMCPTargetSurface;
  signal?: AbortSignal;
  exposedTo?: unknown;
}

export interface WebMCPToolAnnotations {
  readOnlyHint: boolean;
  untrustedContentHint: boolean;
  consequentialHint: boolean;
}

export interface WebMCPToolDefinition {
  name: string;
  baseName: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  annotations: WebMCPToolAnnotations;
  execute(input?: Record<string, unknown>, context?: { signal?: AbortSignal }): Promise<Record<string, unknown>>;
}

export interface WebMCPRegistrationStatus {
  supported: boolean;
  apiStyle: WebMCPApiStyle | null;
  active: boolean;
  mode: WebMCPMode;
  prefix: string;
  registeredCount: number;
  toolCount: number;
  toolNames: string[];
}

export interface WebMCPRegistration {
  readonly supported: boolean;
  readonly apiStyle: WebMCPApiStyle | null;
  readonly active: boolean;
  readonly mode: WebMCPMode;
  readonly prefix: string;
  readonly tools: WebMCPToolDefinition[];
  readonly toolNames: string[];
  readonly pending: Promise<void>;
  setMode(mode: WebMCPMode): void;
  executeTool(name: string, input?: Record<string, unknown>, context?: { signal?: AbortSignal }): Promise<Record<string, unknown>>;
  getStatus(): WebMCPRegistrationStatus;
  dispose(): void;
}

export function validateToolName(name: string): string;
export function detectWebMCPSurface(explicitTarget?: WebMCPTargetSurface): WebMCPSurfaceInfo;
export function isWebMCPSupported(explicitTarget?: WebMCPTargetSurface): boolean;
export function createWebMCPTools(options?: WebMCPOptions): WebMCPToolDefinition[];
export function registerWebMCP(options?: WebMCPOptions): WebMCPRegistration;
