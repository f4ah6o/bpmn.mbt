import type { BpmnApi } from './api.mjs';
export { BpmnError } from './api.mjs';
export function loadBpmn(bytes: BufferSource): Promise<BpmnApi>;
