import { invoke } from './core.mjs';
import { createApi } from './api.mjs';

export { BpmnError } from './api.mjs';
export const bpmn = createApi(invoke);
export const { parse, stringify, stringifyInteroperable, validateSemantics, exportProcessIR, validateDiagram, validateAppearance, renderView, lintView, formatView, activityIOXml, procedureXml, readProcedureXml, createIconRegistry, viewTarget, focusViewTarget, groupProcedures, ungroupProcedure, viewSnapshot, compareViewXml, compareViewModels, compareViews, comparisonLink, readComparisonLink, clearComparisonLink, connectViewScroll, comparisonZoom, connectViewGuides, mapViewY, lint, layout, draw, renderSvg, drawDetailed, renderSvgDetailed, diff, diffDetailed, diffXml, validateSimulation, properties,
  validateTemplate, templateFields, templateCompatible, createEditor, createSimulator } = bpmn;
