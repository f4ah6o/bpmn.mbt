import { createApi } from './api.mjs';
export { BpmnError } from './api.mjs';

export async function loadBpmn(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes, {
    spectest: { print_char() {} },
  }, {
    builtins: ['js-string'],
    importedStringConstants: '_',
  });
  return createApi(instance.exports.invoke);
}
