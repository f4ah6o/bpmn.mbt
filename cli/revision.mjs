import { createHash } from 'node:crypto';

export const REVISION_ALGORITHM = 'sha256';

/**
 * Compute a deterministic content revision from raw file bytes or UTF-8 text.
 * Shared format (`sha256:<hex>`) for CLI inspect/apply and local Workbench sessions.
 */
export function computeRevision(input) {
  const hash = createHash(REVISION_ALGORITHM);
  if (typeof input === 'string') {
    hash.update(Buffer.from(input, 'utf8'));
  } else {
    hash.update(input);
  }
  return `${REVISION_ALGORITHM}:${hash.digest('hex')}`;
}
