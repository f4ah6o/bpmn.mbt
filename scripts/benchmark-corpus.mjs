export function corpus(count) {
  const nodes = [];
  for (let i = 0; i < count; i++) {
    const position = i % 10;
    const kind = position === 0 ? 'startEvent' : position === 9 ? 'endEvent' : 'task';
    nodes.push('<' + kind + ' id="N' + i + '" name="Node ' + i + '">');
    if (position) nodes.push('<incoming>F' + i + '</incoming>');
    if (position < 9) nodes.push('<outgoing>F' + (i + 1) + '</outgoing>');
    nodes.push('</' + kind + '>');
    if (position)
      nodes.push('<sequenceFlow id="F' + i + '" sourceRef="N' + (i - 1) + '" targetRef="N' + i + '"/>');
  }
  return (
    '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:scale"><process id="P">' +
    nodes.join('') +
    '</process></definitions>'
  );
}
