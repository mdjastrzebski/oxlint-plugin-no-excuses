import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expectedProblems, lint, runOxlint, createProject, summarize } from './helpers.ts';
import type { NoCommentsOptions } from '../src/options.ts';

function check(code: string, allow?: NoCommentsOptions['allow'], file = 'a.ts'): void {
  const files = { [file]: code };
  const options: NoCommentsOptions = { jsdoc: 'none', ...(allow && { allow }) };
  assert.deepEqual(summarize(lint(files, options)), expectedProblems(files));
}

test('permits license headers only before the first statement', () => {
  const code = `
// Copyright 2026 Someone
// All rights reserved.
export const a = 1;
// BAD-comment Copyright 2026 Someone
`;
  check(code);
  check(`/* BAD-comment Copyright 2026 */\nexport const a = 1;`, { licenses: false });
});

test('permits directives with a reason', () => {
  check(
    `
// eslint-disable-next-line no-console -- CLI output
a();
// eslint-disable-next-line no-console BAD-reason
a();
// @ts-expect-error the types are wrong
a();
// biome-ignore lint/x: 理由です
a();
`,
  );
  assert.deepEqual(summarize(lint({ 'a.ts': `// @ts-ignore\na();` })), ['a.ts:1 reason']);
  assert.deepEqual(summarize(lint({ 'a.ts': `// @ts-expect-error\na();` })), ['a.ts:1 reason']);
  assert.deepEqual(summarize(lint({ 'a.ts': `/* v8 ignore next 3 */\na();` })), ['a.ts:1 reason']);
  check(`
// deno-lint-ignore no-explicit-any -- the library has no types
a();
// deno-lint-ignore no-explicit-any BAD-reason
a();
/* node:coverage ignore next 2 -- old browsers */
a();
`);
});

test('permits tool marks that have no place for a reason', () => {
  check(`
/// <reference types="node" />
// @vitest-environment jsdom
// prettier-ignore
export const a = /* @__PURE__ */ Object(1);
import(/* webpackChunkName: "x" */ './x');
// oxlint-enable no-console
/* istanbul ignore stop */
/* global window, document: writable */
/* eslint no-console: "off" */
// global state is slow BAD-comment
//# sourceMappingURL=a.js.map
`);
});

test('has options to permit all directives or none', () => {
  check(`// @ts-ignore\na();`, { directives: true });
  check(`// @ts-ignore BAD-comment\na();`, { directives: false });
  const files = {
    'a.ts': '/** @ts-ignore BAD-comment */\nexport const a = 1;',
    'b.js': '/** @type {number} */\nexport const b = 1;',
  };
  const problems = lint(files, { jsdoc: 'all', allow: { directives: false } });
  assert.deepEqual(summarize(problems), expectedProblems(files));
});

test('does not permit a disabled directive because of a link or a license word', () => {
  check(
    `
/* istanbul ignore file -- @preserve BAD-comment */
// @ts-ignore See #123 BAD-comment
a();
// See #123
a();
`,
    { directives: false },
  );
});

test('accepts a link as the reason of a directive', () => {
  const code = `// eslint-disable-next-line no-console (#12)\na();`;
  check(code);
  assert.deepEqual(summarize(lint({ 'a.ts': code }, { jsdoc: 'none', allow: { links: false } })), [
    'a.ts:1 reason',
  ]);
});

test('permits comments with an issue, pull request or RFC link', () => {
  const code = `
// Safari drops the event,
// see https://github.com/o/r/issues/12
a();
/* RFC 9110 permits an empty value */
a();
// Fixes #7
a();
// #5523 the root can inherit directives
a();
// The object emits the guard (#6405).
a();
// Upstream bug: o/r#7
a();
// https://example.atlassian.net/browse/ABC-12
a();
// BAD-comment https://example.com/blog
a();
// BAD-comment step #1, CLDR #1807, color #123456
a();
`;
  check(code);
  check(`// BAD-comment RFC 9110\na();`, { links: false });
});

test('reports consecutive line comments one time', () => {
  check(`// BAD-comment one\n// two\n// three\na();\n// BAD-comment four`);
});

test('ignores the shebang and comment-like strings', () => {
  check(`#!/usr/bin/env node\nexport const a = '// no comment';`);
});

test('reports comments in JSX', () => {
  check(`export const a = <div>{/* BAD-comment */}</div>;`, undefined, 'a.tsx');
});

test('permits JSDoc types in JavaScript files only', () => {
  const code = `/** @type {string} */\nexport const a = '';`;
  assert.deepEqual(summarize(lint({ 'a.js': code, 'b.ts': code }, { jsdoc: 'none' })), [
    'b.ts:1 comment',
  ]);
  check(`/**\n * The name.\n * @type {string}\n */\nexport const a = '';`, undefined, 'a.js');
  check(`/** BAD-comment The \`@type\` tag. */\nexport const a = '';`, undefined, 'a.js');
});

test('refuses unknown options', () => {
  const { problems, output } = runOxlint(createProject({ 'a.ts': '// a' }), { entry: ['a.ts'] });
  assert.equal(problems, null);
  assert.match(output, /entry/);
});

test('permits a reason that starts with a short word', () => {
  check(`
// eslint-disable-next-line no-console -- a bug in the terminal
a();
// @ts-ignore a bug in the types
a();
// biome-ignore lint/x: a bug in the rule
a();
/* v8 ignore next 3 -- a bug in the runner */
a();
/* node:coverage ignore next 2 -- a bug in the runner */
a();
// $FlowFixMe[incompatible-type] a bug in the types
a();
`);
  for (const directive of [
    'biome-ignore lint/x: <explanation>',
    'istanbul ignore next 2 -- @preserve',
    'node:coverage ignore next 2',
  ]) {
    assert.deepEqual(summarize(lint({ 'a.ts': `/* ${directive} */\na();` })), ['a.ts:1 reason']);
  }
});

test('permits comments in an empty block', () => {
  check(`
try {
  run();
} catch {
  // The cache is optional.
}
if (a) {
  /* Nothing to do. */
} else { // Nothing to do.
}
if (b) {
  /** Nothing to do. */
}
if (c) {
  // First.

  // Second.
  /* Third. */
}
if (d) {
  run();
  // BAD-comment
}
try {
  run();
} catch {
  // BAD-comment
  recover();
}
function noop() {
  // BAD-comment
}
const callback = () => {
  // BAD-comment
};
const options = {
  // BAD-comment
};
class A {
  // BAD-comment
}
try {
  run();
} catch {
  // eslint-disable-next-line BAD-reason
}
`);
});

test('asks for a reason in fallow directives', () => {
  check(`
// fallow-ignore-next-line complexity -- one case for each opcode
const a = 1;
// fallow-ignore-next-line complexity BAD-reason
const b = 1;
// fallow-ignore-file unused-export BAD-reason
`);
});

test('permits comments that follow the default templates', () => {
  check(`
// External fact: Babel 7 in Jest cannot parse this syntax.
a();
// External fact: Safari drops the first frame after resume.
// Ref: https://example.com/blog
a();
/* Ref: https://github.com/o/r/blob/abc1234/src/press.ts */
a();
/*
 * External fact: one
 * two
 * three
 * four
 */
a();
`);
  const incomplete = [
    'External fact:',
    'External fact: https://example.com/a',
    'Ref: the V8 source',
  ];
  for (const text of incomplete) {
    assert.deepEqual(summarize(lint({ 'a.ts': `// ${text}\na();` })), ['a.ts:1 template']);
  }
});

test('reports a comment with a template that has more than 4 lines', () => {
  const lines = ['// External fact: one', '// two', '// three', '// four'];
  assert.deepEqual(summarize(lint({ 'a.ts': `${lines.join('\n')}\na();` })), []);
  const code = `${[...lines, '// five'].join('\n')}\na();`;
  assert.deepEqual(summarize(lint({ 'a.ts': code })), ['a.ts:1 template']);
});

test('has an option for the maximum number of lines in a template', () => {
  const code = '// External fact: one\n// two\na();';
  assert.deepEqual(summarize(lint({ 'a.ts': code }, { maxTemplateLines: 2 })), []);
  const [problem] = lint({ 'a.ts': code }, { maxTemplateLines: 1 });
  assert.equal(problem!.kind, 'template');
  assert.match(problem!.message, /number of lines is 1:/);
});

test('permits a template only at the start of a comment that is not JSDoc', () => {
  check(`
// BAD-comment Increment the counter.
// External fact: Safari drops the first frame.
a();
// BAD-comment external fact: Safari drops the first frame.
a();
/** External fact: BAD-comment */
const b = 1;
`);
});

test('has an option to refuse templates', () => {
  const code = '// External fact: Safari drops the first frame.\na();';
  const [withTemplates] = lint({ 'a.ts': '// a\na();' });
  const [withoutTemplates] = lint({ 'a.ts': code }, { allow: { templates: [] } });
  assert.match(withTemplates!.message, /`External fact: <text>`, `Ref: <url>`/);
  assert.equal(withoutTemplates!.kind, 'comment');
  assert.doesNotMatch(withoutTemplates!.message, /External fact:|\{\{/);
});

test('replaces the default templates with the configured templates', () => {
  check(
    `
// WORKAROUND(node): the timer has low precision.
a();
// WORKAROUND: BAD-comment the timer has low precision.
a();
// Copied from V8 source https://example.com/v8 (sort)
a();
// [a.b] the native module reads this name
a();
// [axb] BAD-comment
a();
// External fact: BAD-comment
a();
`,
    {
      templates: ['WORKAROUND(<text>): <text>', 'Copied from <url> (<text>)', '[a.b] <text>'],
    },
  );
});

test('needs words for a text and a URL for a url in each position', () => {
  const allow = { templates: ['WORKAROUND(<text>): <text>', 'Copied from <url> (<text>)'] };
  for (const text of [
    'WORKAROUND(node): https://example.com/a',
    'WORKAROUND(): the timer has low precision',
    'Copied from V8 (sort)',
    'Copied from https://example.com/v8',
  ]) {
    assert.deepEqual(summarize(lint({ 'a.ts': `// ${text}\na();` }, { allow })), [
      'a.ts:1 template',
    ]);
  }
});

test('refuses incorrect templates in the options', () => {
  for (const templates of [
    true,
    'Ref: <url>',
    ['Ref:'],
    ['Ref: <link>'],
    ['<text>'],
    [' <text>'],
    [1],
  ]) {
    const { problems } = runOxlint(createProject({ 'a.ts': '// a' }), { allow: { templates } });
    assert.equal(problems, null, JSON.stringify(templates));
  }
});

test('permits an issue link with or without a template', () => {
  check(`
// Ref: #12
a();
// External fact: one
// two
// three
// four
// five, see https://github.com/o/r/issues/12
a();
`);
});
