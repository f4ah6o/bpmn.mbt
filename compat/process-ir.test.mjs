import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bpmn, parse, exportProcessIR } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const FIXTURE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:zeebe="http://camunda.org/schema/zeebe/1.0"
  id="Defs_1"
  targetNamespace="http://example.com/bpmn"
  expressionLanguage="http://www.omg.org/spec/BPMN/20100524/FEEL">
  <!-- Comment with fake <bpmn:userTask id="Fake_Task" name="a > b"/> -->
  <bpmn:process id="Proc_Main" name="Main &gt; Flow" isExecutable="true">
    <bpmn:laneSet id="LaneSet_1">
      <bpmn:lane id="Lane_Staff" name="Staff">
        <bpmn:flowNodeRef>Start_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_Review</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="Start_1" name="Start"/>
    <bpmn:userTask id="Task_Review" name="Review &gt; 10">
      <bpmn:extensionElements>
        <zeebe:assignmentDefinition assignee="librarian" candidateGroups="staff"/>
      </bpmn:extensionElements>
    </bpmn:userTask>
    <bpmn:boundaryEvent id="Boundary_Timer" attachedToRef="Task_Review" cancelActivity="true">
      <bpmn:timerEventDefinition id="TimerDef_1">
        <bpmn:timeDuration>PT30M</bpmn:timeDuration>
      </bpmn:timerEventDefinition>
    </bpmn:boundaryEvent>
    <bpmn:exclusiveGateway id="Gw_Decide" default="Flow_Default"/>
    <bpmn:endEvent id="End_Approved" name="Approved"/>
    <bpmn:endEvent id="End_Rejected" name="Rejected"/>
    <bpmn:endEvent id="End_Timeout" name="Timed Out"/>
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Task_Review"/>
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_Review" targetRef="Gw_Decide"/>
    <bpmn:sequenceFlow id="Flow_Approve" sourceRef="Gw_Decide" targetRef="End_Approved">
      <bpmn:conditionExpression><![CDATA[amount > 10 && status = "ok"]]></bpmn:conditionExpression>
    </bpmn:sequenceFlow>
    <bpmn:sequenceFlow id="Flow_Default" sourceRef="Gw_Decide" targetRef="End_Rejected"/>
    <bpmn:sequenceFlow id="Flow_Timeout" sourceRef="Boundary_Timer" targetRef="End_Timeout"/>
  </bpmn:process>
  <bpmn:process id="Proc_Secondary" name="Secondary" isExecutable="false">
    <bpmn:startEvent id="Start_2"/>
    <bpmn:endEvent id="End_2"/>
    <bpmn:sequenceFlow id="Flow_S1" sourceRef="Start_2" targetRef="End_2"/>
  </bpmn:process>
</bpmn:definitions>`;

test('exportProcessIR produces deterministic schema-conformant IR with JS/Wasm-GC parity', async () => {
  const schema = JSON.parse(await readFile(new URL('../bindings/process-ir.schema.json', import.meta.url), 'utf8'));
  assert.equal(schema.properties.ir_version.const, 'bpmn.mbt/process-ir@1');

  const doc = parse(FIXTURE_XML);
  const irJs = exportProcessIR(doc);
  assert.equal(irJs.ir_version, 'bpmn.mbt/process-ir@1');
  assert.equal(irJs.definitions_id, 'Defs_1');
  assert.equal(irJs.expression_language, 'http://www.omg.org/spec/BPMN/20100524/FEEL');
  assert.equal(irJs.processes.length, 2);

  const main = irJs.processes[0];
  assert.equal(main.id, 'Proc_Main');
  assert.equal(main.name, 'Main > Flow');
  assert.equal(main.is_executable, true);
  assert.equal(main.nodes.some((n) => n.id === 'Fake_Task'), false);
  assert.equal(main.lanes.length, 1);
  assert.deepEqual(main.lanes[0].flow_node_refs, ['Start_1', 'Task_Review']);

  const task = main.nodes.find((n) => n.id === 'Task_Review');
  assert.equal(task.name, 'Review > 10');
  assert.equal(task.extensions.length, 1);
  assert.equal(task.extensions[0].local_name, 'assignmentDefinition');
  assert.equal(task.extensions[0].attributes.assignee, 'librarian');

  const boundary = main.nodes.find((n) => n.id === 'Boundary_Timer');
  assert.equal(boundary.attached_to_ref, 'Task_Review');
  assert.equal(boundary.cancel_activity, true);
  assert.equal(boundary.event_definitions.length, 1);
  assert.equal(boundary.event_definitions[0].kind, 'TimerEventDefinition');
  assert.equal(boundary.event_definitions[0].time_duration, 'PT30M');

  const approveFlow = main.flows.find((f) => f.id === 'Flow_Approve');
  assert.equal(approveFlow.condition.expression, 'amount > 10 && status = "ok"');
  assert.equal(approveFlow.condition.language, 'http://www.omg.org/spec/BPMN/20100524/FEEL');
  assert.equal(approveFlow.is_default, false);

  const defaultFlow = main.flows.find((f) => f.id === 'Flow_Default');
  assert.equal(defaultFlow.is_default, true);

  // Filter by processId & exclude extensions
  const filtered = bpmn.exportProcessIR(doc, { processId: 'Proc_Main', includeExtensions: false });
  assert.equal(filtered.processes.length, 1);
  assert.equal(filtered.processes[0].id, 'Proc_Main');
  const taskNoExt = filtered.processes[0].nodes.find((n) => n.id === 'Task_Review');
  assert.deepEqual(taskNoExt.extensions, []);

  // Unknown processId throws BpmnError
  assert.throws(() => exportProcessIR(doc, { processId: 'No_Such_Process' }), /unknown-process|No_Such_Process/);

  // Validate against JSON Schema using Ajv 2020-12 when available (mandatory in CI)
  try {
    const { default: Ajv2020 } = await import('ajv/dist/2020.js');
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    const validate = ajv.compile(schema);
    assert.equal(validate(irJs), true, JSON.stringify(validate.errors));
    assert.equal(validate(filtered), true, JSON.stringify(validate.errors));
  } catch (err) {
    if (err?.code !== 'ERR_MODULE_NOT_FOUND' || process.env.CI) throw err;
  }

  // Wasm-GC parity check (byte-identical JSON) when runtime supports Wasm-GC
  if (typeof WebAssembly !== 'undefined') {
    try {
      const wasmBytes = await readFile(new URL('../dist/bindings/core.wasm', import.meta.url));
      const wasmBpmn = await loadBpmn(wasmBytes);
      const wasmDoc = wasmBpmn.parse(FIXTURE_XML);
      const irWasm = wasmBpmn.exportProcessIR(wasmDoc);
      assert.equal(JSON.stringify(irWasm), JSON.stringify(irJs));
    } catch (err) {
      // Node 18 lacks Wasm-GC; CI runs Node 26 where Wasm-GC must pass
      const major = Number(process.versions.node.split('.')[0]);
      if (major >= 22) throw err;
    }
  }
});

test('exportProcessIR handles default BPMN namespace and raw > inside quoted attributes', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Defs_DefaultNs">
  <process id="Proc_DefaultNs" name="A > B" isExecutable="true">
    <startEvent id="Start_Default"/>
    <serviceTask id="Task_Gt" name="x > 0"/>
    <endEvent id="End_Default"/>
    <sequenceFlow id="Flow_A" sourceRef="Start_Default" targetRef="Task_Gt"/>
    <sequenceFlow id="Flow_B" sourceRef="Task_Gt" targetRef="End_Default"/>
  </process>
</definitions>`;
  const ir = exportProcessIR(parse(xml));
  assert.equal(ir.processes.length, 1);
  assert.equal(ir.processes[0].id, 'Proc_DefaultNs');
  assert.equal(ir.processes[0].name, 'A > B');
  const task = ir.processes[0].nodes.find((n) => n.id === 'Task_Gt');
  assert.equal(task.name, 'x > 0');
  assert.equal(task.kind, 'ServiceTask');
});
