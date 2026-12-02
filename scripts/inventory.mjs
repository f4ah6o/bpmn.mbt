// Supply extracted source trees in DIRECTORY/<npm package basename>.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { bpmn } from '../dist/bindings/js.mjs';
import { layoutProcess } from 'bpmn-auto-layout';
import { layoutMetrics } from '../compat/layout-metrics.mjs';
import { Linter } from 'bpmnlint';
import Resolver from 'bpmnlint/lib/resolver/node-resolver';
import { BpmnModdle } from 'bpmn-moddle';
import { upstreamProjection, localProjection } from '../compat/projection.mjs';

const measureLayout = process.argv.includes('--measure-layout');
const revisions = JSON.parse(readFileSync('upstream/revisions.json'));
for (const { url, sha, license, package: name } of revisions) {
  const root = join(process.argv[2], name.split('/').at(-1));
  const files = readdirSync(root, { recursive: true })
    .filter((p) => /\.(bpmn|xml)$/i.test(p))
    .sort();
  const moddle = new BpmnModdle();
  for (const path of files) {
    const xml = readFileSync(join(root, path), 'utf8');
    const result = { package: name, path, source: url + '/blob/' + sha + '/' + path, license };
    if (!xml.includes('http://www.omg.org/spec/BPMN/20100524/MODEL'))
      result.excluded = 'No BPMN model namespace';
    else {
      let upstream, local;
      try {
        upstream = (await moddle.fromXML(xml)).rootElement;
      } catch {
        result.upstreamRejection = 'Rejected by bpmn-moddle';
      }
      try {
        local = bpmn.parse(xml);
      } catch (e) {
        result.localRejection = e.diagnostic?.message ?? e.name;
      }
      if (!upstream || !local) result.parse = { upstream: !!upstream, local: !!local };
      else {
        try {
          if (name === 'bpmn-auto-layout' && path.startsWith('test/')) {
            const layout = async (generate) => {
              try {
                const start = measureLayout ? performance.now() : 0;
                const first = await generate();
                const elapsed = measureLayout ? { runtimeMs: performance.now() - start } : {};
                const drawing = bpmn.draw(first);
                return {
                  ...layoutMetrics(first, drawing),
                  ...elapsed,
                  deterministic: isDeepStrictEqual(drawing, bpmn.draw(await generate())),
                };
              } catch (e) {
                return { error: e.diagnostic?.code ?? e.name };
              }
            };
            result.layout = {
              local: await layout(async () =>
                bpmn.layout(local, {
                  regenerate: true,
                  rootId: local.model.elements.find((e) => e.type_name === 'bpmn:Process')?.id,
                }),
              ),
              upstream: await layout(async () => bpmn.parse(await layoutProcess(xml))),
            };
          }
          const rule = path.match(/^test\/rules\/([^/]+)\//)?.[1];
          if (name === 'bpmnlint' && rule) {
            const linter = new Linter({ config: { rules: { [rule]: 'error' } }, resolver: new Resolver() });
            const upstreamIssues = (await linter.lint(upstream))[rule] ?? [];
            const localIssues = bpmn.lint(local, { preset: 'none', rules: { [rule]: 'error' } });
            const keys = (issues) => issues.map((i) => [i.id ?? i.element_id, i.message].join('|')).sort();
            result.lint = {
              rule,
              upstream: upstreamIssues.length,
              local: localIssues.length,
              match: isDeepStrictEqual(keys(upstreamIssues), keys(localIssues)),
            };
          }
          result.original = isDeepStrictEqual(upstreamProjection(upstream), localProjection(local));
          result.localToUpstream = isDeepStrictEqual(
            upstreamProjection((await moddle.fromXML(local.xml)).rootElement),
            upstreamProjection(upstream),
          );
          result.upstreamToLocal = isDeepStrictEqual(
            localProjection(bpmn.parse((await moddle.toXML(upstream)).xml)),
            localProjection(local),
          );
        } catch (e) {
          result.comparisonError = e.name;
        }
      }
    }
    if (name === 'bpmn-auto-layout' && path === 'test/fixtures/gateway.multiple.bpmn') {
      const measured = result.layout?.local;
      if (measured?.shapes !== 9 || measured?.edges !== 9 || measured?.crossings !== 0 ||
          measured?.overlaps !== 0 || measured?.outside !== 0 || measured?.undocked !== 0 || !measured.deterministic) {
        throw new Error('Unexpected regenerated gateway.multiple.bpmn layout: ' + JSON.stringify(measured));
      }
    }
    console.log(JSON.stringify(result));
  }
}
