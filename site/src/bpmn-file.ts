type BomEncoding = 'utf-8' | 'utf-16le' | 'utf-16be';

const declarationStart = /^<\?xml[ \t\r\n]/;
// XMLDecl requires version, then optional encoding and standalone, in that order.
const declaration = /^<\?xml[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(["'])1\.[0-9]+\1(?:[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(["'])([A-Za-z][A-Za-z0-9._-]*)\2)?(?:[ \t\r\n]+standalone[ \t\r\n]*=[ \t\r\n]*(["'])(?:yes|no)\4)?[ \t\r\n]*\?>/;

function bomEncoding(bytes: Uint8Array): BomEncoding | undefined {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
}

function decode(bytes: Uint8Array, encoding: BomEncoding | 'shift_jis') {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`Could not decode BPMN XML as ${encoding}.`);
  }
}

function declaredEncoding(source: string) {
  if (!declarationStart.test(source)) return undefined;
  const match = declaration.exec(source);
  if (!match) throw new Error('Invalid BPMN XML declaration.');
  return match[3];
}

function readAsciiDeclaration(bytes: Uint8Array) {
  if (!declarationStart.test(String.fromCharCode(...bytes.subarray(0, 6)))) return '';
  const end = bytes.indexOf(0x3e);
  if (end < 0) throw new Error('Invalid BPMN XML declaration.');
  return decode(bytes.subarray(0, end + 1), 'utf-8');
}

export async function readBpmnFile(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const bom = bomEncoding(bytes);
  const source = bom ? decode(bytes, bom) : undefined;
  // UTF-8 and Shift_JIS share the ASCII declaration syntax. Read only the
  // declaration before choosing a decoder for the rest of a BOM-less file.
  const label = declaredEncoding(source ?? readAsciiDeclaration(bytes));
  const encoding = label?.toLowerCase();

  switch (encoding) {
    case undefined:
    case 'utf-8':
    case 'shift_jis':
      break;
    case 'utf-16':
    case 'utf-16le':
    case 'utf-16be':
      if (!bom) throw new Error('UTF-16 BPMN XML requires a byte order mark (BOM).');
      break;
    default:
      throw new Error(`Unsupported BPMN XML encoding "${label}".`);
  }
  if (bom && encoding && encoding !== bom && !(encoding === 'utf-16' && bom !== 'utf-8')) {
    throw new Error(`BPMN XML encoding "${label}" conflicts with the ${bom} byte order mark (BOM).`);
  }

  const xml = source ?? decode(bytes, encoding === 'shift_jis' ? 'shift_jis' : 'utf-8');
  if (xml.includes('\0')) throw new Error('BPMN XML contains a NUL character. UTF-16 input requires a BOM.');
  return xml;
}
