import { readFileSync } from 'node:fs';
import { bpmn } from '../../dist/bindings/js.mjs';

const draft = readFileSync(new URL('./boundary-timer-draft.bpmn', import.meta.url), 'utf8');
const editor = bpmn.createEditor(bpmn.parse(draft));
try {
  const review = editor.drawDetailed().drawing.shapes.find(shape => shape.id === 'Review').bounds;
  editor.apply({
    type: 'create', id: 'BoundaryEvent_1', parent: 'BoundaryTimerProcess', elementType: 'BoundaryEvent',
    name: 'Boundary event', attachedTo: 'Review', x: review.x + review.width - 44, y: review.y + review.height - 18,
  });
  editor.apply({ type: 'connect', id: 'SequenceFlow_1', source: 'BoundaryEvent_1', target: 'Escalate', elementType: 'SequenceFlow' });
  const authored = editor.apply({ type: 'addBoundaryTimer', id: 'BoundaryEvent_1', minutes: '15' });
  if (process.argv[2] === '--updated') {
    const reopened = bpmn.createEditor(bpmn.parse(authored.xml));
    try {
      const updated = reopened.apply({ type: 'updateBoundaryTimer', id: 'BoundaryEvent_1', minutes: '30' });
      process.stdout.write(bpmn.stringifyInteroperable(updated));
    } finally {
      reopened.dispose();
    }
  } else {
    process.stdout.write(bpmn.stringifyInteroperable(authored));
  }
} finally {
  editor.dispose();
}
