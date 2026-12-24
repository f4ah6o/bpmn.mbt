import { access, chmod, cp, mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

async function copyIfExists(srcDir, outDir) {
  try {
    await access(srcDir);
  } catch {
    return false;
  }
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  await cp(srcDir, outDir, { recursive: true });
  return true;
}

await copyIfExists(join(root, 'shared'), join(root, 'dist', 'shared'));
await copyIfExists(join(root, 'webmcp'), join(root, 'dist', 'webmcp'));
if (await copyIfExists(join(root, 'cli'), join(root, 'dist', 'cli'))) {
  await chmod(join(root, 'dist', 'cli', 'bpmn.mjs'), 0o755);
}
