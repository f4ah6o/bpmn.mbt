import { activityIOXml, procedureXml, readProcedureXml } from "./procedure-xml.mjs";
import { createIconRegistry, viewTarget, focusViewTarget, groupProcedures, ungroupProcedure } from "./view-tools.mjs";
import {viewSnapshot,compareViews,compareViewModels,comparisonLink, readComparisonLink, clearComparisonLink, connectViewScroll, comparisonZoom, connectViewGuides,mapViewY} from "./view-comparison.mjs";
export class BpmnError extends Error {
  constructor(diagnostic) {
    super(diagnostic.message);
    this.name = 'BpmnError';
    this.diagnostic = diagnostic;
  }
}

function withGeneratedValues(command) {
  if (command.type !== 'applyTemplate' && command.type !== 'setTemplateField') return command;
  const fields = command.template?.properties;
  if (!Array.isArray(fields)) return command;
  const generatedValues = fields.map((field) => field?.generatedValue?.type === 'uuid' && field.value == null
    ? globalThis.crypto?.randomUUID?.() ?? ''
    : '');
  return { ...command, generatedValues };
}

export function createApi(invoke) {
  function call(op, args = {}) {
    const reply = JSON.parse(invoke(JSON.stringify({ ...args, op })));
    if (!reply.ok) throw new BpmnError(reply.diagnostic);
    return reply.value;
  }

  const document = ({ xml, extensions = [] }) => ({ xml, extensions });
  const parse = (xml, extensions = []) => ({ ...call('parse', { xml, extensions }), extensions });
  const formatView = (doc, options = {}) => call('formatView', { ...document(doc), options });
  return {
    parse,
    stringify: (doc) => call('stringify', document(doc)),
    stringifyInteroperable: (doc, options) => call('stringifyInteroperable', {
      ...document(doc), preserveDocumentation: options?.preserveDocumentation,
    }),
    validateAppearance: (doc) => call('validateAppearance', document(doc)),
    validateDiagram: (doc) => call('validateDiagram', document(doc)),
    validateSemantics: (doc) => call('validateSemantics', document(doc)),
    exportProcessIR: (doc, options = {}) => call('exportProcessIR', {
      ...document(doc),
      processId: options?.processId,
      includeExtensions: options?.includeExtensions,
    }),
    lint: (doc, options) => call('lint', { ...document(doc), ...options }),
    layout: (doc, options) => ({
      ...call('layout', { ...document(doc), ...options }), extensions: doc.extensions ?? []
    }),
    renderView: (doc, options = {}) => call('renderView', { ...document(doc), options }),
    lintView: (doc, options = {}) => call('lintView', { ...document(doc), options }),
    formatView,
    activityIOXml, procedureXml, readProcedureXml, createIconRegistry, viewTarget, focusViewTarget, groupProcedures, ungroupProcedure,
    compareViewModels, comparisonLink, readComparisonLink, clearComparisonLink, connectViewScroll, comparisonZoom, connectViewGuides, mapViewY,
    viewSnapshot: (doc, options) => viewSnapshot(formatView, doc, options),
    compareViewXml: (before, after, options) => compareViews(formatView, parse(before), parse(after), options),
    compareViews: (before, after, options) => compareViews(formatView, before, after, options),
    processMetrics: (doc, options = {}) => call('processMetrics', { ...document(doc), options }),
    compareProcesses: (asIs, toBe, options = {}) => call('compareProcesses', { asIs: document(asIs), toBe: document(toBe), options }),
    renderComparisonMarkdown: (asIs, toBe, options = {}) => call('renderComparisonMarkdown', { asIs: document(asIs), toBe: document(toBe), options }),
    renderComparisonSvg: (asIs, toBe, options = {}) => call('renderComparisonSvg', { asIs: document(asIs), toBe: document(toBe), options }),
    renderSvg: (doc, diagramIdOrOptions) =>
      diagramIdOrOptions && typeof diagramIdOrOptions === 'object'
        ? call('renderSvgWithOptions', { ...document(doc), options: diagramIdOrOptions })
        : call('renderSvg', { ...document(doc), diagramId: diagramIdOrOptions }),
    renderSvgWithOptions: (doc, options = {}) => call('renderSvgWithOptions', { ...document(doc), options }),
    renderAnimatedSvg: (doc, options = {}) => call('renderAnimatedSvg', { ...document(doc), options }),
    renderInteractiveSvg: (doc, options = {}) => call('renderInteractiveSvg', { ...document(doc), options }),
    renderSimulationSvg: (doc, options = {}) => call('renderSimulationSvg', { ...document(doc), options }),
    renderDiffSvg: (before, after, options = {}) => call('renderDiffSvg', { before: document(before), after: document(after), options }),
    buildScene: (doc, options = {}) => call('buildScene', { ...document(doc), options }),
    planTransition: (doc, optionsA = {}, optionsB = {}) => call('planTransition', { ...document(doc), optionsA, optionsB }),
    draw: (doc, diagramId) => call('draw', { ...document(doc), diagramId }),
    drawDetailed: (doc, diagramKey) => call('drawDetailed', { ...document(doc), diagramKey }),
    renderSvgDetailed: (doc, diagramKey) => call('renderSvgDetailed', { ...document(doc), diagramKey }),
    diff: (before, after) => call('diff', { before: document(before), after: document(after) }),
    diffDetailed: (before, after) => call('diffDetailed', { before: document(before), after: document(after) }),
    properties: (doc, id) => call('properties', { ...document(doc), id }),
    templateCompatible: (doc, id, template) => call('templateCompatible', { ...document(doc), id, template }),
    templateFields: (doc, id, template) => call('templateFields', { ...document(doc), id, template }),
    validateTemplate: (template) => call('validateTemplate', { template }),
    diffXml: (before, after) => call('diffXml', { before, after }),
    validateSimulation: (doc, processId, startId) => call('validateSimulation', { ...document(doc), processId, startId }),
    createEditor(doc, { historyLimit = 50 } = {}) {
      if (!Number.isInteger(historyLimit) || historyLimit < 0 || historyLimit > 2147483647) throw new RangeError("Invalid historyLimit");
      const { handle } = call('createEditor', { ...document(doc), historyLimit });
      const op = (name, args) => call(name, { handle, ...args });
      const state = (name, args) => ({ ...op(name, args), extensions: doc.extensions ?? [] });
      return {
        state: () => state('editorState'),
        canAddBoundaryTimer: (id) => op('canAddBoundaryTimer', { id }),
        boundaryTimerMinutes: (id) => op('boundaryTimerMinutes', { id }),
        userTaskDefaultOptions: (id) => op('userTaskDefaultOptions', { id }),
        gatewayDefaultOptions: (id) => op('gatewayDefaultOptions', { id }),
        messageBindingOptions: (id) => op('messageBindingOptions', { id }),
        messageRebindingOptions: (id) => op('messageRebindingOptions', { id }),
        apply: (command, diagramId) => state('apply', { command: withGeneratedValues(command), diagramId }),
        applyOnDiagram: (command, diagramKey) => state('apply', { command: withGeneratedValues(command), diagramKey }),
        applyBatch: (commands, diagramId) => state('applyBatch', { commands: commands.map(withGeneratedValues), diagramId }),
        applyBatchOnDiagram: (commands, diagramKey) => state('applyBatch', { commands: commands.map(withGeneratedValues), diagramKey }),
        moveSelection: (moves, diagramKey, delta) => state('moveSelection', { moves, diagramKey, delta }),
        moveTaskGrowingSubprocess: (address, point) => state('moveTaskGrowingSubprocess', { ...address, x: point.x, y: point.y }),
        moveTaskToLane: (address, laneId, point) => state('moveTaskToLane', { ...address, laneId, x: point.x, y: point.y }),
        arrangeSelection: (diKeys, diagramKey, mode) => state('arrangeSelection', { diKeys, diagramKey, mode }),
        copySelection: (ids, diagramKey) => op('copySelection', { ids, diagramKey }),
        cutSelection: (ids, diagramKey) => op('cutSelection', { ids, diagramKey }),
        pasteSelection: (fragment, diagramKey, dx, dy) => state('pasteSelection', { fragment, diagramKey, dx, dy }),
        commitDocument: (nextDoc) => state('commitDocument', document(nextDoc)),
        undo: () => state('undo'),
        redo: () => state('redo'),
        draw: (diagramId) => op('draw', { diagramId }),
        renderSvg: (diagramId) => op('renderSvg', { diagramId }),
        drawDetailed: (diagramKey) => op('drawDetailed', { diagramKey }),
        renderSvgDetailed: (diagramKey) => op('renderSvgDetailed', { diagramKey }),
        validateAppearance: () => op('validateAppearance'),
        validateDiagram: () => op('validateDiagram'),
        validateSemantics: () => op('validateSemantics'),
        lint: (options) => op('lint', options),
        templateFields: (id, template) => op('templateFields', { id, template }),
        properties: (id) => op('properties', { id }),
        dispose: () => op('closeEditor'),
      };
    },
    createSimulator(doc, processId, startId) {
      const handle = call('createSimulator', { ...document(doc), processId, startId });
      return {
        state: () => call('simulationState', { handle }),
        step: (options) => call('step', { handle, ...options }),
        boundaryTargets: () => call('boundaryTargets', { handle }),
        triggerBoundary: (boundaryId, host) => call('triggerBoundary', { handle, boundaryId, host }),
        reset: () => call('reset', { handle }),
        dispose: () => call('closeSimulator', { handle }),
      };
    },
  };
}
