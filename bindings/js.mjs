import { invoke } from './core.mjs';
import { createApi } from './api.mjs';

export { BpmnError } from './api.mjs';
export const bpmn = createApi(invoke);
export const { parse, stringify, stringifyInteroperable, validateSemantics, validateDiagram, validateAppearance, lint, layout, draw, renderSvg, drawDetailed, renderSvgDetailed, diff, diffDetailed, diffXml, validateSimulation, properties,
  validateTemplate, templateFields, templateCompatible, createEditor, createSimulator } = bpmn;
