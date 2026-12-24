import { atomicWriteText, fileExists } from '../io.mjs';
import { runValidation } from '../validation.mjs';

function escapeXmlAttr(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function buildInitialXml({ collaboration, processId, name, targetNamespace }) {
  const procAttrName = name ? ` name="${escapeXmlAttr(name)}"` : '';
  const taskName = 'Initial Task';
  const body = [
    `    <startEvent id="StartEvent_1" name="Start">`,
    `      <outgoing>Flow_1</outgoing>`,
    `    </startEvent>`,
    `    <task id="Task_1" name="${taskName}">`,
    `      <incoming>Flow_1</incoming>`,
    `      <outgoing>Flow_2</outgoing>`,
    `    </task>`,
    `    <endEvent id="EndEvent_1" name="End">`,
    `      <incoming>Flow_2</incoming>`,
    `    </endEvent>`,
    `    <sequenceFlow id="Flow_1" sourceRef="StartEvent_1" targetRef="Task_1"/>`,
    `    <sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="EndEvent_1"/>`,
  ].join('\n');

  if (collaboration) {
    const participantName = escapeXmlAttr(name || 'Main Pool');
    return [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"`,
      `  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"`,
      `  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"`,
      `  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"`,
      `  id="Definitions_1" targetNamespace="${escapeXmlAttr(targetNamespace)}">`,
      `  <collaboration id="Collaboration_1">`,
      `    <participant id="Participant_1" name="${participantName}" processRef="${escapeXmlAttr(processId)}"/>`,
      `  </collaboration>`,
      `  <process id="${escapeXmlAttr(processId)}" isExecutable="false"${procAttrName}>`,
      body,
      `  </process>`,
      `</definitions>`,
      '',
    ].join('\n');
  }

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"`,
    `  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"`,
    `  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"`,
    `  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"`,
    `  id="Definitions_1" targetNamespace="${escapeXmlAttr(targetNamespace)}">`,
    `  <process id="${escapeXmlAttr(processId)}" isExecutable="false"${procAttrName}>`,
    body,
    `  </process>`,
    `</definitions>`,
    '',
  ].join('\n');
}

export async function runInit(api, args) {
  let filePath;
  let collaboration = false;
  let processId = 'Process_1';
  let name;
  let targetNamespace = 'https://example.com/bpmn';
  let direction = 'LR';
  let force = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--collaboration') {
      collaboration = true;
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--process-id' && i + 1 < args.length) {
      processId = args[++i];
    } else if (arg === '--name' && i + 1 < args.length) {
      name = args[++i];
    } else if (arg === '--namespace' && i + 1 < args.length) {
      targetNamespace = args[++i];
    } else if (arg === '--direction' && i + 1 < args.length) {
      direction = args[++i];
      if (!['LR', 'RL', 'TB', 'BT'].includes(direction)) {
        return { exitCode: 2, error: `Invalid --direction "${direction}". Expected LR, RL, TB, or BT.` };
      }
    } else if (arg.startsWith('-')) {
      return { exitCode: 2, error: `Unknown option for init: ${arg}` };
    } else if (!filePath) {
      filePath = arg;
    } else {
      return { exitCode: 2, error: `Unexpected argument for init: ${arg}` };
    }
  }

  if (!filePath) {
    return { exitCode: 2, error: 'Usage: bpmn init <file> [--collaboration] [--process-id ID] [--name NAME] [--direction LR|RL|TB|BT] [--force]' };
  }

  if (!force && (await fileExists(filePath))) {
    return {
      exitCode: 1,
      output: {
        ok: false,
        file: filePath,
        diagnostics: [{
          code: 'file-exists',
          severity: 'error',
          message: `Refusing to overwrite existing file "${filePath}". Pass --force to overwrite.`,
        }],
      },
    };
  }

  const rawXml = buildInitialXml({ collaboration, processId, name, targetNamespace });
  const parsed = api.parse(rawXml);
  const laidOut = api.layout(parsed, { direction });
  const finalXml = api.stringify(laidOut);
  const verified = api.parse(finalXml);
  const validation = await runValidation(api, verified, {
    preset: 'recommended',
    semantics: true,
    diagram: true,
    strict: true,
  });

  if (!validation.ok) {
    return {
      exitCode: 1,
      output: {
        ok: false,
        file: filePath,
        diagnostics: validation.diagnostics,
      },
    };
  }

  const { revision } = await atomicWriteText(filePath, finalXml);
  return {
    exitCode: 0,
    output: {
      ok: true,
      file: filePath,
      revision,
      kind: collaboration ? 'collaboration' : 'process',
      processId,
      diagramIds: verified.diagramIds,
    },
  };
}
