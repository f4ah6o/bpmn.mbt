///|
fn showcase_process_bpmn() -> String {
  (
    #|<?xml version="1.0" encoding="UTF-8"?>
    #|<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
    #|  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
    #|  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    #|  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"
    #|  id="Defs_ProcessShowcase" targetNamespace="urn:bpmn-mbt:showcase:process-showcase">
    #|  <bpmn:collaboration id="Collab_Main">
    #|    <bpmn:participant id="Pool_Main" name="サンプル組織" processRef="Proc_Showcase"/>
    #|  </bpmn:collaboration>
    #|  <bpmn:process id="Proc_Showcase" name="汎用業務ワークフロー" isExecutable="true">
    #|    <bpmn:laneSet id="LS_Main">
    #|      <bpmn:lane id="Lane_Intake" name="受付部門">
    #|        <bpmn:flowNodeRef>Start_Request</bpmn:flowNodeRef>
    #|        <bpmn:flowNodeRef>Task_CreateSheet</bpmn:flowNodeRef>
    #|        <bpmn:flowNodeRef>Task_ReviewRequest</bpmn:flowNodeRef>
    #|      </bpmn:lane>
    #|      <bpmn:lane id="Lane_Approval" name="承認部門">
    #|        <bpmn:flowNodeRef>Task_Approval</bpmn:flowNodeRef>
    #|        <bpmn:flowNodeRef>Gw_Approval</bpmn:flowNodeRef>
    #|        <bpmn:flowNodeRef>Gw_ParallelSplit</bpmn:flowNodeRef>
    #|        <bpmn:flowNodeRef>Task_IssueId</bpmn:flowNodeRef>
    #|      </bpmn:lane>
    #|      <bpmn:lane id="Lane_Registry" name="登録部門">
    #|        <bpmn:flowNodeRef>Sub_DataReg</bpmn:flowNodeRef>
    #|        <bpmn:flowNodeRef>Bnd_RegDeadline</bpmn:flowNodeRef>
    #|      </bpmn:lane>
    #|      <bpmn:lane id="Lane_Execution" name="担当部門">
    #|        <bpmn:flowNodeRef>Task_AssignOwner</bpmn:flowNodeRef>
    #|        <bpmn:flowNodeRef>Gw_ParallelJoin</bpmn:flowNodeRef>
    #|        <bpmn:flowNodeRef>Task_Prepare</bpmn:flowNodeRef>
    #|        <bpmn:flowNodeRef>End_Complete</bpmn:flowNodeRef>
    #|        <bpmn:flowNodeRef>End_Escalation</bpmn:flowNodeRef>
    #|      </bpmn:lane>
    #|    </bpmn:laneSet>
    #|    <bpmn:startEvent id="Start_Request" name="申請受付">
    #|      <bpmn:documentation>依頼元から新規申請を受領し、社内処理ワークフローを開始する。</bpmn:documentation>
    #|      <bpmn:outgoing>Flow_01</bpmn:outgoing>
    #|    </bpmn:startEvent>
    #|    <bpmn:userTask id="Task_CreateSheet" name="申請書作成">
    #|      <bpmn:documentation>件名・期限・要件・詳細項目を申請データへ登録する。</bpmn:documentation>
    #|      <bpmn:incoming>Flow_01</bpmn:incoming>
    #|      <bpmn:incoming>Flow_Rework</bpmn:incoming>
    #|      <bpmn:outgoing>Flow_02</bpmn:outgoing>
    #|      <bpmn:dataOutputAssociation id="DOA_Sheet">
    #|        <bpmn:targetRef>Data_RequestSheet</bpmn:targetRef>
    #|      </bpmn:dataOutputAssociation>
    #|    </bpmn:userTask>
    #|    <bpmn:dataObjectReference id="Data_RequestSheet" name="申請データ"/>
    #|    <bpmn:userTask id="Task_ReviewRequest" name="内容確認">
    #|      <bpmn:documentation>受付責任者が記載内容・条件・スケジュールリスクを検証する。</bpmn:documentation>
    #|      <bpmn:incoming>Flow_02</bpmn:incoming>
    #|      <bpmn:outgoing>Flow_03</bpmn:outgoing>
    #|    </bpmn:userTask>
    #|    <bpmn:userTask id="Task_Approval" name="承認審査">
    #|      <bpmn:documentation>承認部門にて要件と審査結果を確認し、社内稟議承認を行う。</bpmn:documentation>
    #|      <bpmn:incoming>Flow_03</bpmn:incoming>
    #|      <bpmn:outgoing>Flow_04</bpmn:outgoing>
    #|    </bpmn:userTask>
    #|    <bpmn:exclusiveGateway id="Gw_Approval" name="承認判定" default="Flow_Approved">
    #|      <bpmn:incoming>Flow_04</bpmn:incoming>
    #|      <bpmn:outgoing>Flow_Approved</bpmn:outgoing>
    #|      <bpmn:outgoing>Flow_Rework</bpmn:outgoing>
    #|    </bpmn:exclusiveGateway>
    #|    <bpmn:parallelGateway id="Gw_ParallelSplit" name="並行手配">
    #|      <bpmn:incoming>Flow_Approved</bpmn:incoming>
    #|      <bpmn:outgoing>Flow_ToAssign</bpmn:outgoing>
    #|      <bpmn:outgoing>Flow_ToId</bpmn:outgoing>
    #|    </bpmn:parallelGateway>
    #|    <bpmn:userTask id="Task_AssignOwner" name="担当者割当">
    #|      <bpmn:documentation>部門責任者が実行担当者およびレビュアーをアサインする。</bpmn:documentation>
    #|      <bpmn:incoming>Flow_ToAssign</bpmn:incoming>
    #|      <bpmn:outgoing>Flow_AssignJoin</bpmn:outgoing>
    #|    </bpmn:userTask>
    #|    <bpmn:serviceTask id="Task_IssueId" name="案件ID発行">
    #|      <bpmn:documentation>基幹システムで案件IDを自動採番し、関係部門へ通知する。</bpmn:documentation>
    #|      <bpmn:incoming>Flow_ToId</bpmn:incoming>
    #|      <bpmn:outgoing>Flow_ToReg</bpmn:outgoing>
    #|    </bpmn:serviceTask>
    #|    <bpmn:subProcess id="Sub_DataReg" name="データ登録">
    #|      <bpmn:documentation>承認済み申請に基づきマスタ項目別の管理データを基幹システムへ登録する。</bpmn:documentation>
    #|      <bpmn:incoming>Flow_ToReg</bpmn:incoming>
    #|      <bpmn:outgoing>Flow_RegJoin</bpmn:outgoing>
    #|      <bpmn:startEvent id="Sub_R_Start" name="開始"><bpmn:outgoing>SF_R1</bpmn:outgoing></bpmn:startEvent>
    #|      <bpmn:userTask id="Sub_R_Input" name="基本情報入力"><bpmn:incoming>SF_R1</bpmn:incoming><bpmn:outgoing>SF_R2</bpmn:outgoing></bpmn:userTask>
    #|      <bpmn:subProcess id="Sub_R_Verify" name="整合性チェック">
    #|        <bpmn:incoming>SF_R2</bpmn:incoming>
    #|        <bpmn:outgoing>SF_R3</bpmn:outgoing>
    #|        <bpmn:startEvent id="Sub_V_Start" name="照合開始"><bpmn:outgoing>SF_V1</bpmn:outgoing></bpmn:startEvent>
    #|        <bpmn:serviceTask id="Sub_V_Check" name="自動検証"><bpmn:incoming>SF_V1</bpmn:incoming><bpmn:outgoing>SF_V2</bpmn:outgoing></bpmn:serviceTask>
    #|        <bpmn:endEvent id="Sub_V_End" name="照合完了"><bpmn:incoming>SF_V2</bpmn:incoming></bpmn:endEvent>
    #|        <bpmn:sequenceFlow id="SF_V1" sourceRef="Sub_V_Start" targetRef="Sub_V_Check"/>
    #|        <bpmn:sequenceFlow id="SF_V2" sourceRef="Sub_V_Check" targetRef="Sub_V_End"/>
    #|      </bpmn:subProcess>
    #|      <bpmn:endEvent id="Sub_R_End" name="登録完了"><bpmn:incoming>SF_R3</bpmn:incoming></bpmn:endEvent>
    #|      <bpmn:sequenceFlow id="SF_R1" sourceRef="Sub_R_Start" targetRef="Sub_R_Input"/>
    #|      <bpmn:sequenceFlow id="SF_R2" sourceRef="Sub_R_Input" targetRef="Sub_R_Verify"/>
    #|      <bpmn:sequenceFlow id="SF_R3" sourceRef="Sub_R_Verify" targetRef="Sub_R_End"/>
    #|    </bpmn:subProcess>
    #|    <bpmn:boundaryEvent id="Bnd_RegDeadline" name="登録期限超過" attachedToRef="Sub_DataReg">
    #|      <bpmn:outgoing>Flow_Escalate</bpmn:outgoing>
    #|      <bpmn:timerEventDefinition id="Timer_Reg"/>
    #|    </bpmn:boundaryEvent>
    #|    <bpmn:parallelGateway id="Gw_ParallelJoin" name="手配合流">
    #|      <bpmn:incoming>Flow_AssignJoin</bpmn:incoming>
    #|      <bpmn:incoming>Flow_RegJoin</bpmn:incoming>
    #|      <bpmn:outgoing>Flow_ToPrep</bpmn:outgoing>
    #|    </bpmn:parallelGateway>
    #|    <bpmn:userTask id="Task_Prepare" name="実行準備">
    #|      <bpmn:documentation>実行計画作成、関係者キックオフ、必要リソース手配を実施する。</bpmn:documentation>
    #|      <bpmn:incoming>Flow_ToPrep</bpmn:incoming>
    #|      <bpmn:outgoing>Flow_ToEnd</bpmn:outgoing>
    #|    </bpmn:userTask>
    #|    <bpmn:endEvent id="End_Complete" name="処理完了">
    #|      <bpmn:incoming>Flow_ToEnd</bpmn:incoming>
    #|    </bpmn:endEvent>
    #|    <bpmn:endEvent id="End_Escalation" name="遅延エスカレーション">
    #|      <bpmn:incoming>Flow_Escalate</bpmn:incoming>
    #|    </bpmn:endEvent>
    #|    <bpmn:sequenceFlow id="Flow_01" sourceRef="Start_Request" targetRef="Task_CreateSheet"/>
    #|    <bpmn:sequenceFlow id="Flow_02" sourceRef="Task_CreateSheet" targetRef="Task_ReviewRequest"/>
    #|    <bpmn:sequenceFlow id="Flow_03" sourceRef="Task_ReviewRequest" targetRef="Task_Approval"/>
    #|    <bpmn:sequenceFlow id="Flow_04" sourceRef="Task_Approval" targetRef="Gw_Approval"/>
    #|    <bpmn:sequenceFlow id="Flow_Approved" name="承認" sourceRef="Gw_Approval" targetRef="Gw_ParallelSplit"/>
    #|    <bpmn:sequenceFlow id="Flow_Rework" name="差戻し" sourceRef="Gw_Approval" targetRef="Task_CreateSheet">
    #|      <bpmn:conditionExpression>approved == false</bpmn:conditionExpression>
    #|    </bpmn:sequenceFlow>
    #|    <bpmn:sequenceFlow id="Flow_ToAssign" sourceRef="Gw_ParallelSplit" targetRef="Task_AssignOwner"/>
    #|    <bpmn:sequenceFlow id="Flow_ToId" sourceRef="Gw_ParallelSplit" targetRef="Task_IssueId"/>
    #|    <bpmn:sequenceFlow id="Flow_ToReg" sourceRef="Task_IssueId" targetRef="Sub_DataReg"/>
    #|    <bpmn:sequenceFlow id="Flow_AssignJoin" sourceRef="Task_AssignOwner" targetRef="Gw_ParallelJoin"/>
    #|    <bpmn:sequenceFlow id="Flow_RegJoin" sourceRef="Sub_DataReg" targetRef="Gw_ParallelJoin"/>
    #|    <bpmn:sequenceFlow id="Flow_ToPrep" sourceRef="Gw_ParallelJoin" targetRef="Task_Prepare"/>
    #|    <bpmn:sequenceFlow id="Flow_ToEnd" sourceRef="Task_Prepare" targetRef="End_Complete"/>
    #|    <bpmn:sequenceFlow id="Flow_Escalate" name="期限超過" sourceRef="Bnd_RegDeadline" targetRef="End_Escalation"/>
    #|  </bpmn:process>
    #|  <bpmndi:BPMNDiagram id="Diag_Main">
    #|    <bpmndi:BPMNPlane id="Plane_Main" bpmnElement="Collab_Main">
    #|      <bpmndi:BPMNShape id="Sh_Pool" bpmnElement="Pool_Main" isHorizontal="true"><dc:Bounds x="20" y="20" width="1220" height="680"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_LIntake" bpmnElement="Lane_Intake" isHorizontal="true"><dc:Bounds x="50" y="20" width="1190" height="145"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_LApproval" bpmnElement="Lane_Approval" isHorizontal="true"><dc:Bounds x="50" y="165" width="1190" height="145"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_LReg" bpmnElement="Lane_Registry" isHorizontal="true"><dc:Bounds x="50" y="310" width="1190" height="220"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_LExec" bpmnElement="Lane_Execution" isHorizontal="true"><dc:Bounds x="50" y="530" width="1190" height="170"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_Start" bpmnElement="Start_Request"><dc:Bounds x="100" y="74" width="36" height="36"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_Sheet" bpmnElement="Task_CreateSheet"><dc:Bounds x="180" y="52" width="140" height="80"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_Data" bpmnElement="Data_RequestSheet"><dc:Bounds x="232" y="142" width="36" height="44"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_Review" bpmnElement="Task_ReviewRequest"><dc:Bounds x="365" y="52" width="130" height="80"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_Approve" bpmnElement="Task_Approval"><dc:Bounds x="365" y="198" width="130" height="80"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_GwAp" bpmnElement="Gw_Approval"><dc:Bounds x="545" y="213" width="50" height="50"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_GwPS" bpmnElement="Gw_ParallelSplit"><dc:Bounds x="650" y="213" width="50" height="50"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_Id" bpmnElement="Task_IssueId"><dc:Bounds x="750" y="198" width="130" height="80"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_SubR" bpmnElement="Sub_DataReg" isExpanded="true"><dc:Bounds x="420" y="330" width="520" height="175"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_SRStart" bpmnElement="Sub_R_Start"><dc:Bounds x="440" y="402" width="32" height="32"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_SRIn" bpmnElement="Sub_R_Input"><dc:Bounds x="495" y="382" width="105" height="72"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_SubV" bpmnElement="Sub_R_Verify" isExpanded="true"><dc:Bounds x="625" y="355" width="230" height="125"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_SVStart" bpmnElement="Sub_V_Start"><dc:Bounds x="640" y="405" width="28" height="28"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_SVChk" bpmnElement="Sub_V_Check"><dc:Bounds x="688" y="388" width="95" height="62"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_SVEnd" bpmnElement="Sub_V_End"><dc:Bounds x="806" y="405" width="28" height="28"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_SREnd" bpmnElement="Sub_R_End"><dc:Bounds x="885" y="402" width="32" height="32"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_BndR" bpmnElement="Bnd_RegDeadline"><dc:Bounds x="560" y="487" width="36" height="36"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_Owner" bpmnElement="Task_AssignOwner"><dc:Bounds x="615" y="575" width="130" height="80"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_GwPJ" bpmnElement="Gw_ParallelJoin"><dc:Bounds x="890" y="590" width="50" height="50"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_Prep" bpmnElement="Task_Prepare"><dc:Bounds x="990" y="575" width="120" height="80"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_EndW" bpmnElement="End_Complete"><dc:Bounds x="1155" y="597" width="36" height="36"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_EndE" bpmnElement="End_Escalation"><dc:Bounds x="1155" y="487" width="36" height="36"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNEdge id="Ed_01" bpmnElement="Flow_01"><di:waypoint x="136" y="92"/><di:waypoint x="180" y="92"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_02" bpmnElement="Flow_02"><di:waypoint x="320" y="92"/><di:waypoint x="365" y="92"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_03" bpmnElement="Flow_03"><di:waypoint x="430" y="132"/><di:waypoint x="430" y="198"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_04" bpmnElement="Flow_04"><di:waypoint x="495" y="238"/><di:waypoint x="545" y="238"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_Ap" bpmnElement="Flow_Approved"><di:waypoint x="595" y="238"/><di:waypoint x="650" y="238"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_Rew" bpmnElement="Flow_Rework"><di:waypoint x="570" y="213"/><di:waypoint x="570" y="34"/><di:waypoint x="250" y="34"/><di:waypoint x="250" y="52"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_Assign" bpmnElement="Flow_ToAssign"><di:waypoint x="675" y="263"/><di:waypoint x="675" y="575"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_Id" bpmnElement="Flow_ToId"><di:waypoint x="700" y="238"/><di:waypoint x="750" y="238"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_Reg" bpmnElement="Flow_ToReg"><di:waypoint x="815" y="278"/><di:waypoint x="815" y="330"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_AJ" bpmnElement="Flow_AssignJoin"><di:waypoint x="745" y="615"/><di:waypoint x="890" y="615"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_RJ" bpmnElement="Flow_RegJoin"><di:waypoint x="915" y="505"/><di:waypoint x="915" y="590"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_Prep" bpmnElement="Flow_ToPrep"><di:waypoint x="940" y="615"/><di:waypoint x="990" y="615"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_End" bpmnElement="Flow_ToEnd"><di:waypoint x="1110" y="615"/><di:waypoint x="1155" y="615"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_Esc" bpmnElement="Flow_Escalate"><di:waypoint x="596" y="505"/><di:waypoint x="1155" y="505"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_SR1" bpmnElement="SF_R1"><di:waypoint x="472" y="418"/><di:waypoint x="495" y="418"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_SR2" bpmnElement="SF_R2"><di:waypoint x="600" y="418"/><di:waypoint x="625" y="418"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_SR3" bpmnElement="SF_R3"><di:waypoint x="855" y="418"/><di:waypoint x="885" y="418"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_SV1" bpmnElement="SF_V1"><di:waypoint x="668" y="419"/><di:waypoint x="688" y="419"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_SV2" bpmnElement="SF_V2"><di:waypoint x="783" y="419"/><di:waypoint x="806" y="419"/></bpmndi:BPMNEdge>
    #|    </bpmndi:BPMNPlane>
    #|  </bpmndi:BPMNDiagram>
    #|</bpmn:definitions>
  )
}

///|
fn showcase_process_config_json() -> String {
  (
    #|{
    #|  "mode": "interactive",
    #|  "semanticZoom": true,
    #|  "includeDocumentation": true,
    #|  "includeLinks": true,
    #|  "includePlayback": true,
    #|  "animation": { "kind": "guided-tour", "duration": 350, "repeat": true },
    #|  "scenario": { "name": "approval", "choices": { "Gw_Approval": "Flow_Approved" } },
    #|  "metadata": {
    #|    "elements": {
    #|      "Task_CreateSheet": {
    #|        "assignee": "受付担当",
    #|        "procedures": ["依頼内容と要件資料を突合する", "申請データへ期限・項目・特記事項を入力する", "上長へ確認依頼を送付する"],
    #|        "inputs": ["依頼通知", "要件メモ"],
    #|        "outputs": ["申請データ"],
    #|        "systems": ["業務管理アプリ"],
    #|        "forms": ["標準申請書（様式A-01）"],
    #|        "notes": ["長期案件はリスク評価シートを添付すること"],
    #|        "links": [
    #|          { "label": "業務管理アプリを開く", "href": "https://example.com/apps/request/" },
    #|          { "label": "申請書 記入マニュアル (PDF)", "href": "https://example.com/manuals/request.pdf" }
    #|        ]
    #|      },
    #|      "Task_Approval": {
    #|        "assignee": "承認責任者",
    #|        "procedures": ["審査要件を確認する", "コンプライアンス確認完了を確認する", "電子稟議を承認する"],
    #|        "systems": ["電子稟議システム"],
    #|        "links": [{ "label": "電子稟議システム", "href": "https://example.com/workflow/approval" }]
    #|      },
    #|      "Sub_DataReg": {
    #|        "assignee": "登録担当",
    #|        "procedures": ["案件IDを受領する", "基本情報を区分別に入力する", "自動検証を実行する"],
    #|        "systems": ["基幹システム"],
    #|        "links": [{ "label": "基幹システム 登録画面", "href": "https://example.com/erp/register" }]
    #|      },
    #|      "Task_Prepare": {
    #|        "assignee": "実行担当",
    #|        "procedures": ["実行計画書を作成する", "関係先へ着手連絡を行う", "キックオフ確認を実施する"],
    #|        "systems": ["タスク管理システム"],
    #|        "links": [{ "label": "実行計画テンプレート", "href": "https://example.com/docs/plan.pdf" }]
    #|      }
    #|    }
    #|  },
    #|  "tour": {
    #|    "steps": [
    #|      { "action": "fit", "duration": 600 },
    #|      { "action": "focus", "target": "Lane_Intake", "duration": 900 },
    #|      { "action": "expand", "target": "Sub_DataReg", "duration": 450 },
    #|      { "action": "show-documentation", "target": "Task_CreateSheet", "duration": 1800 },
    #|      { "action": "hide-documentation", "duration": 300 },
    #|      { "action": "unfocus", "duration": 400 },
    #|      { "action": "fit", "duration": 600 }
    #|    ]
    #|  }
    #|}
  )
}

///|
fn diff_before_bpmn() -> String {
  (
    #|<?xml version="1.0" encoding="UTF-8"?>
    #|<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
    #|  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
    #|  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    #|  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"
    #|  id="Defs_Before" targetNamespace="urn:bpmn-mbt:diff:before">
    #|  <bpmn:process id="Proc_Diff" isExecutable="true">
    #|    <bpmn:startEvent id="S1" name="申請受領"><bpmn:outgoing>F1</bpmn:outgoing></bpmn:startEvent>
    #|    <bpmn:userTask id="T_Paper" name="紙台帳へ転記"><bpmn:incoming>F1</bpmn:incoming><bpmn:outgoing>F2</bpmn:outgoing></bpmn:userTask>
    #|    <bpmn:userTask id="T_Review" name="目視確認"><bpmn:incoming>F2</bpmn:incoming><bpmn:outgoing>F3</bpmn:outgoing></bpmn:userTask>
    #|    <bpmn:endEvent id="E1" name="完了"><bpmn:incoming>F3</bpmn:incoming></bpmn:endEvent>
    #|    <bpmn:sequenceFlow id="F1" sourceRef="S1" targetRef="T_Paper"/>
    #|    <bpmn:sequenceFlow id="F2" sourceRef="T_Paper" targetRef="T_Review"/>
    #|    <bpmn:sequenceFlow id="F3" sourceRef="T_Review" targetRef="E1"/>
    #|  </bpmn:process>
    #|  <bpmndi:BPMNDiagram id="D1"><bpmndi:BPMNPlane id="P1" bpmnElement="Proc_Diff">
    #|    <bpmndi:BPMNShape id="Sh_S1" bpmnElement="S1"><dc:Bounds x="40" y="72" width="36" height="36"/></bpmndi:BPMNShape>
    #|    <bpmndi:BPMNShape id="Sh_TP" bpmnElement="T_Paper"><dc:Bounds x="120" y="50" width="120" height="80"/></bpmndi:BPMNShape>
    #|    <bpmndi:BPMNShape id="Sh_TR" bpmnElement="T_Review"><dc:Bounds x="290" y="50" width="120" height="80"/></bpmndi:BPMNShape>
    #|    <bpmndi:BPMNShape id="Sh_E1" bpmnElement="E1"><dc:Bounds x="460" y="72" width="36" height="36"/></bpmndi:BPMNShape>
    #|    <bpmndi:BPMNEdge id="Ed_F1" bpmnElement="F1"><di:waypoint x="76" y="90"/><di:waypoint x="120" y="90"/></bpmndi:BPMNEdge>
    #|    <bpmndi:BPMNEdge id="Ed_F2" bpmnElement="F2"><di:waypoint x="240" y="90"/><di:waypoint x="290" y="90"/></bpmndi:BPMNEdge>
    #|    <bpmndi:BPMNEdge id="Ed_F3" bpmnElement="F3"><di:waypoint x="410" y="90"/><di:waypoint x="460" y="90"/></bpmndi:BPMNEdge>
    #|  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
    #|</bpmn:definitions>
  )
}

///|
fn diff_after_bpmn() -> String {
  (
    #|<?xml version="1.0" encoding="UTF-8"?>
    #|<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
    #|  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
    #|  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    #|  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"
    #|  id="Defs_After" targetNamespace="urn:bpmn-mbt:diff:after">
    #|  <bpmn:process id="Proc_Diff" isExecutable="true">
    #|    <bpmn:startEvent id="S1" name="申請受領"><bpmn:outgoing>F1_New</bpmn:outgoing></bpmn:startEvent>
    #|    <bpmn:serviceTask id="T_AutoImport" name="電子フォーム自動連携"><bpmn:incoming>F1_New</bpmn:incoming><bpmn:outgoing>F2_New</bpmn:outgoing></bpmn:serviceTask>
    #|    <bpmn:userTask id="T_Review" name="オンライン承認"><bpmn:incoming>F2_New</bpmn:incoming><bpmn:outgoing>F3</bpmn:outgoing></bpmn:userTask>
    #|    <bpmn:endEvent id="E1" name="完了"><bpmn:incoming>F3</bpmn:incoming></bpmn:endEvent>
    #|    <bpmn:sequenceFlow id="F1_New" sourceRef="S1" targetRef="T_AutoImport"/>
    #|    <bpmn:sequenceFlow id="F2_New" sourceRef="T_AutoImport" targetRef="T_Review"/>
    #|    <bpmn:sequenceFlow id="F3" sourceRef="T_Review" targetRef="E1"/>
    #|  </bpmn:process>
    #|  <bpmndi:BPMNDiagram id="D1"><bpmndi:BPMNPlane id="P1" bpmnElement="Proc_Diff">
    #|    <bpmndi:BPMNShape id="Sh_S1" bpmnElement="S1"><dc:Bounds x="40" y="72" width="36" height="36"/></bpmndi:BPMNShape>
    #|    <bpmndi:BPMNShape id="Sh_TA" bpmnElement="T_AutoImport"><dc:Bounds x="120" y="50" width="140" height="80"/></bpmndi:BPMNShape>
    #|    <bpmndi:BPMNShape id="Sh_TR" bpmnElement="T_Review"><dc:Bounds x="310" y="50" width="120" height="80"/></bpmndi:BPMNShape>
    #|    <bpmndi:BPMNShape id="Sh_E1" bpmnElement="E1"><dc:Bounds x="480" y="72" width="36" height="36"/></bpmndi:BPMNShape>
    #|    <bpmndi:BPMNEdge id="Ed_F1N" bpmnElement="F1_New"><di:waypoint x="76" y="90"/><di:waypoint x="120" y="90"/></bpmndi:BPMNEdge>
    #|    <bpmndi:BPMNEdge id="Ed_F2N" bpmnElement="F2_New"><di:waypoint x="260" y="90"/><di:waypoint x="310" y="90"/></bpmndi:BPMNEdge>
    #|    <bpmndi:BPMNEdge id="Ed_F3" bpmnElement="F3"><di:waypoint x="430" y="90"/><di:waypoint x="480" y="90"/></bpmndi:BPMNEdge>
    #|  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
    #|</bpmn:definitions>
  )
}

///|
fn ensure_dir(path : String) -> Unit {
  if !@fs.path_exists(path) {
    @fs.create_dir(path) catch { _ => () }
  }
}

///|
fn write_or_verify(path : String, content : String, verify : Bool) -> Bool {
  if verify {
    if !@fs.path_exists(path) {
      println("MISSING: " + path)
      return false
    }
    let existing = @fs.read_file_to_string(path) catch { _ => "" }
    if existing != content {
      println("OUT OF SYNC: " + path)
      return false
    }
    true
  } else {
    @fs.write_string_to_file(path, content) catch {
      e => {
        println("ERROR writing " + path)
        return false
      }
    }
    true
  }
}

///|
fn main {
  let args = @sys.get_cli_args()
  let verify = args.contains("verify") || args.contains("--verify")
  let mut ok = true

  ensure_dir("examples")
  ensure_dir("examples/interactive-svg")
  ensure_dir("docs")
  ensure_dir("docs/assets")
  ensure_dir("pages")
  ensure_dir("pages/demos")

  let main_xml = showcase_process_bpmn()
  let main_cfg_str = showcase_process_config_json()
  let (main_doc, _) = @bpmn.parse(main_xml) catch { _ => return }
  let main_cfg_json = @json.parse(main_cfg_str) catch { _ => Json::null() }
  let main_opts = @bpmn.parse_svg_options_json(main_cfg_json)

  let demos : Array[(String, String, @bpmn.SvgOptions)] = [
    ("subprocess", "Expandable SubProcess", { ..main_opts, animation: { ..main_opts.animation, kind: ExpandCollapse }, instance_id: "demo-sub" }),
    ("nested-subprocess", "Nested SubProcess", { ..main_opts, expand_depth: Some(1), animation: { ..main_opts.animation, kind: ExpandCollapse }, instance_id: "demo-nested" }),
    ("collapsible-lanes", "Collapsible Pool / Lane", { ..main_opts, view_state: { ..@bpmn.SvgViewState::default(), collapsed_lanes: ["Lane_Registry"] }, instance_id: "demo-lanes" }),
    ("process-playback", "Process Playback & Token Animation", { ..main_opts, animation: { ..main_opts.animation, kind: ProcessPlayback }, instance_id: "demo-playback" }),
    ("conditional-path", "Conditional Path Highlighting", { ..main_opts, animation: { ..main_opts.animation, kind: PathHighlight }, view_state: { ..@bpmn.SvgViewState::default(), highlighted_paths: ["Flow_Approved"] }, instance_id: "demo-cond" }),
    ("parallel-gateway", "Parallel Gateway Synchronization", { ..main_opts, animation: { ..main_opts.animation, kind: ProcessPlayback }, instance_id: "demo-parallel" }),
    ("department-focus", "Role / Department Focus", { ..main_opts, dim_others: true, view_state: { ..@bpmn.SvgViewState::default(), focused_lanes: ["Lane_Intake"] }, instance_id: "demo-focus" }),
    ("business-manual", "Interactive Business Manual", { ..main_opts, include_documentation: true, include_links: true, instance_id: "demo-manual" }),
    ("semantic-zoom", "Semantic Zoom (L0-L4)", { ..main_opts, semantic_zoom: true, animation: { ..main_opts.animation, kind: SemanticZoom }, instance_id: "demo-zoom" }),
    ("guided-tour", "Guided Tour", { ..main_opts, animation: { ..main_opts.animation, kind: GuidedTour }, instance_id: "demo-tour" }),
    ("process-showcase", "Generic Process Showcase (汎用業務ワークフロー)", { ..main_opts, instance_id: "demo-showcase" }),
  ]

  for item in demos {
    let (slug, title, opts) = item
    let dir = "examples/interactive-svg/" + slug
    ensure_dir(dir)
    let static_svg = @bpmn.render_svg_with_options(main_doc, options={ ..opts, mode: Static }) catch { _ => "" }
    let autoplay_svg = @bpmn.render_animated_svg(main_doc, options=opts) catch { _ => "" }
    let interactive_svg = @bpmn.render_interactive_svg(main_doc, options=opts) catch { _ => "" }
    let readme = "# " + title + "\n\nGenerated deterministically from `process.bpmn` by `bpmn.mbt`.\n\n- `static.svg` — Static BPMN SVG\n- `autoplay.svg` — Zero-JS animated SVG\n- `interactive.svg` — Self-contained interactive SVG\n"
    ok = write_or_verify(dir + "/process.bpmn", main_xml, verify) && ok
    ok = write_or_verify(dir + "/config.json", main_cfg_str, verify) && ok
    ok = write_or_verify(dir + "/static.svg", static_svg, verify) && ok
    ok = write_or_verify(dir + "/autoplay.svg", autoplay_svg, verify) && ok
    ok = write_or_verify(dir + "/interactive.svg", interactive_svg, verify) && ok
    ok = write_or_verify(dir + "/README.md", readme, verify) && ok
  }

  // Animated Diff demo
  let diff_dir = "examples/interactive-svg/animated-diff"
  ensure_dir(diff_dir)
  let b_xml = diff_before_bpmn()
  let a_xml = diff_after_bpmn()
  let (b_doc, _) = @bpmn.parse(b_xml) catch { _ => return }
  let (a_doc, _) = @bpmn.parse(a_xml) catch { _ => return }
  let diff_opts : @bpmn.SvgOptions = { ..@bpmn.SvgOptions::default(), mode: Autoplay, instance_id: "demo-diff" }
  let diff_static = @bpmn.render_svg(a_doc) catch { _ => "" }
  let diff_auto = @bpmn.render_diff_svg(b_doc, a_doc, options=diff_opts) catch { _ => "" }
  let diff_inter = @bpmn.render_diff_svg(b_doc, a_doc, options={ ..diff_opts, mode: Interactive }) catch { _ => "" }
  ok = write_or_verify(diff_dir + "/before.bpmn", b_xml, verify) && ok
  ok = write_or_verify(diff_dir + "/after.bpmn", a_xml, verify) && ok
  ok = write_or_verify(diff_dir + "/static.svg", diff_static, verify) && ok
  ok = write_or_verify(diff_dir + "/autoplay.svg", diff_auto, verify) && ok
  ok = write_or_verify(diff_dir + "/interactive.svg", diff_inter, verify) && ok
  ok = write_or_verify(diff_dir + "/README.md", "# Animated BPMN Diff\n\nBefore -> After animated diff generated by `bpmn.mbt`.\n", verify) && ok

  // README Hero & Feature Gallery assets under docs/assets/
  let hero_svg = @bpmn.render_animated_svg(main_doc, options={
    ..main_opts,
    animation: { ..main_opts.animation, kind: GuidedTour, repeat: true, speed: 1.0 },
    instance_id: "readme-hero",
  }) catch { _ => "" }
  let sub_svg = @bpmn.render_animated_svg(main_doc, options={
    ..main_opts,
    animation: { ..main_opts.animation, kind: ExpandCollapse, repeat: true },
    instance_id: "readme-subprocess",
  }) catch { _ => "" }
  let play_svg = @bpmn.render_animated_svg(main_doc, options={
    ..main_opts,
    animation: { ..main_opts.animation, kind: ProcessPlayback, repeat: true }, instance_id: "readme-playback",
  }) catch { _ => "" }
  let lanes_svg = @bpmn.render_animated_svg(main_doc, options={
    ..main_opts,
    dim_others: true,
    view_state: { ..@bpmn.SvgViewState::default(), focused_lanes: ["Lane_Intake"], collapsed_lanes: ["Lane_Registry"] },
    instance_id: "readme-lanes",
  }) catch { _ => "" }

  ok = write_or_verify("docs/assets/bpmn-showcase.svg", hero_svg, verify) && ok
  ok = write_or_verify("docs/assets/subprocess.svg", sub_svg, verify) && ok
  ok = write_or_verify("docs/assets/playback.svg", play_svg, verify) && ok
  ok = write_or_verify("docs/assets/diff.svg", diff_auto, verify) && ok
  ok = write_or_verify("docs/assets/lanes.svg", lanes_svg, verify) && ok

  // GitHub Pages Gallery assets under pages/demos/
  let showcase_inter = @bpmn.render_interactive_svg(main_doc, options={ ..main_opts, instance_id: "pages-showcase" }) catch { _ => "" }
  let zoom_inter = @bpmn.render_interactive_svg(main_doc, options={ ..main_opts, semantic_zoom: true, instance_id: "pages-zoom" }) catch { _ => "" }
  ok = write_or_verify("pages/demos/process-showcase.interactive.svg", showcase_inter, verify) && ok
  ok = write_or_verify("pages/demos/process-showcase.autoplay.svg", hero_svg, verify) && ok
  ok = write_or_verify("pages/demos/process-showcase.bpmn", main_xml, verify) && ok
  ok = write_or_verify("pages/demos/diff.autoplay.svg", diff_auto, verify) && ok
  ok = write_or_verify("pages/demos/diff.interactive.svg", diff_inter, verify) && ok
  ok = write_or_verify("pages/demos/semantic-zoom.interactive.svg", zoom_inter, verify) && ok

  if !ok {
    @sys.exit(1)
  }
  if verify {
    println("All SVG demo assets and README SVGs are deterministic and in sync.")
  } else {
    println("Generated all 12 interactive SVG demos, README assets, and GitHub Pages gallery SVGs.")
  }
}
