type BomEncoding = 'utf-8' | 'utf-16le' | 'utf-16be';
type FileEncoding = BomEncoding | 'us-ascii' | 'shift_jis';

// These JIS pairs have Windows-compatible mappings in browser TextDecoder.
// Match bytes at character boundaries so XML character references stay intact.
const jisOverrides = new Map([
  [0x8160, '\u301c'],
  [0x8161, '\u2016'],
  [0x817c, '\u2212'],
  [0x8191, '\u00a2'],
  [0x8192, '\u00a3'],
  [0x81ca, '\u00ac'],
]);

const declarationStart = /^<\?xml[ \t\r\n]/;
// XMLDecl requires version, then optional encoding and standalone, in that order.
const declaration = /^<\?xml[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(["'])1\.[0-9]+\1(?:[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(["'])([A-Za-z][A-Za-z0-9._-]*)\2)?(?:[ \t\r\n]+standalone[ \t\r\n]*=[ \t\r\n]*(["'])(?:yes|no)\4)?[ \t\r\n]*\?>/;

function bomEncoding(bytes: Uint8Array): BomEncoding | undefined {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
}

function decodeShiftJis(bytes: Uint8Array, decoder: TextDecoder) {
  const chunks: string[] = [];
  let start = 0;
  for (let i = 0; i < bytes.length;) {
    const lead = bytes[i];
    if (lead <= 0x7f || (lead >= 0xa1 && lead <= 0xdf)) {
      i++;
      continue;
    }
    // Exclude Windows extension leads before giving the ordinary pairs to TextDecoder.
    const validLead = (lead >= 0x81 && lead <= 0x9f && lead !== 0x87) ||
      (lead >= 0xe0 && lead <= 0xea);
    const trail = bytes[i + 1];
    const validTrail = (trail >= 0x40 && trail <= 0x7e) || (trail >= 0x80 && trail <= 0xfc);
    if (!validLead || !validTrail) throw new Error('Invalid Shift_JIS byte sequence.');

    const override = jisOverrides.get((lead << 8) | trail);
    if (override !== undefined) {
      chunks.push(decoder.decode(bytes.subarray(start, i)), override);
      start = i + 2;
    }
    i += 2;
  }
  chunks.push(decoder.decode(bytes.subarray(start)));
  return chunks.join('');
}

function decode(bytes: Uint8Array, encoding: FileEncoding) {
  try {
    // Browsers resolve the us-ascii label to Windows-1252. ASCII bytes are valid UTF-8.
    if (encoding === 'us-ascii' && bytes.some(byte => byte > 0x7f)) {
      throw new Error('Invalid US-ASCII byte.');
    }
    const decoder = new TextDecoder(encoding === 'us-ascii' ? 'utf-8' : encoding, { fatal: true });
    return encoding === 'shift_jis' ? decodeShiftJis(bytes, decoder) : decoder.decode(bytes);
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
  // The supported BOM-less encodings share ASCII declaration syntax. Read only
  // the declaration before choosing a decoder for the rest of the file.
  const label = declaredEncoding(source ?? readAsciiDeclaration(bytes));
  const encoding = label?.toLowerCase();

  switch (encoding) {
    case undefined:
    case 'utf-8':
    case 'us-ascii':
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

  const xml = source ?? decode(bytes, encoding === 'shift_jis' || encoding === 'us-ascii' ? encoding : 'utf-8');
  if (xml.includes('\0')) throw new Error('BPMN XML contains a NUL character. UTF-16 input requires a BOM.');
  return xml;
}
