import { randomBytes } from 'node:crypto';
import { access, chmod, stat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, basename, join } from 'node:path';
import { computeRevision } from './revision.mjs';

export async function fileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function readBpmnSource(filePath) {
  const bytes = await readFile(filePath);
  const revision = computeRevision(bytes);
  const xml = bytes.toString('utf8');
  return { bytes, xml, revision };
}

/**
 * Atomically write UTF-8 content to targetPath via a sibling temp file + rename.
 * Preserves the original file byte-for-byte if anything fails before rename.
 */
export async function atomicWriteText(targetPath, text) {
  const dir = dirname(targetPath);
  await mkdir(dir, { recursive: true });
  const tmpName = `.${basename(targetPath)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  const tmpPath = join(dir, tmpName);
  const bytes = Buffer.from(text, 'utf8');
  const existing = await stat(targetPath).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  const mode = existing ? existing.mode & 0o777 : undefined;
  try {
    await writeFile(tmpPath, bytes, { flag: 'wx', mode });
    if (mode !== undefined) await chmod(tmpPath, mode);
    await rename(tmpPath, targetPath);
    return { bytes, revision: computeRevision(bytes) };
  } catch (error) {
    if (error.code === 'EEXIST') throw error;
    try {
      await unlink(tmpPath);
    } catch {
      // Ignore cleanup errors
    }
    throw error;
  }
}
