import { render } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import './styles.css';
import { bpmn } from '../../dist/bindings/js.mjs';
import { ProcessCompareView } from './process-compare';

const SAMPLE_AS_IS = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
             xmlns:bf="https://github.com/f4ah6o/bpmn.mbt/business-flow/1"
             id="Defs_AsIs" targetNamespace="urn:sample:expense:as-is">
  <process id="Expense_AsIs" name="経費精算 (As-Is)" isExecutable="false">
    <laneSet id="LS_AsIs">
      <lane id="Lane_Applicant" name="申請者">
        <flowNodeRef>Start_1</flowNodeRef>
        <flowNodeRef>Task_FillPaper</flowNodeRef>
        <flowNodeRef>Task_SubmitPaper</flowNodeRef>
      </lane>
      <lane id="Lane_Manager" name="上長">
        <flowNodeRef>Task_Approve</flowNodeRef>
      </lane>
      <lane id="Lane_Accounting" name="経理">
        <flowNodeRef>Task_CheckReceipt</flowNodeRef>
        <flowNodeRef>Task_ManualEntry</flowNodeRef>
        <flowNodeRef>End_1</flowNodeRef>
      </lane>
    </laneSet>
    <startEvent id="Start_1" name="経費発生"/>
    <userTask id="Task_FillPaper" name="紙の申請書を記入">
      <extensionElements><bf:view medium="paper" operation="create"/></extensionElements>
    </userTask>
    <userTask id="Task_SubmitPaper" name="領収書を添付して提出">
      <extensionElements><bf:view medium="paper" operation="submit"/></extensionElements>
    </userTask>
    <userTask id="Task_Approve" name="上長が押印承認">
      <extensionElements><bf:view medium="paper" operation="approve"/></extensionElements>
    </userTask>
    <userTask id="Task_CheckReceipt" name="領収書と申請書を突合">
      <extensionElements><bf:view medium="paper" operation="check"/></extensionElements>
    </userTask>
    <userTask id="Task_ManualEntry" name="会計システムへ手入力">
      <extensionElements><bf:view medium="electronic" operation="entry"/></extensionElements>
    </userTask>
    <endEvent id="End_1" name="精算完了"/>
    <dataObject id="DO_PaperForm"/>
    <dataObjectReference id="DOR_PaperForm" name="紙の経費申請書" dataObjectRef="DO_PaperForm">
      <extensionElements><bf:view medium="paper"/></extensionElements>
    </dataObjectReference>
    <sequenceFlow id="SF_1" sourceRef="Start_1" targetRef="Task_FillPaper"/>
    <sequenceFlow id="SF_2" sourceRef="Task_FillPaper" targetRef="Task_SubmitPaper"/>
    <sequenceFlow id="SF_3" sourceRef="Task_SubmitPaper" targetRef="Task_Approve"/>
    <sequenceFlow id="SF_4" sourceRef="Task_Approve" targetRef="Task_CheckReceipt"/>
    <sequenceFlow id="SF_5" sourceRef="Task_CheckReceipt" targetRef="Task_ManualEntry"/>
    <sequenceFlow id="SF_6" sourceRef="Task_ManualEntry" targetRef="End_1"/>
  </process>
</definitions>`;

const SAMPLE_TO_BE = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
             xmlns:bf="https://github.com/f4ah6o/bpmn.mbt/business-flow/1"
             id="Defs_ToBe" targetNamespace="urn:sample:expense:to-be">
  <process id="Expense_ToBe" name="経費精算 (To-Be)" isExecutable="false">
    <laneSet id="LS_ToBe">
      <lane id="Lane_Applicant" name="申請者">
        <flowNodeRef>Start_1</flowNodeRef>
        <flowNodeRef>Task_WebApply</flowNodeRef>
      </lane>
      <lane id="Lane_Manager" name="上長">
        <flowNodeRef>Task_Approve</flowNodeRef>
      </lane>
      <lane id="Lane_System" name="経費システム">
        <extensionElements><bf:view role="system"/></extensionElements>
        <flowNodeRef>Task_AutoCheck</flowNodeRef>
        <flowNodeRef>Task_AutoSync</flowNodeRef>
        <flowNodeRef>End_1</flowNodeRef>
      </lane>
    </laneSet>
    <startEvent id="Start_1" name="経費発生"/>
    <userTask id="Task_WebApply" name="Webフォームで領収書登録">
      <extensionElements><bf:view medium="electronic" operation="submit"/></extensionElements>
    </userTask>
    <serviceTask id="Task_AutoCheck" name="規定・OCR自動チェック">
      <extensionElements><bf:view medium="electronic" operation="check"/></extensionElements>
    </serviceTask>
    <userTask id="Task_Approve" name="上長がオンライン承認">
      <extensionElements><bf:view medium="electronic" operation="approve"/></extensionElements>
    </userTask>
    <serviceTask id="Task_AutoSync" name="会計システム自動連携">
      <extensionElements><bf:view medium="electronic" operation="sync"/></extensionElements>
    </serviceTask>
    <endEvent id="End_1" name="精算完了"/>
    <sequenceFlow id="SF_1" sourceRef="Start_1" targetRef="Task_WebApply"/>
    <sequenceFlow id="SF_2" sourceRef="Task_WebApply" targetRef="Task_AutoCheck"/>
    <sequenceFlow id="SF_3" sourceRef="Task_AutoCheck" targetRef="Task_Approve"/>
    <sequenceFlow id="SF_4" sourceRef="Task_Approve" targetRef="Task_AutoSync"/>
    <sequenceFlow id="SF_5" sourceRef="Task_AutoSync" targetRef="End_1"/>
  </process>
</definitions>`;

function CompareApp() {
  const [asIsXml, setAsIsXml] = useState(SAMPLE_AS_IS);
  const [toBeXml, setToBeXml] = useState(SAMPLE_TO_BE);
  const [asIsName, setAsIsName] = useState('sample-expense-as-is.bpmn');
  const [toBeName, setToBeName] = useState('sample-expense-to-be.bpmn');
  const [error, setError] = useState('');

  const parsed = useMemo(() => {
    try {
      const asIs = bpmn.parse(asIsXml);
      const toBe = bpmn.parse(toBeXml);
      setError('');
      return { asIs, toBe };
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    }
  }, [asIsXml, toBeXml]);

  return <>
    <header class="topbar">
      <div class="brand">
        <span aria-hidden="true">⇄</span>
        BPMN Workbench — As-Is / To-Be Compare
      </div>
      <nav aria-label="Navigation">
        <a href="./"><button type="button">← Workbench</button></a>
        <a href="../"><button type="button">bpmn.mbt Home</button></a>
      </nav>
    </header>

    <main class="comparison">
      <section class="compare-files">
        <div class="panel compare-file">
          <label class="file-button primary">As-Is BPMN を選択
            <input type="file" accept=".bpmn,.xml" aria-label="Load As-Is BPMN file" onChange={async (event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!file) return;
              setAsIsXml(await file.text());
              setAsIsName(file.name);
            }} />
          </label>
          <span><strong>As-Is:</strong> {asIsName}</span>
        </div>

        <div class="panel compare-file">
          <label class="file-button primary">To-Be BPMN を選択
            <input type="file" accept=".bpmn,.xml" aria-label="Load To-Be BPMN file" onChange={async (event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!file) return;
              setToBeXml(await file.text());
              setToBeName(file.name);
            }} />
          </label>
          <span><strong>To-Be:</strong> {toBeName}</span>
          <button type="button" onClick={() => {
            setAsIsXml(SAMPLE_AS_IS);
            setToBeXml(SAMPLE_TO_BE);
            setAsIsName('sample-expense-as-is.bpmn');
            setToBeName('sample-expense-to-be.bpmn');
          }}>サンプルに戻す</button>
        </div>
      </section>

      {error && <p role="alert" class="notice error">{error}</p>}
      {parsed && <ProcessCompareView asIs={parsed.asIs} toBe={parsed.toBe} />}
    </main>
  </>;
}

const root = document.getElementById('app');
if (root) {
  render(<CompareApp />, root);
}
