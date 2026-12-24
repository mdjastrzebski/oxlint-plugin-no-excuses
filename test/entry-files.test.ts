import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createProject, lint, runOxlint, summarize } from './helpers.ts';

const DOC = `/** Doc. */\nexport const a = 1;`;

function pkg(fields: object): string {
  return JSON.stringify({ name: 'fixture', ...fields });
}

test('reads the entrypoints from `exports` in package.json', () => {
  const problems = lint({
    'package.json': pkg({
      exports: {
        '.': { types: './dist/index.d.ts', source: './src/index.ts', default: './dist/index.js' },
        './features/*': './src/features/*.ts',
        './features/hidden': null,
        './features/internal/*': null,
        './features/internal/pub/*': './src/features/internal/pub/*.ts',
        './style.css': './src/style.css',
        './package.json': './package.json',
      },
    }),
    'src/index.ts': DOC,
    'src/other.ts': DOC,
    'src/features/one.ts': DOC,
    'src/features/deep/two.ts': DOC,
    'src/features/hidden.ts': DOC,
    'src/features/internal/three.ts': DOC,
    'src/features/internal/pub/four.ts': DOC,
  });
  assert.deepEqual(summarize(problems), [
    'src/features/hidden.ts:1 jsdoc',
    'src/features/internal/three.ts:1 jsdoc',
    'src/other.ts:1 jsdoc',
  ]);
});

test('expands a subpath pattern that starts at the package root', () => {
  for (const [target, publicFile] of [
    ['./*.ts', 'u.ts'],
    ['./*/index.ts', 'u/index.ts'],
  ] as const) {
    const problems = lint({
      'package.json': pkg({ exports: { '.': './index.ts', './*': target } }),
      'index.ts': DOC,
      [publicFile]: DOC,
      'u/internal.js': DOC,
    });
    assert.deepEqual(summarize(problems), ['u/internal.js:1 jsdoc']);
  }
});

test('uses the nearest package.json in a monorepo', () => {
  const problems = lint({
    'package.json': pkg({ private: true }),
    'packages/a/package.json': pkg({ exports: './src/index.ts' }),
    'packages/a/src/index.ts': DOC,
    'packages/a/src/internal.ts': DOC,
    'packages/b/package.json': pkg({ main: 'src/main.ts' }),
    'packages/b/src/main.ts': DOC,
    'packages/b/src/package.json': '{ "type": "module" }',
  });
  assert.deepEqual(summarize(problems), ['packages/a/src/internal.ts:1 jsdoc']);
});

test('asks for `entries` when `exports` points to build output', () => {
  const [problem, ...others] = lint({
    'package.json': pkg({ exports: { '.': './dist/index.js' } }),
    'dist/index.js': 'export const a = 1;',
    'src/index.ts': `${DOC}\n/** Doc. */\nexport const b = 1;\n// comment`,
  });
  assert.equal(problem?.kind, 'entries');
  assert.match(problem.message, /exports\["\."\].*Set the option `entries`/);
  assert.deepEqual(summarize(others), ['src/index.ts:5 comment']);
});

test('does not use a JavaScript wrapper of built types as an entrypoint', () => {
  const [problem] = lint({
    'package.json': pkg({
      exports: { '.': { types: './dist/index.d.ts', default: './index.js' }, './*': './*' },
    }),
    'index.js': `module.exports = require('./dist/index.js');`,
    'src/index.ts': DOC,
  });
  assert.equal(problem?.kind, 'entries');
});

test('asks for `entries` when a TypeScript file has only JavaScript entrypoints', () => {
  for (const types of [undefined, 'types/index.d.ts']) {
    const problems = lint({
      'package.json': pkg({ main: './lib/index.js', types }),
      'lib/index.js': `export * from './a.js';`,
      'lib/a.js': 'export const a = 1;',
      'lib/a.d.ts': 'export declare const a = 1;',
      'types/index.d.ts': 'export declare const a = 1;',
      'src/index.ts': `${DOC}\n/** Doc. */\nexport const b = 1;`,
    });
    assert.deepEqual(summarize(problems), ['src/index.ts:1 entries']);
    assert.match(problems[0]?.message ?? '', /only JavaScript.*Set the option `entries`/);
  }
});

test('accepts JavaScript source in `lib`', () => {
  const problems = lint({
    'package.json': pkg({ main: './lib/index.js', types: 'types/index.d.ts' }),
    'lib/index.js': `${DOC}\nexport * from './b.js';`,
    'lib/b.js': DOC,
    'lib/internal.js': DOC,
    'types/index.d.ts': 'export declare const a = 1;',
  });
  assert.deepEqual(summarize(problems), ['lib/internal.js:1 jsdoc']);
});

test('accepts a JavaScript entrypoint that exports TypeScript source', () => {
  const problems = lint({
    'package.json': pkg({ exports: './index.js' }),
    'index.js': `export * from './src/a.ts';`,
    'src/a.ts': DOC,
    'src/internal.ts': DOC,
  });
  assert.deepEqual(summarize(problems), ['src/internal.ts:1 jsdoc']);
});

test('asks for `entries` when package.json has no `exports`', () => {
  const [problem] = lint({ 'package.json': pkg({}), 'a.ts': DOC });
  assert.match(problem?.message ?? '', /has no `exports`/);
});

test('reports an entry that matches no file', () => {
  const [problem] = lint({ 'a.ts': DOC }, { entries: ['a.ts', 'src/*.ts'] });
  assert.match(problem?.message ?? '', /`src\/\*\.ts` matches no source file/);
});

test('accepts globs in `entries`', () => {
  const problems = lint(
    { 'packages/a/src/index.ts': DOC, 'packages/a/src/b.ts': DOC },
    { entries: ['packages/*/src/index.ts'] },
  );
  assert.deepEqual(summarize(problems), ['packages/a/src/b.ts:1 jsdoc']);
});

test('skips a package.json that is not valid JSON, such as a template', () => {
  const problems = lint({
    'package.json': pkg({ exports: './src/index.ts' }),
    'src/index.ts': DOC,
    'template/package.json': '{ "name": {{name}} }',
    'template/a.ts': DOC,
  });
  assert.deepEqual(summarize(problems), ['template/a.ts:1 jsdoc']);
});

test('accepts source folders with the name of a build folder', () => {
  const problems = lint({
    'package.json': pkg({ exports: { './a': './src/build/a.ts', './b': './src/out/b.js' } }),
    'src/build/a.ts': DOC,
    'src/out/b.js': DOC,
    'src/c.ts': DOC,
  });
  assert.deepEqual(summarize(problems), ['src/c.ts:1 jsdoc']);
});

test('recognizes a public file behind a symbolic link', () => {
  const root = createProject({ 'real/index.ts': DOC, 'real/other.ts': DOC });
  const link = path.join(root, 'link');
  fs.symlinkSync(path.join(root, 'real'), link);
  const { problems } = runOxlint(root, { entries: ['real/index.ts'] }, path.join(link, 'index.ts'));
  assert.deepEqual(problems, []);
  const other = runOxlint(root, { entries: ['real/index.ts'] }, path.join(link, 'other.ts'));
  assert.deepEqual(
    other.problems?.map(({ kind }) => kind),
    ['jsdoc'],
  );
});
