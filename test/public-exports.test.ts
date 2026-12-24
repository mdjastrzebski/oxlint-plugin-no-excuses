import assert from 'node:assert/strict';
import fs from 'node:fs';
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

test('finds a changed, new or deleted package.json in a process that stays open', (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const root = createProject({
    'package.json': `{}`,
    'src/index.ts': `export const index = 1;`,
    'src/nested/index.ts': `export const nested = 1;`,
  });
  const lookUp = () => findPublicExports(path.join(root, 'src/nested/index.ts'), null, root);
  const isPublic = (name: string): boolean => {
    const result = lookUp();
    return 'publicExports' in result && result.publicExports.has(path.join(root, name));
  };

  assert.ok('problem' in lookUp());

  writeFiles(root, { 'package.json': `{ "name": "outer", "exports": "./src/index.ts" }` });
  now += 3000;
  assert.equal(isPublic('src/index.ts'), true);

  writeFiles(root, {
    'src/nested/package.json': `{ "name": "inner", "exports": "./index.ts" }`,
  });
  now += 3000;
  assert.equal(isPublic('src/nested/index.ts'), true);

  fs.rmSync(path.join(root, 'src/nested/package.json'));
  assert.equal(isPublic('src/index.ts'), true);

  writeFiles(root, { 'package.json': `{}` });
  now += 3000;
  assert.ok('problem' in lookUp());
});

test('finds a new file behind a path alias in a process that stays open', (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const root = createProject({
    'tsconfig.json': `{ "compilerOptions": { "paths": { "@/*": ["./*"] } } }`,
    'index.ts': `import type { O } from '@/later';\nexport const o = (value: O) => value;`,
  });
  const later = path.join(root, 'later.ts');
  const isPublic = (): boolean => {
    const result = findPublicExports(later, ['index.ts'], root);
    return 'publicExports' in result && result.publicExports.has(later);
  };

  assert.equal(isPublic(), false);
  writeFiles(root, { 'later.ts': `export interface O {}` });
  now += 3000;
  assert.equal(isPublic(), true);
});
