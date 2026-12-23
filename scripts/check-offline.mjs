// The service worker refuses to install when a file differs from the hash recorded for it in
// ngsw.json, and offline mode then stops working without any visible error. Run this last.
//
// Usage: node scripts/check-offline.mjs <dist dir> <base href>
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [distDir, baseHref] = process.argv.slice(2);
const { hashTable } = JSON.parse(readFileSync(join(distDir, 'ngsw.json'), 'utf8'));
const files = Object.entries(hashTable);
const changed = files.filter(([url, hash]) => {
  const file = readFileSync(join(distDir, decodeURI(url.slice(baseHref.length))));
  return createHash('sha1').update(file).digest('hex') !== hash;
});

if (!files.length || changed.length) {
  console.error('Offline mode would break. Changed after ngsw.json was written:');
  console.error(changed.map(([url]) => `  ${url}`).join('\n') || '  (ngsw.json lists no files)');
  process.exit(1);
}
console.log(`offline check: ${files.length} files match ngsw.json`);
