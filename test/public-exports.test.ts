import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { findPublicExports } from '../src/public-exports.ts';
import { createProject, writeFiles } from './helpers.ts';

test('finds changes in a process that stays open, such as an editor', (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const root = createProject({
    'index.ts': `export * from './a';\nexport * from './later';`,
    'a.ts': `export const a = 1;`,
    'b.ts': `export const b = 1;`,
  });
  const isPublic = (name: string): boolean => {
    const result = findPublicExports(path.join(root, name), ['index.ts'], root);
    return 'publicExports' in result && result.publicExports.has(path.join(root, name));
  };

  assert.equal(isPublic('a.ts'), true);
  assert.equal(isPublic('b.ts'), false);

  writeFiles(root, { 'later.ts': `export const later = 1;` });
  assert.equal(isPublic('later.ts'), false);
  now += 3000;
  assert.equal(isPublic('later.ts'), true);

  writeFiles(root, { 'a.ts': `export * from './b';\nexport const a = 1;` });
  now += 3000;
  assert.equal(isPublic('b.ts'), true);
});
