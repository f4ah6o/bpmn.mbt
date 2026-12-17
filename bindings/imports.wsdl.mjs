// Offline checks of the WSDL 1.1 Note §§2–5 and WSDL 2.0 Adjuncts §§2, 5–6.
// Check protocol declarations only; never contact the endpoint.
const XSD = 'http://www.w3.org/2001/XMLSchema';
const W11 = 'http://schemas.xmlsoap.org/wsdl/';
const SOAP11 = W11 + 'soap/', SOAP12 = W11 + 'soap12/', HTTP11 = W11 + 'http/';
const MIME = W11 + 'mime/';
const wcfTransports = new Map([
  ['http://schemas.microsoft.com/soap/tcp', ['net.tcp:']],
  ['http://schemas.microsoft.com/soap/named-pipe', ['net.pipe:']],
  ['http://schemas.microsoft.com/soap/msmq', ['net.msmq:', 'msmq.formatname:']],
]);
const soapTransports = new Set(['http://schemas.xmlsoap.org/soap/http',
  'http://www.w3.org/2003/05/soap/bindings/HTTP/', ...wcfTransports.keys()]);
const W20 = 'http://www.w3.org/ns/wsdl/';
const SOAP = W20 + 'soap', HTTP = W20 + 'http';
const token = /^[!#$%&'*+.^_|~A-Za-z0-9`-]+$/;
const absolute = value => /^[a-z][a-z\d+.\-]*:[^\s]+$/i.test(value ?? '');
const words = value => value?.trim().split(/\s+/).filter(Boolean) ?? [];
const children = (node, tag, uri = node.uri) =>
  node.children.filter(n => n.uri === uri && (!tag || n.tag === tag));
const attr = (node, uri, name) =>
  node.namespaced.find(([ns, key]) => ns === uri && key === name)?.[2];
const io = op => children(op).filter(n => n.tag === 'input' || n.tag === 'output');
const parts = msg => new Set(msg ? children(msg, 'part').map(p => p.attrs.name) : []);
const report = (doc, issue) => (code, node, message, severity = 'error') =>
  issue(code, message, doc.location, doc.namespace, node.attrs.name ?? node.attrs.ref ?? '', severity);

function unique(nodes, fail) {
  const seen = new Set();
  for (const item of nodes) {
    if (!item.attrs.name || seen.has(item.attrs.name)) fail('wsdl-duplicate', item, 'Missing or repeated ' + item.tag + ' name');
    seen.add(item.attrs.name);
  }
}

// Resolve abstract contracts for every document before concrete bindings.
// A binding can refer to a portType defined in an imported WSDL.
export function prepareWsdl11(doc, resolve, issue) {
  const fail = report(doc, issue);
  const lookup = (node, value, kind, type = W11) => resolve(doc, node, value ?? '', type, kind, 'wsdl');
  for (const message of children(doc.tree, 'message')) {
    const entries = children(message, 'part');
    unique(entries, fail);
    for (const part of entries) {
      const { type, element } = part.attrs;
      if (!!type === !!element) fail('wsdl-message', part, 'A message part must identify one element or type');
      else lookup(part, type || element, type ? 'type' : 'element', XSD);
    }
  }
  for (const port of children(doc.tree, 'portType')) {
    const signatures = new Set();
    for (const op of children(port, 'operation')) {
      const messages = io(op), faults = children(op, 'fault');
      const pattern = messages.map(n => n.tag).join('-');
      if (!['input', 'output', 'input-output', 'output-input'].includes(pattern) ||
          (messages.length === 1 && faults.length)) {
        fail('wsdl-mep', op, 'Invalid WSDL 1.1 operation message sequence');
      }
      unique(faults, fail);
      for (const n of [...messages, ...faults]) {
        n.message = lookup(n, n.attrs.message, 'message');
        const suffix = pattern === 'input-output' ? (n.tag === 'input' ? 'Request' : 'Response')
          : pattern === 'output-input' ? (n.tag === 'output' ? 'Solicit' : 'Response') : '';
        n.label = n.attrs.name ?? op.attrs.name + suffix;
      }
      const signature = JSON.stringify([op.attrs.name, ...messages.map(n => [n.tag, n.label])]);
      if (!op.attrs.name || signatures.has(signature)) fail('wsdl-duplicate', op, 'Indistinguishable operation signature');
      signatures.add(signature);
      if (op.attrs.parameterOrder !== undefined) {
        const order = words(op.attrs.parameterOrder);
        const input = parts(messages.find(n => n.tag === 'input')?.message);
        const output = parts(messages.find(n => n.tag === 'output')?.message);
        if (new Set(order).size !== order.length || order.some(k => !input.has(k) && !output.has(k)) ||
            [...input].some(k => !order.includes(k)) || [...output].filter(k => !order.includes(k)).length > 1) {
          fail('wsdl-message', op, 'parameterOrder must cover all parameters except an optional return part');
        }
      }
    }
  }
  for (const binding of children(doc.tree, 'binding')) {
    binding.port = lookup(binding, binding.attrs.type, 'portType');
    const protocols = binding.children.filter(n => n.tag === 'binding' && [SOAP11, SOAP12, HTTP11].includes(n.uri));
    if (!protocols.length && children(binding, 'operation').some(op =>
        op.children.some(child => [SOAP11, SOAP12, HTTP11].includes(child.uri)))) {
      fail('wsdl-binding', binding, 'A protocol operation needs a matching binding declaration');
    }
    if (protocols.length > 1) fail('wsdl-binding', binding, 'Conflicting protocol declarations');
    binding.protocol = protocols[0];
  }
}

function checkParts(node, message, protocol, lookup, fail) {
  const names = parts(message);
  const selectors = new Set();
  function visit(item) {
    const { tag, uri, attrs } = item;
    if (uri === MIME && ['content', 'mimeXml'].includes(tag)) {
      if (attrs.part ? !names.has(attrs.part) : names.size !== 1) {
        fail('wsdl-message', item, 'MIME content must select a message part');
      }
    }
    if (uri === HTTP11 && ['urlEncoded', 'urlReplacement'].includes(tag)) {
      if (selectors.size || node.tag !== 'input' || protocol?.uri !== HTTP11) {
        fail('wsdl-http', item, 'An HTTP input can select one URL encoding');
      }
      selectors.add(tag);
    }
    if ([SOAP11, SOAP12].includes(uri) && ['body', 'header', 'headerfault', 'fault'].includes(tag)) {
      if (uri !== protocol?.uri || !['literal', 'encoded'].includes(attrs.use)) {
        fail('wsdl-soap', item, 'SOAP namespace and message use must match the binding');
      }
      if (tag === 'body' && attrs.parts !== undefined) {
        const selected = words(attrs.parts);
        if (selected.some(k => !names.has(k)) || new Set(selected).size !== selected.length) {
          fail('wsdl-message', item, 'SOAP body refers to an unknown or repeated message part');
        }
      }
      if (tag === 'header' || tag === 'headerfault') {
        const header = lookup(item, attrs.message, 'message');
        if (!parts(header).has(attrs.part)) fail('wsdl-message', item, 'Unknown SOAP header part');
      }
      if (tag === 'fault' && (names.size !== 1 || attrs.name !== node.attrs.name || node.tag !== 'fault')) {
        fail('wsdl-soap', item, 'SOAP fault must match one declared fault with a single part');
      }
    }
    if (uri === MIME || uri === SOAP11 || uri === SOAP12) for (const child of item.children) visit(child);
  }
  for (const child of node.children) visit(child);
  return selectors;
}

function checkWsdl11(doc, resolve, fail) {
  const lookup = (node, value, kind) => resolve(doc, node, value ?? '', W11, kind, 'wsdl');
  for (const binding of children(doc.tree, 'binding')) {
    const { protocol, port } = binding;
    const http = protocol?.uri === HTTP11;
    if (http && !token.test(protocol.attrs.verb ?? '')) fail('wsdl-http', binding, 'HTTP binding requires a verb');
    if (protocol && !http && (!absolute(protocol.attrs.transport) ||
        !['rpc', 'document'].includes(protocol.attrs.style ?? 'document'))) {
      fail('wsdl-soap', binding, 'SOAP binding requires a transport URI and document or rpc style');
    }
    if (protocol && !http && absolute(protocol.attrs.transport) && !soapTransports.has(protocol.attrs.transport)) {
      fail('wsdl-transport-uninterpreted', binding, 'SOAP transport semantics are not evaluated', 'warning');
    }
    if (!port) continue;
    const bound = new Set();
    for (const op of children(binding, 'operation')) {
      const matches = children(port, 'operation').filter(candidate =>
        candidate.attrs.name === op.attrs.name && io(op).every(n =>
          io(candidate).some(c => c.tag === n.tag && (!n.attrs.name || c.label === n.attrs.name))));
      if (matches.length !== 1) {
        fail('wsdl-reference', op, 'Expected one corresponding portType operation');
        continue;
      }
      const [abstract] = matches;
      if (bound.has(abstract)) fail('wsdl-duplicate', op, 'Repeated operation binding');
      bound.add(abstract);
      if (io(op).map(n => n.tag).join() !== io(abstract).map(n => n.tag).join()) {
        fail('wsdl-mep', op, 'Binding direction must match the portType operation');
      }
      const transport = protocol && children(op, 'operation', protocol.uri)[0];
      if (http && !transport?.attrs.location) fail('wsdl-http', op, 'Missing HTTP operation location');
      if (protocol?.uri === SOAP11 && protocol.attrs.transport === 'http://schemas.xmlsoap.org/soap/http' &&
          transport?.attrs.soapAction === undefined) fail('wsdl-soap', op, 'HTTP SOAP 1.1 requires a SOAP action');
      if (protocol?.uri === SOAP12 && ['true', '1'].includes(transport?.attrs.soapActionRequired) &&
          !absolute(transport.attrs.soapAction)) fail('wsdl-soap', op, 'Missing required SOAP 1.2 action');
      if (transport && !http && !['rpc', 'document'].includes(transport.attrs.style ?? 'document')) {
        fail('wsdl-soap', op, 'Invalid SOAP operation style');
      }
      for (const n of [...io(op), ...children(op, 'fault')]) {
        const decl = children(abstract, n.tag).find(c => n.tag !== 'fault' || c.attrs.name === n.attrs.name);
        if (!decl) fail('wsdl-reference', n, 'Undeclared message or fault');
        const selectors = checkParts(n, decl?.message, protocol, lookup, fail);
        if (selectors.has('urlReplacement') && transport?.attrs.location) {
          const names = parts(decl?.message);
          for (const [, part] of transport.attrs.location.matchAll(/\(([^()]*)\)/g)) {
            if (!names.has(part)) fail('wsdl-http', op, 'Unknown URL replacement part');
          }
        }
      }
    }
  }
  for (const service of children(doc.tree, 'service')) {
    const ports = children(service, 'port');
    unique(ports, fail);
    for (const port of ports) {
      const binding = lookup(port, port.attrs.binding, 'binding');
      if (!binding?.protocol) continue;
      const addresses = children(port, 'address', binding.protocol.uri);
      if (addresses.length !== 1 || !absolute(addresses[0].attrs.location)) {
        fail('wsdl-address', port, 'Expected one matching absolute service address');
      } else {
        const allowed = wcfTransports.get(binding.protocol.attrs.transport);
        if (allowed && !allowed.some(scheme => addresses[0].attrs.location.toLowerCase().startsWith(scheme))) {
          fail('wsdl-wcf-address', port, 'The service address scheme does not match the WCF transport');
        }
      }
    }
  }
}

// WSDL 2.0 Adjuncts and the additional W3C message exchange patterns.
// The optional return still has an abstract placeholder in the interface.
const patterns = new Map([
  ['in-only', ['input', '']], ['robust-in-only', ['input', 'outfault']],
  ['in-out', ['input output', 'outfault']], ['in-opt-out', ['input output', 'outfault infault']],
  ['out-only', ['output', '']], ['robust-out-only', ['output', 'infault']],
  ['out-in', ['output input', 'infault']], ['out-opt-in', ['output input', 'infault outfault']],
]);

function checkPattern(op, fail) {
  const { pattern } = op.attrs;
  if (!absolute(pattern)) return fail('wsdl-mep', op, 'Expected an absolute message exchange pattern IRI');
  const rule = pattern.startsWith(W20) && patterns.get(pattern.slice(W20.length));
  if (words(op.attrs.style).includes(W20 + 'style/rpc') &&
      ![W20 + 'in-only', W20 + 'in-out'].includes(pattern)) fail('wsdl-mep', op, 'Unsupported RPC message pattern');
  const labels = new Set();
  for (const message of io(op)) {
    const defaultLabel = message.tag === 'input' ? 'In' : 'Out';
    const label = message.attrs.messageLabel ?? defaultLabel;
    if (labels.has(label) || (rule && label !== defaultLabel)) fail('wsdl-mep', op, 'Invalid or repeated message label');
    labels.add(label);
  }
  if (!rule) return fail('wsdl-pattern-uninterpreted', op,
    'Custom message exchange pattern semantics are not evaluated', 'warning');
  const [directions, faults] = rule;
  const wrongFault = children(op).some(n =>
    ['infault', 'outfault'].includes(n.tag) && !words(faults).includes(n.tag));
  if (io(op).map(n => n.tag).join(' ') !== directions || wrongFault) {
    fail('wsdl-mep', op, 'Interface messages or fault directions contradict the message exchange pattern');
  }
}

function checkHttp(doc, node, resolve, fail) {
  for (const key of ['method', 'methodDefault']) {
    const value = attr(node, HTTP, key);
    if (value !== undefined && !token.test(value)) fail('wsdl-http', node, 'Invalid HTTP method token');
  }
  const location = attr(node, HTTP, 'location');
  if (location && /[{}]/.test(location.replace(/\{[^{}\s]+\}/g, ''))) {
    fail('wsdl-http', node, 'Invalid HTTP location template');
  }
  for (const key of ['outputSerialization', 'faultSerialization']) {
    if (words(attr(node, HTTP, key)).includes('application/x-www-form-urlencoded')) {
      fail('wsdl-http', node, 'URL-encoded forms can only serialize an HTTP request');
    }
  }
  const headers = new Set();
  for (const header of children(node, 'header', HTTP)) {
    const name = (header.attrs.name ?? '').toLowerCase();
    if (!token.test(name) || headers.has(name) || !header.attrs.type) fail('wsdl-http', node, 'Invalid HTTP header declaration');
    if (header.attrs.type) {
      const type = resolve(doc, header, header.attrs.type, XSD, 'type', 'wsdl');
      if (type && type.tag !== 'simpleType') fail('wsdl-http', header, 'HTTP header types must be simple');
    }
    headers.add(name);
  }
}

function checkWsdl20(doc, resolve, fail) {
  for (const iface of children(doc.tree, 'interface')) {
    for (const op of children(iface, 'operation')) checkPattern(op, fail);
  }
  for (const binding of children(doc.tree, 'binding')) {
    const { type } = binding.attrs;
    if (!absolute(type)) fail('wsdl-binding', binding, 'Expected a binding protocol IRI');
    else if (![SOAP, HTTP].includes(type)) {
      fail('wsdl-binding-uninterpreted', binding, 'Custom binding protocol semantics are not evaluated', 'warning');
    }
    if (type === SOAP) {
      const protocol = attr(binding, SOAP, 'protocol');
      if (!absolute(protocol)) fail('wsdl-soap', binding, 'The SOAP binding needs a protocol IRI');
      else if (!soapTransports.has(protocol)) {
        fail('wsdl-transport-uninterpreted', binding, 'SOAP protocol semantics are not evaluated', 'warning');
      }
      const version = attr(binding, SOAP, 'version') ?? '1.2';
      if (!['1.1', '1.2'].includes(version)) fail('wsdl-soap', binding, 'Unsupported SOAP version');
    }
    const nodes = [binding];
    for (const node of nodes) {
      nodes.push(...children(node));
      if (type === HTTP || type === SOAP) checkHttp(doc, node, resolve, fail);
      if (type === SOAP) {
        if (node.tag === 'operation' && node.declaration &&
            (attr(binding, SOAP, 'version') ?? '1.2') === '1.2' &&
            !attr(node, SOAP, 'mep') && !attr(binding, SOAP, 'mepDefault') &&
            node.declaration.attrs.pattern !== W20 + 'in-out') {
          fail('wsdl-mep', node, 'The SOAP 1.2 default request-response mapping requires in-out');
        }
        for (const key of ['action', 'mep', 'mepDefault']) {
          const value = attr(node, SOAP, key);
          if (value !== undefined && !absolute(value)) fail('wsdl-soap', node, 'Invalid SOAP ' + key + ' IRI');
        }
        for (const header of children(node, 'header', SOAP)) {
          resolve(doc, header, header.attrs.element ?? '', XSD, 'element', 'wsdl');
        }
      }
    }
  }
  for (const service of children(doc.tree, 'service')) {
    unique(children(service, 'endpoint'), fail);
  }
}

export function checkWsdlProtocol(doc, resolve, issue) {
  const fail = report(doc, issue);
  if (doc.type === W11) checkWsdl11(doc, resolve, fail);
  else checkWsdl20(doc, resolve, fail);
}
