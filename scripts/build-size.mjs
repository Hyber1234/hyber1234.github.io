/** Adds up the built site and writes /build-size.json for the CMS storage page. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function buildSize(dir) {
  const root = typeof dir === 'string' ? dir : fileURLToPath(dir);
  let bytes = 0;
  for (const f of fs.readdirSync(root, { recursive: true, withFileTypes: true })) if (f.isFile()) bytes += fs.statSync(path.join(f.parentPath, f.name)).size;
  fs.writeFileSync(path.join(root, 'build-size.json'), JSON.stringify({ bytes, at: new Date().toISOString() }));
  return bytes;
}
