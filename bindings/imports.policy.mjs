// WS-Policy 1.5 and the 2004/09 submission. Check the expression graph without
// expanding alternatives (which can be exponential) or invoking any transport.
const W11 = 'http://schemas.xmlsoap.org/wsdl/';
const W20 = 'http://www.w3.org/ns/wsdl';
const XML = 'http://www.w3.org/XML/1998/namespace';
const WSU = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd';
const WSP = 'http://www.w3.org/ns/ws-policy';
const oldPolicy = 'http://schemas.xmlsoap.org/ws/2004/09/policy';
const MSC = 'http://schemas.microsoft.com/ws/2005/12/wsdl/contract';
const WSAM = 'http://www.w3.org/2007/05/addressing/metadata';
const WSAW = 'http://www.w3.org/2006/05/addressing/wsdl';
const WSA = 'http://www.w3.org/2005/08/addressing';
const identity = 'http://schemas.xmlsoap.org/ws/2006/02/addressingidentity';
const reliable = 'http://docs.oasis-open.org/ws-rx/wsrmp/200702';
const reliableMs = 'http://schemas.microsoft.com/ws-rx/wsrmp/200702';
const reliableLegacy = 'http://schemas.xmlsoap.org/ws/2005/02/rm';
const oldAddress = 'http://schemas.xmlsoap.org/ws/2004/08/addressing';
const isAddress = uri => [WSA, oldAddress].includes(uri);
const isPolicy = uri => uri === WSP || uri === oldPolicy;
const isWsdl = uri => uri === W11 || uri === W20;
const truth = text => text === '1' || text === 'true';
const boolean = text => truth(text) || text === 'false' || text === '0';
const absolute = value => /^[a-z][a-z\d+.-]*:[^\s]+$/i.test(value);
const attribute = (node, ns, key) => node.namespaced.find(([uri, name]) => ns === uri && key === name)?.[2];
const ncName = /^[\p{L}_][\p{L}\p{M}\p{N}_.\u00b7-]*$/u;
const asUri = (text, base) => {
  try { return new URL(text, base).href; } catch { return undefined; }
};
const qname = (uri, name) => '{' + uri + '}' + name;

// Capability assertions exported by Microsoft WCF. These are declarations,
// not evidence that an actual endpoint enforces a security policy.
const assertions = new Map([
  ['http://schemas.microsoft.com/ws/06/2004/policy/http',
    ['HttpBasicAuthentication', 'HttpDigestAuthentication', 'HttpNegotiateAuthentication', 'HttpNtlmAuthentication']],
  ['http://schemas.microsoft.com/ws/06/2004/mspolicy/msmq',
    ['MsmqBestEffort', 'MsmqSession', 'MsmqVolatile', 'Authenticated', 'WindowsDomain']],
  ['http://schemas.microsoft.com/ws/2006/05/framing/policy',
    ['Streamed', 'SslTransportSecurity', 'WindowsTransportSecurity']],
  ['http://schemas.microsoft.com/ws/2005/07/securitypolicy',
    ['RsaToken', 'SslContextToken', 'MustNotSendCancel', 'RequireClientCertificate']],
  ['http://schemas.microsoft.com/ws/06/2004/mspolicy/netbinary1', ['BinaryEncoding']],
  ['http://schemas.microsoft.com/net/2006/06/duplex', ['CompositeDuplex']],
  ['http://schemas.xmlsoap.org/ws/2004/09/policy/optimizedmimeserialization', ['OptimizedMimeSerialization']],
  ['http://www.w3.org/2007/08/soap12-mtom-policy', ['MTOM']],
  [WSAM, ['Addressing', 'AnonymousResponses', 'NonAnonymousResponses']],
  [WSAW, ['UsingAddressing']],
]);

const security = new Set([
  'http://schemas.xmlsoap.org/ws/2005/07/securitypolicy',
  'http://docs.oasis-open.org/ws-sx/ws-securitypolicy/200702',
  'http://docs.oasis-open.org/ws-sx/ws-securitypolicy/200802',
]);
const nestedSecurity = new Set(['TransportBinding', 'AsymmetricBinding', 'SymmetricBinding',
  'TransportToken', 'AlgorithmSuite', 'Layout', 'ProtectionToken', 'InitiatorToken', 'RecipientToken']);
const securityMarkers = new Set(['RequireDerivedKeys', 'RequireClientCertificate', 'IncludeTimestamp',
  'HttpBasicAuthentication', 'HttpDigestAuthentication', 'Strict', 'Lax', 'LaxTsFirst', 'LaxTsLast']);

const soapExtensions = ['binding', 'operation', 'address', 'body', 'header', 'headerfault', 'fault'];
const protocolElements = new Map([
  [W11 + 'soap/', soapExtensions], [W11 + 'soap12/', soapExtensions],
  [W11 + 'http/', ['binding', 'operation', 'address', 'urlReplacement', 'urlEncoded']],
  [W11 + 'mime/', ['multipartRelated', 'part', 'content', 'mimeXml']],
  [W20 + '/soap', ['header']], [W20 + '/http', ['header']],
]);
const protocolAttrs = new Map([
  [W20 + '/soap', ['protocol', 'version', 'action', 'mep', 'mepDefault']],
  [W20 + '/http', ['method', 'methodDefault', 'location', 'outputSerialization', 'faultSerialization']],
]);

function validateExtension(node, parent, assertion, emit) {
  const { uri, tag } = node;
  const warn = (code, message) => emit(code, message, 'warning');
  const required = node.namespaced.some(([ns, name, value]) => isWsdl(ns) && name === 'required' && truth(value));
  const unknown = name => {
    if (required) emit('wsdl-extension-required', 'Unsupported required WSDL extension ' + name);
    else if (assertion) warn('ws-policy-uninterpreted', 'Policy assertion not evaluated: ' + name);
    else warn('wsdl-extension-uninterpreted', 'WSDL extension not evaluated: ' + name);
  };
  for (const [ns, key, value] of node.namespaced) {
    if (ns === XML || (ns === WSU && key === 'Id') || protocolAttrs.get(ns)?.includes(key)) continue;
    if (isWsdl(ns) && key === 'required') {
      if (!boolean(value)) emit('wsdl-required', 'wsdl:required must be boolean');
    } else if (isPolicy(ns) && ['Optional', 'Ignorable'].includes(key)) {
      if (!boolean(value)) emit('ws-policy-boolean', 'Invalid policy flag ' + key);
    } else if (isPolicy(ns) && key === 'PolicyURIs') {
      continue;
    } else if (ns === MSC && ['usingSession', 'isInitiating', 'isTerminating'].includes(key)) {
      const location = node.uri === W11 && ((node.tag === 'operation' && parent?.tag === 'portType') ||
        (key === 'usingSession' && node.tag === 'portType'));
      if (!location || !boolean(value)) emit('wsdl-wcf-session', 'Invalid WCF session declaration ' + key);
    } else if ([WSAW, WSAM, WSA, oldAddress].includes(ns) && key === 'Action') {
      if (!['input', 'output', 'fault', 'infault', 'outfault'].includes(tag) ||
          !(absolute(value) || value === '*')) emit('wsdl-addressing', 'Invalid WS-Addressing action');
    } else {
      unknown('@' + qname(ns, key));
    }
  }
  if (isPolicy(uri) || isWsdl(uri) || protocolElements.get(uri)?.includes(tag)) return;
  if (isAddress(uri) && tag === 'EndpointReference') {
    const addresses = node.children.filter(c => c.uri === uri && c.tag === 'Address');
    if (addresses.length !== 1 || !absolute(addresses[0].text.trim())) {
      emit('wsdl-addressing', 'EndpointReference needs one absolute Address');
    }
    return;
  }
  if (isAddress(uri) && tag === 'Address' && parent?.tag === 'EndpointReference') return;
  if (uri === identity && tag === 'Identity') {
    if (node.children.length !== 1 || !isAddress(parent?.uri) || parent?.tag !== 'EndpointReference') {
      emit('wsdl-wcf-identity', 'Endpoint identity requires one identity declaration');
    }
    return;
  }
  if (uri === identity && ['Dns', 'Spn', 'Upn'].includes(tag)) {
    if (parent?.tag !== 'Identity' || !node.text.trim()) emit('wsdl-wcf-identity', 'Missing endpoint identity value');
    return;
  }
  if (uri === WSAW && tag === 'UsingAddressing' && !assertion) {
    const mode = node.children.find(c => c.uri === WSAW && c.tag === 'Anonymous');
    if (mode && !['optional', 'required', 'prohibited'].includes(mode.text.trim())) {
      emit('wsdl-addressing', 'Invalid anonymous response mode');
    }
    return;
  }
  if (uri === WSAW && tag === 'Anonymous' && ['optional', 'required', 'prohibited'].includes(node.text.trim())) return;
  if (assertion && [reliable, reliableMs, reliableLegacy, reliableLegacy + '/policy'].includes(uri)) {
    if (tag === 'RMAssertion' || tag === 'DeliveryAssurance') {
      if (uri === reliable && node.children.filter(c => isPolicy(c.uri) && c.tag === 'Policy').length !== 1) {
        emit('ws-policy-reliable', tag + ' requires one nested policy');
      }
      return;
    }
    if (['AcknowledgementInterval', 'InactivityTimeout', 'BaseRetransmissionInterval'].includes(tag)) {
      if (!/^\+?\d+$/.test(node.attrs.Milliseconds ?? '') || parent?.tag !== 'RMAssertion') {
        emit('ws-policy-reliable', 'Expected a nonnegative millisecond interval under RMAssertion');
      }
      return;
    }
    if (['SequenceSTR', 'SequenceTransportSecurity', 'ExactlyOnce', 'AtLeastOnce', 'AtMostOnce',
      'InOrder', 'ExponentialBackoff'].includes(tag)) return;
  }
  if (assertion && assertions.get(uri)?.includes(tag)) {
    for (const key of Object.keys(node.attrs)) unknown('@' + key);
    if (node.text.trim()) warn('ws-policy-uninterpreted', 'Assertion content not evaluated: ' + qname(uri, tag));
    return;
  }
  if (assertion && security.has(uri)) {
    if (nestedSecurity.has(tag)) {
      if (node.children.filter(n => isPolicy(n.uri) && n.tag === 'Policy').length !== 1) {
        emit('ws-policy-security', tag + ' requires a single nested policy');
      }
      return;
    }
    if (tag === 'HttpsToken') {
      if (node.attrs.RequireClientCertificate !== undefined && !boolean(node.attrs.RequireClientCertificate)) {
        emit('ws-policy-boolean', 'RequireClientCertificate must be boolean');
      }
      return;
    }
    if (securityMarkers.has(tag)) return;
  }
  unknown(qname(uri, tag));
}

function validatePolicy(node, emit) {
  const { tag, attrs, children } = node;
  if (tag === 'Policy' && attribute(node, XML, 'id') !== undefined && attribute(node, WSU, 'Id') !== undefined) {
    emit('ws-policy-id', 'Use either xml:id or wsu:Id on a policy');
  }
  if (tag === 'PolicyReference') {
    if (!attrs.URI?.trim()) emit('ws-policy-reference', 'PolicyReference requires a URI');
    if (attrs.DigestAlgorithm !== undefined && (!attrs.Digest || !absolute(attrs.DigestAlgorithm))) {
      emit('ws-policy-digest', 'DigestAlgorithm requires a digest and an absolute algorithm URI');
    }
    if (attrs.Digest !== undefined) {
      const encoded = attrs.Digest.replace(/\s/g, '');
      if (!encoded || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
        emit('ws-policy-digest', 'Expected a Base64 digest');
      } else emit('ws-policy-digest-unverified', 'Reference digest has not been verified', 'warning');
    }
  } else if (tag === 'PolicyAttachment') {
    const applies = children.filter(n => n.uri === node.uri && n.tag === 'AppliesTo');
    if (applies.length !== 1 || !applies[0].children.length ||
        !children.some(n => isPolicy(n.uri) && ['Policy', 'PolicyReference'].includes(n.tag))) {
      emit('ws-policy-attachment', 'Expected one nonempty AppliesTo and at least one policy or policy reference');
    }
  } else if (tag === 'AppliesTo') {
    emit('ws-policy-subject', 'Policy subject selection is not evaluated', 'warning');
  } else if (['Policy', 'All', 'ExactlyOne'].includes(tag)) {
    if (node.text.trim()) emit('ws-policy-expression', 'Policy operators cannot contain character data');
    if (tag === 'ExactlyOne' && !children.length) emit('ws-policy-empty', 'No policy alternative is available', 'warning');
    if (tag !== 'ExactlyOne') {
      const mandatory = children.filter(c => !c.namespaced.some(([ns, key, value]) =>
        isPolicy(ns) && key === 'Optional' && truth(value)));
      if (mandatory.filter(c => c.uri === reliable &&
        ['ExactlyOnce', 'AtLeastOnce', 'AtMostOnce'].includes(c.tag)).length > 1) {
        emit('ws-policy-reliable', 'Conflicting delivery assurances in one policy alternative');
      }
      if (['AnonymousResponses', 'NonAnonymousResponses'].every(name => mandatory.some(c =>
        c.uri === WSAM && c.tag === name))) emit('ws-policy-addressing', 'Incompatible required response modes');
    }
  } else emit('ws-policy-uninterpreted', 'Unknown policy operator ' + tag, 'warning');
}

// References are resolved after indexing every reachable policy. A policy
// catalog entry has no effect unless a WSDL attachment actually points at it.
export function checkPolicies(descriptions, issue, readPolicy) {
  const docs = new Map(descriptions.map(doc => [doc.url, doc]));
  const names = new Map(), edges = new Map(), references = [], missing = new Set();
  const reports = new Map();
  function walk(doc, node, parent, owner, base) {
    if (isWsdl(node.uri) && node.tag === 'documentation') return;
    if (node.uri === 'http://www.w3.org/2001/XMLSchema' && node.tag === 'schema') return;
    const { uri, tag } = node;
    const id = attribute(node, WSU, 'Id') ?? attribute(node, XML, 'id');
    const emit = (code, message, severity = 'error') =>
      issue(code, message + ' (line ' + node.line + ')', doc.location, uri, id ?? node.attrs.name ?? '', severity);
    const xmlBase = attribute(node, XML, 'base');
    if (xmlBase !== undefined) {
      const nested = asUri(xmlBase, base);
      if (!nested) emit('ws-policy-base', 'Invalid xml:base');
      else base = nested;
    }
    const expression = isPolicy(uri) && tag === 'Policy';
    for (const [ns, key, value] of node.namespaced) {
      if ((ns === WSU && key === 'Id') || (ns === XML && key === 'id')) {
        if (!ncName.test(value) || doc.policyIds.has(value)) {
          emit('ws-policy-id', 'Invalid or duplicate document ID');
          doc.policyIds.set(value, null);
        } else doc.policyIds.set(value, expression ? node : null);
      }
    }
    if (expression) {
      if (owner) edges.get(owner).push(node);
      owner = node;
      edges.set(node, []);
      reports.set(node, emit);
      if (node.attrs.Name !== undefined) {
        const name = node.attrs.Name;
        if (!absolute(name) || names.has(name)) {
          emit('ws-policy-name', 'Expected a unique absolute policy name');
          names.set(name, null);
        } else names.set(name, node);
      }
    }
    validateExtension(node, parent, !!owner, emit);
    const queue = value => {
      const target = asUri(value, base);
      if (!target || value.endsWith('#')) {
        emit('ws-policy-reference', 'Invalid policy reference URI');
        return;
      }
      references.push({ target, owner, emit });
    };
    if (isPolicy(uri)) {
      validatePolicy(node, emit);
      if (tag === 'PolicyReference' && node.attrs.URI?.trim()) queue(node.attrs.URI.trim());
    }
    for (const [ns, key, value] of node.namespaced) {
      if (isPolicy(ns) && key === 'PolicyURIs') {
        if (!value.trim()) emit('ws-policy-reference', 'Empty policy URI list');
        else for (const token of value.trim().split(/\s+/)) queue(token);
      }
    }
    for (const child of node.children) walk(doc, child, node, owner, base);
  }
  function scan(doc) {
    doc.policyIds = new Map();
    walk(doc, doc.tree, null, null, doc.url);
  }
  for (const doc of docs.values()) scan(doc);
  for (const ref of references) {
    const [url] = ref.target.split('#', 1);
    if (!names.has(ref.target) && !docs.has(url) && !missing.has(url)) {
      const doc = readPolicy?.(url);
      if (doc) {
        docs.set(url, doc);
        scan(doc);
      } else missing.add(url);
    }
  }
  for (const { target, owner, emit } of references) {
    const index = target.indexOf('#');
    const doc = docs.get(index === -1 ? target : target.slice(0, index));
    let policy;
    if (names.has(target)) policy = names.get(target);
    else if (doc && index !== -1) {
      try { policy = doc.policyIds.get(decodeURIComponent(target.slice(index + 1))); }
      catch { /* Malformed fragment; report the reference below. */ }
    } else if (doc && isPolicy(doc.tree.uri) && doc.tree.tag === 'Policy') policy = doc.tree;
    if (!policy) emit('ws-policy-reference', 'No unique policy target in the supplied catalog');
    else if (owner) edges.get(owner).push(policy);
  }

  const complete = new Set(), active = new Set();
  for (const policy of edges.keys()) {
    const stack = [{ node: policy, done: false }];
    while (stack.length) {
      const { node, done } = stack.pop();
      if (complete.has(node)) continue;
      if (done) {
        active.delete(node);
        complete.add(node);
      } else if (active.has(node)) {
        reports.get(node)('ws-policy-cycle', 'Policy references itself directly or indirectly');
      } else {
        active.add(node);
        stack.push({ node, done: true });
        for (const next of edges.get(node)) stack.push({ node: next, done: false });
      }
    }
  }
}
