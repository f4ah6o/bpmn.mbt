///|
test "boundary export changes only recognized authored values on a copy" {
  let xml =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:t="urn:target" targetNamespace="urn:target">
    #|  <process id="P" isExecutable=" 1 ">
    #|    <documentation><boundaryEvent cancelActivity=" 0 "/></documentation>
    #|    <task id="Host"/>
    #|    <boundaryEvent id="False" cancelActivity="&#9;0&#10;&#13; " attachedToRef=" t:Host "/>
    #|    <boundaryEvent id="True" cancelActivity="  true  " attachedToRef="Host"/>
    #|    <boundaryEvent id="Default" attachedToRef="Host"/>
    #|    <boundaryEvent id="Canonical" cancelActivity="false" attachedToRef="Host"/>
    #|    <boundaryEvent id="Uppercase" cancelActivity="False" attachedToRef="Host"/>
    #|    <boundaryEvent id="Unicode" cancelActivity="&#xA0;false&#x2003;" attachedToRef="Host"/>
    #|  </process>
    #|</definitions>
  let (doc, _) = parse(xml)
  let ordinary = stringify(doc)
  let references = ordinary.replace(
    old="attachedToRef=\" t:Host \"",
    new="attachedToRef=\"Host\"",
  )
  assert_eq(stringify_clipboard_references(doc), references)
  assert_eq(stringify_interoperable_preserving_documentation(doc), references)
  // Compare against an independently parsed expected document so the test does
  // not depend on which character-reference spelling the XML writer chooses.
  let (canonical, _) = parse(
    xml
    .replace(old="attachedToRef=\" t:Host \"", new="attachedToRef=\"Host\"")
    .replace(
      old="cancelActivity=\"&#9;0&#10;&#13; \"",
      new="cancelActivity=\"false\"",
    )
    .replace(old="cancelActivity=\"  true  \"", new="cancelActivity=\"true\""),
  )
  let exported = stringify_interoperable(doc)
  assert_eq(exported, stringify(canonical))
  assert_eq(stringify_interoperable(parse(exported).0), exported)
  assert_eq(stringify(doc), ordinary)
}

///|
test "boundary export requires a standard declaration and real flow scope" {
  let xml =
    #|<b:definitions xmlns:b="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:x="http://www.w3.org/2001/XMLSchema-instance" xmlns:f="urn:foreign" xmlns:t="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:target">
    #|  <b:process id="P">
    #|    <b:boundaryEvent id="House" x:type="b:tBoundaryEvent" cancelActivity="1" f:cancelActivity=" 0 "/>
    #|    <b:flowElement id="Head" x:type="b:tBoundaryEvent" cancelActivity="0"/>
    #|    <b:subProcess id="Nested"><b:flowElement id="NestedHead" x:type="b:tBoundaryEvent" cancelActivity="0"/></b:subProcess>
    #|    <b:subProcess id="Tx" x:type="t:tTransaction"><b:boundaryEvent id="TxBoundary" cancelActivity="0"/></b:subProcess>
    #|    <b:subProcess id="AdHoc" x:type="t:tAdHocSubProcess"><b:boundaryEvent id="AdHocBoundary" cancelActivity="0"/></b:subProcess>
    #|    <b:subProcess id="ForeignAdHoc" xmlns:t="urn:foreign" x:type="t:tAdHocSubProcess"><b:boundaryEvent id="ForeignAdHocBoundary" cancelActivity="0"/></b:subProcess>
    #|    <b:event id="EventHead" x:type="b:tBoundaryEvent" cancelActivity="0"/>
    #|    <b:subProcess id="ForeignTx" xmlns:t="urn:foreign" x:type="t:tTransaction"><b:boundaryEvent id="ForeignTxBoundary" cancelActivity="0"/></b:subProcess>
    #|    <b:catchEvent id="CatchHead" x:type="b:tBoundaryEvent" cancelActivity="0"/>
    #|    <b:flowElement xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" id="DefaultScope" x:type="tBoundaryEvent" cancelActivity="0"/>
    #|    <b:boundaryEvent id="BareType" x:type="tBoundaryEvent" cancelActivity="1"/>
    #|    <b:boundaryEvent id="MissingTypePrefix" x:type="missing:tBoundaryEvent" cancelActivity="1"/>
    #|    <b:boundaryEvent id="NoncanonicalType" x:type="b:BoundaryEvent" cancelActivity="1"/>
    #|    <b:boundaryEvent id="MalformedType" x:type=":tBoundaryEvent" cancelActivity="1"/>
    #|    <b:boundaryEvent id="Nil" x:nil="false" cancelActivity="1"/>
    #|    <b:boundaryEvent id="ForeignAttribute" b:cancelActivity="0"/>
    #|    <b:flowElement id="Untyped" cancelActivity="0"/>
    #|    <b:flowElement id="Shadowed" xmlns:t="urn:foreign" x:type="t:tBoundaryEvent" cancelActivity="0"/>
    #|    <f:boundaryEvent id="ForeignTag" x:type="b:tBoundaryEvent" cancelActivity="0"/>
    #|    <b:task id="T" x:type="b:tBoundaryEvent" cancelActivity="0"/>
    #|    <b:task id="Opaque"><b:flowElement x:type="b:tBoundaryEvent" cancelActivity="0"/></b:task>
    #|    <b:extensionElements><b:subProcess><b:boundaryEvent cancelActivity="0"/></b:subProcess></b:extensionElements>
    #|  </b:process>
    #|  <b:documentation><b:process><b:flowElement x:type="b:tBoundaryEvent" cancelActivity="0"/></b:process></b:documentation>
    #|</b:definitions>
  let (doc, _) = parse(xml)
  let ordinary = stringify(doc)
  let expected = ordinary
    .replace(
      old="x:type=\"b:tBoundaryEvent\" cancelActivity=\"1\" f:cancelActivity=",
      new="x:type=\"b:tBoundaryEvent\" cancelActivity=\"true\" f:cancelActivity=",
    )
    .replace(
      old="id=\"Head\" x:type=\"b:tBoundaryEvent\" cancelActivity=\"0\"",
      new="id=\"Head\" x:type=\"b:tBoundaryEvent\" cancelActivity=\"false\"",
    )
    .replace(
      old="id=\"NestedHead\" x:type=\"b:tBoundaryEvent\" cancelActivity=\"0\"",
      new="id=\"NestedHead\" x:type=\"b:tBoundaryEvent\" cancelActivity=\"false\"",
    )
    .replace(
      old="id=\"TxBoundary\" cancelActivity=\"0\"",
      new="id=\"TxBoundary\" cancelActivity=\"false\"",
    )
    .replace(
      old="id=\"AdHocBoundary\" cancelActivity=\"0\"",
      new="id=\"AdHocBoundary\" cancelActivity=\"false\"",
    )
    .replace(
      old="id=\"EventHead\" x:type=\"b:tBoundaryEvent\" cancelActivity=\"0\"",
      new="id=\"EventHead\" x:type=\"b:tBoundaryEvent\" cancelActivity=\"false\"",
    )
    .replace(
      old="id=\"DefaultScope\" x:type=\"tBoundaryEvent\" cancelActivity=\"0\"",
      new="id=\"DefaultScope\" x:type=\"tBoundaryEvent\" cancelActivity=\"false\"",
    )
  assert_eq(stringify_interoperable(doc), expected)
  assert_eq(stringify_interoperable_preserving_documentation(doc), ordinary)
  assert_eq(stringify_clipboard_references(doc), ordinary)
  assert_eq(stringify(doc), ordinary)
}
