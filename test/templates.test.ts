import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lint, summarize } from './helpers.ts';

function judge(comment: string, templates?: string[]): string[] {
  const options = templates && { allow: { templates } };
  return summarize(lint({ 'a.ts': `${comment}\na();` }, options));
}

test('needs a URL with a host, in upper or lower case', () => {
  for (const url of ['https://example.org', 'HTTPS://example.org', 'http://[::1]/a']) {
    assert.deepEqual(judge(`// Ref: ${url}`), [], url);
    assert.deepEqual(judge(`// External fact: ${url}`), ['a.ts:1 template'], url);
  }
  for (const url of ['https://?', 'https://', 'https:// example.org', 'example.org']) {
    assert.deepEqual(judge(`// Ref: ${url}`), ['a.ts:1 template'], url);
  }
});

test('finds each valid way to split a comment', () => {
  const templates = ['Source: <text> <url>', 'Copied from <url> (<text>)', '[<url>]<text>'];
  for (const comment of [
    '// Source: https://example.org docs https://example.net',
    '// Source: 1 docs https://example.net',
    '// Copied from https://example.org (a) https://example.net (sort)',
    '/* Copied from https://example.org/a (sort)\n * and more (stable) */',
  ]) {
    assert.deepEqual(judge(comment, templates), [], comment);
  }
  assert.deepEqual(judge('// Source: https://example.org https://example.net', templates), [
    'a.ts:1 template',
  ]);
});

test('needs all literal characters of the template', () => {
  assert.deepEqual(judge('// External fact:the first frame is slow'), ['a.ts:1 template']);
  assert.deepEqual(judge('// Note https://example.org', ['Note <text>:<text>']), [
    'a.ts:1 template',
  ]);
  assert.deepEqual(judge('// [https://example.org]docs', ['[<url>]<text>']), []);
});

test('keeps a literal star at the start, but not the stars of a block comment', () => {
  const templates = ['* NOTE: <text>'];
  assert.deepEqual(judge('// * NOTE: the first frame is slow', templates), []);
  assert.deepEqual(judge('/*\n * * NOTE: the first frame\n * is slow\n */', templates), []);
  assert.deepEqual(judge('// NOTE: the first frame is slow', templates), ['a.ts:1 comment']);
  assert.deepEqual(judge('/*\n * External fact: the first frame\n * is slow\n */'), []);
});

test('judges a long comment with many placeholders in a short time', () => {
  const words = 'a1 '.repeat(3000);
  const start = performance.now();
  assert.deepEqual(judge(`// Tag: ${words}`, ['Tag: <text> <text> <text> <text> <url>']), [
    'a.ts:1 template',
  ]);
  assert.ok(performance.now() - start < 5000);
});
