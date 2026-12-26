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
  const templates = ['Tag: <text> <text> <text> <text> <url>', 'Tag: <text> <ref> <ref> <ref>'];
  assert.deepEqual(judge(`// Tag: ${words}`, templates), ['a.ts:1 template']);
  assert.deepEqual(judge(`// Tag: ab ${'#1 '.repeat(3000)}`, ['Tag: <text> <ref> <ref> <url>']), [
    'a.ts:1 template',
  ]);
  assert.ok(performance.now() - start < 5000);
});

test('needs a URL, an issue or a key at the start of a reference', () => {
  for (const reference of [
    'https://example.org/a',
    'HTTPS://example.org Safari drops the event',
    '#5',
    '#12 Safari drops the event',
    'o/r#7: Safari drops the event',
    'ABC-12',
    'ADR-0042, RFC 9110',
  ]) {
    assert.deepEqual(judge(`// Ref: ${reference}`), [], reference);
  }
  for (const text of [
    'Safari drops the event, #12',
    'V8 source, https://example.org',
    'step 2 of the algorithm',
    'docs/adr/0012-map.md',
    'abc-12',
    'A 1',
    '#ff0000',
    '# 12',
    'https://?',
  ]) {
    assert.deepEqual(judge(`// Ref: ${text}`), ['a.ts:1 template'], text);
  }
});

test('limits a comment with a reference to 4 lines', () => {
  const lines = ['// Ref: #12', '// two', '// three', '// four'];
  assert.deepEqual(judge(lines.join('\n')), []);
  assert.deepEqual(judge([...lines, '// five'].join('\n')), ['a.ts:1 template']);
});

test('permits a reference in the middle of a custom template', () => {
  const templates = ['TODO(<ref>): <text>'];
  assert.deepEqual(judge('// TODO(#12): remove the workaround', templates), []);
  assert.deepEqual(judge('// TODO(later): remove the workaround', templates), ['a.ts:1 template']);
});

test('finds a reference after a text with several words', () => {
  const templates = ['Source: <text> <ref>', 'See <text>, <ref> (<text>)'];
  for (const comment of [
    '// Source: Safari #12',
    '// Source: Safari workaround #12',
    '// Source: Safari workaround https://example.org/a and more',
    '// Source: the ABC list ABC-12',
    '// See the docs, the code, #12 (Safari) and #13 (Chrome)',
  ]) {
    assert.deepEqual(judge(comment, templates), [], comment);
  }
  for (const comment of [
    '// Source: #12',
    '// Source: Safari workaround',
    '// See #12, #13 (a b)',
  ]) {
    assert.deepEqual(judge(comment, templates), ['a.ts:1 template'], comment);
  }
});
