import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expectedProblems, lint, summarize } from './helpers.ts';
import type { NoCommentsOptions } from '../src/options.ts';

const ENTRY: NoCommentsOptions = { entries: ['src/index.ts'] };

function check(files: Record<string, string>, options: NoCommentsOptions = ENTRY): void {
  assert.deepEqual(summarize(lint(files, options)), expectedProblems(files));
}

test('permits JSDoc only on items that the entrypoint exports', () => {
  check({
    'src/index.ts': `export { createClient, helper as renamed } from './client';`,
    'src/client.ts': `
/** Creates a client. */
export function createClient() {
  // BAD-comment
  return 1; /* BAD-comment */
}
/** Renamed. */
export const helper = 1;
/** BAD-jsdoc */
export function parseUrl() {}
/** BAD-jsdoc */
function local() {}
local();
`,
  });
});

test('follows star, namespace, default and import-then-export re-exports', () => {
  check({
    'src/index.ts': `
import imported, { named as local } from './imported.js';
import * as space from './space';
export * from './star';
export * as nested from './nested';
export { default as Component } from './component';
export { local, space };
export default imported;
`,
    'src/imported.ts': `
/** Default. */
export default function main() {}
/** Named. */
export const named = 1;
/** BAD-jsdoc */
export const unused = 1;
`,
    'src/star.ts': `
/** Star. */
export const star = 1;
/** BAD-jsdoc */
export default 1;
`,
    'src/nested.ts': `
export * from './deep';
/** Nested default. */
export default 1;
`,
    'src/deep.ts': `/** Deep. */\nexport const deep = 1;`,
    'src/space.ts': `/** Space. */\nexport const a = 1;`,
    'src/component.ts': `
/** Component. */
const Component = 1;
/** BAD-jsdoc */
export const other = 1;
export default Component;
`,
  });
});

test('permits JSDoc on public re-export statements and export specifiers', () => {
  check({
    'src/index.ts': `
/** Utilities. */
export * as u from './u';
/** Re-export. */
export { a } from './u';
export {
  /** Specifier. */
  b,
  /** Default. */
  c as default,
} from './u';
/** BAD-jsdoc */
export * from './u';
export * from './star';
export { max } from './api';
`,
    'src/star.ts': `
const schema = 1;
/** @deprecated */
export { schema as process };
export { /** @deprecated */ schema as old };
/** BAD-jsdoc */
export { schema as default };
`,
    'src/api.ts': `
const lte = 1;
export {
  /** @deprecated */
  lte as max,
  /** BAD-jsdoc */
  lte as hidden,
};
/** BAD-jsdoc */
export * as space from './u';
/** BAD-jsdoc */
export { a } from './u';
`,
    'src/u.ts': `export const a = 1,\n  b = 2,\n  c = 3;`,
  });
});

test('follows a path alias with the name of a Node.js module', () => {
  check({
    'tsconfig.json': `{ "compilerOptions": { "paths": { "constants": ["./src/constants.ts"] } } }`,
    'src/index.ts': `export * from 'constants';`,
    'src/constants.ts': `/** Doc. */\nexport const a = 1;`,
  });
});

test('stops at import cycles', () => {
  check({
    'src/index.ts': `export * from './a';`,
    'src/a.ts': `export * from './b';\n/** A. */\nexport const a = 1;`,
    'src/b.ts': `export * from './a';\n/** B. */\nexport const b = 1;`,
  });
});

test('permits JSDoc on public members of classes, interfaces, types, enums and namespaces', () => {
  check({
    'src/index.ts': `export { A, B, type I, type T, E, N } from './a';`,
    'src/a.ts': `
/** Class. */
export class A {
  /** Field. */
  x = 1;
  /** BAD-jsdoc */
  private y = 2;
  /** BAD-jsdoc */
  #z = 3;
  constructor(
    /** Parameter property. */
    public p: number,
    /** BAD-jsdoc */
    private q: number,
  ) {}
  /** Method. */
  m(options: {
    /** Inline option. */
    a: string;
  }) {
    /** BAD-jsdoc */
    return this.y + this.#z + this.q;
  }
}
/** Abstract. */
export abstract class B {
  /** Abstract field. */
  abstract x: number;
  /** Abstract method. */
  abstract m(): void;
}
/** Interface. */
export interface I {
  /** Property. */
  a: {
    /** Nested. */
    b: number;
  };
  /** Method. */
  m(): void;
}
export type T = Readonly<{
  /** In a generic. */
  k: 1;
}>;
export enum E {
  /** Enum member. */
  One,
}
export namespace N {
  /** In a namespace. */
  export interface P {
    /** Member. */
    q: 1;
  }
  /** BAD-jsdoc */
  const h = 1;
}
/** BAD-jsdoc */
export interface Hidden {
  /** BAD-jsdoc */
  a: 1;
}
`,
  });
});

test('permits JSDoc on members that an ambient namespace exports without `export`', () => {
  check({
    'src/index.ts': `
export declare namespace N {
  /** Interface. */
  interface X {
    /** Member. */
    a: 1;
  }
  /** Function. */
  function f(): void;
  namespace M {
    /** Nested. */
    const c: 1;
  }
}
export declare namespace Listed {
  /** BAD-jsdoc */
  interface Hidden {}
  interface Shown {}
  export { Shown };
}
export namespace Plain {
  /** BAD-jsdoc */
  interface Local {}
}
export * from './types';
`,
    'src/types.d.ts': `
export namespace D {
  /** Declaration file. */
  interface X {}
}
`,
  });
});

test('permits JSDoc in the signature of a public function, but not in its body', () => {
  check({
    'src/index.ts': `
/** First overload. */
export function f(a: string): string;
/** Second overload. */
export function f(a: number): number;
export function f(a: unknown) {
  return a;
}
export const g = (options: {
  /** Option. */
  a: string;
}) => {
  /** BAD-jsdoc */
  return options;
};
/** Destructured. */
export const { x, y: [z] } = { x: 1, y: [2] };
`,
  });
});

test('permits JSDoc on the parameters of public signatures only', () => {
  check({
    'src/index.ts': `
export function connect(
  /** The server address. */
  url: string,
  /** Port. */ port = 80,
  /** Options. */ { retry }: { retry?: number } = {},
  /** Rest. */ ...rest: string[]
) {
  const local = (/** BAD-jsdoc */ a: string) => a;
  function inner(/** BAD-jsdoc */ b: string) {}
  return rest.map((/** BAD-jsdoc */ c) => c);
}
export const send = (/** Value. */ value: string) => value;
export default function (/** Default. */ value: string) {}
export class Client {
  constructor(/** Address. */ url: string) {}
  get(/** Key. */ key: string) {}
  set size(/** Size. */ size: number) {}
  private a(/** BAD-jsdoc */ a: string) {}
  #b(/** BAD-jsdoc */ b: string) {}
}
export type Handler = (/** Event. */ event: string) => void;
export interface Factory {
  new (/** Name. */ name: string): Client;
  (/** Id. */ id: number): Client;
  create(/** Kind. */ kind: string): Client;
}
export type Box = Array</** BAD-jsdoc */ string>;
function hidden(/** BAD-jsdoc */ a: string) {}
`,
  });
});

test('permits JSDoc on types of the same file that the public API uses', () => {
  check({
    'src/index.ts': `
import type { Imported } from './imported';

/** Options. */
interface Options extends Base {
  /** Timeout in milliseconds. */
  timeout?: number;
  retry: Retry;
}
/** Base. */
interface Base {
  /** Name. */
  name: string;
  self: Options;
}
/** Retry. */
type Retry = {
  /** Limit. */
  limit: number;
};
/** Result. */
export declare namespace Results {
  /** Success. */
  export type Success = string;
}
/** Parent. */
class Parent {
  /** Closes. */
  close() {}
  /** BAD-jsdoc */
  private state?: Hidden;
}
/** Contract. */
interface Contract {}

export function connect(options: Options): Results.Success {
  const local: Internal = options;
  return local.name;
}
export class Client extends Parent implements Contract {
  private hidden?: Hidden;
}
export const send = (value: Imported) => value;

/** BAD-jsdoc */
interface Hidden {}
/** BAD-jsdoc */
interface Internal {
  /** BAD-jsdoc */
  name: string;
}
/** BAD-jsdoc */
const Retry = 1;
`,
    'src/imported.ts': `
/** Imported. */
export interface Imported {}
`,
  });
});

test('permits JSDoc that a directive or a decorator separates from the item', () => {
  check({
    'src/index.ts': `
/** Pure. */
// @__NO_SIDE_EFFECTS__
export function f() {}
const dec = (value: unknown) => value;
/** Decorated. */
@dec()
export class A {
  /** Decorated member. */
  @dec() x = 1;
}
/** BAD-jsdoc */
/** Only the last block belongs to the item. */
export const a = 1;
`,
  });
});

test('permits a module doc at the top of an entrypoint only', () => {
  check({
    'src/index.ts': `
/** @packageDocumentation The library. */
import { a } from './a';
export { a };
`,
    'src/a.ts': `
/** BAD-jsdoc @module */
import fs from 'node:fs';
export const a = fs;
`,
  });
});

test('supports export assignment', () => {
  check({
    'src/index.ts': `
/** Assigned. */
class A {}
export = A;
`,
  });
});

test('resolves tsconfig paths, declaration-style extensions and directories', () => {
  check({
    'tsconfig.json': `{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }`,
    'src/index.ts': `export * from '@/a';\nexport * from './b.js';\nexport * from './c';`,
    'src/a.ts': `/** A. */\nexport const a = 1;`,
    'src/b.tsx': `/** B. */\nexport const b = 1;`,
    'src/c/index.ts': `/** C. */\nexport const c = 1;`,
  });
});

test('mode `exported` permits JSDoc on each export', () => {
  check(
    {
      'a.ts': `
/** Exported. */
export const a = 1;
/** Exported below. */
const b = 1;
/** BAD-jsdoc */
const c = 1;
// BAD-comment
export { b };
/** Default. */
export default () => c;
`,
    },
    { jsdoc: 'exported' },
  );
});

test('mode `all` permits each JSDoc and mode `none` permits no JSDoc', () => {
  check({ 'a.ts': `/** A. */\nconst a = 1; // BAD-comment` }, { jsdoc: 'all' });
  check({ 'a.ts': `/** BAD-comment */\nexport const a = 1;` }, { jsdoc: 'none' });
});

test('permits JSDoc in a JavaScript module and in the declaration file next to it', () => {
  const module = `/** Doc. */\nexport const a = 1;\n/** BAD-jsdoc */\nconst b = 2;\n`;
  check(
    {
      'src/index.js': `export * from './a.js';\nexport * from './b.mjs';`,
      'src/a.js': module,
      'src/a.d.ts': `/** Doc. */\nexport declare const a: number;`,
      'src/b.mjs': module.replace('const a', 'const c'),
      'src/b.d.mts': `/** Doc. */\nexport declare const c: number;`,
    },
    { entries: ['src/index.js'] },
  );
});

test('permits JSDoc on a default export that a type expression wraps', () => {
  for (const value of ['plugin satisfies object', 'plugin as object', '(plugin as object)!']) {
    check({
      'src/index.ts': `
/** Doc. */
const plugin = { a: 1 };
/** BAD-jsdoc */
const other = 1;
export default ${value};
`,
    });
  }
});

test('permits JSDoc in an exported namespace with a dotted name', () => {
  check({
    'src/index.ts': `
/** Doc. */
export namespace A.B {
  /** Doc. */
  export interface X {}
  /** BAD-jsdoc */
  interface Y {}
}
/** BAD-jsdoc */
namespace C.D {}
`,
  });
});

test('permits JSDoc on a local namespace that a public type extends', () => {
  check({
    'src/index.ts': `
/** Doc. */
declare namespace R {
  /** Doc. */
  export interface B { a: 1 }
}
export interface C extends R.B {}
/** Doc. */
declare namespace S {
  /** Doc. */
  export class D {}
}
export class E extends S.D {}
/** BAD-jsdoc */
declare namespace T {}
`,
  });
});

test('permits JSDoc in module and global augmentations of a public file only', () => {
  const augmentations = `
export const a = 1;
declare global {
  /** Doc. */
  interface Window {
    /** Doc. */
    a: 1;
  }
}
declare module 'x' {
  /** Doc. */
  interface Y {}
}
`;
  check({
    'src/index.ts': augmentations,
    'src/internal.ts': augmentations.replaceAll('Doc.', 'BAD-jsdoc'),
  });
});

test('permits JSDoc on each variable of a public declaration', () => {
  check({
    'src/index.ts': `
export const
  /** Doc. */
  b = 1,
  /** Doc. */
  c = () => {
    const
      /** BAD-jsdoc */
      d = 2;
    return d;
  };
const
  /** BAD-jsdoc */
  e = 1;
`,
  });
});

test('permits JSDoc on types of other files that the public API uses', () => {
  check({
    'src/index.ts': `
import type { Options as ConnectOptions } from './options';
import type * as Results from './results';
import Base from './base';
import type { Hidden } from './hidden';

export function connect(options: ConnectOptions): Results.Success {
  const local: Hidden = options;
  return local;
}
export class Client extends Base {
  private hidden?: Hidden;
}
export type Lazy = import('./lazy').Lazy;
`,
    'src/options.ts': `
import type { Retry } from './retry';
/** Options. */
export interface Options extends Shared {
  /** Retry. */
  retry?: Retry;
}
/** Shared. */
interface Shared {}
/** BAD-jsdoc */
export interface Unused {}
`,
    'src/retry.ts': `export type { Retry } from './retry-type';`,
    'src/retry-type.ts': `
import type { Options } from './options';
/** Retry. */
export interface Retry {
  /** Limit. */
  limit: number;
  parent: Options;
}
`,
    'src/results.ts': `
/** Success. */
export type Success = string;
/** BAD-jsdoc */
export type Failure = string;
`,
    'src/base.ts': `
/** Base. */
export default class {
  /** Closes. */
  close() {}
}
`,
    'src/lazy.ts': `
/** Lazy. */
export interface Lazy {}
`,
    'src/hidden.ts': `
/** BAD-jsdoc */
export interface Hidden {}
`,
  });
});

test('follows side-effect imports to augmentations, but not to other exports', () => {
  check({
    'src/index.ts': `import './extend';\nimport { helper } from './helper';\nhelper();`,
    'src/extend.ts': `
export type * from './types';
/** BAD-jsdoc */
export const extend = 1;
`,
    'src/types.ts': `
import type { Style } from './style';
/** Matchers. */
export interface Matchers<R> {
  /** Checks the style. */
  toHaveStyle(style: Style): R;
}
/** BAD-jsdoc */
export interface Unused {}
declare global {
  /** Global matchers. */
  interface GlobalMatchers<R> extends Matchers<R> {}
}
`,
    'src/style.ts': `
/** Style. */
export interface Style {}
`,
    'src/helper.ts': `
/** BAD-jsdoc */
export const helper = () => {};
`,
  });
});

test('warns that JSDoc reports can be wrong when a re-export is not found', () => {
  check({
    'src/index.ts': `export * from 'missing/sub';\nexport * from 'node:path';`,
    'src/a.ts': `/** BAD-unresolved */\nexport const a = 1;`,
  });
});

test('does not warn about a re-export of a package that `entries` includes', () => {
  const files = {
    'a/package.json': `{ "name": "@x/a" }`,
    'a/src/index.ts': `export * from '@x/b';`,
    'b/package.json': `{ "name": "@x/b" }`,
    'b/src/index.ts': `/** Doc. */\nexport const b = 1;`,
    'b/src/internal.ts': `/** BAD-jsdoc */\nexport const internal = 1;`,
  };
  const entries = ['*/src/index.ts'];
  assert.deepEqual(summarize(lint(files, { entries })), expectedProblems(files));
});

test('does not warn about an import of a type that is not found', () => {
  check({
    'src/index.ts': `import type { M } from 'missing';\nexport const m = (value: M) => value;`,
    'src/a.ts': `/** BAD-jsdoc */\nexport const a = 1;`,
  });
});

test('follows a side-effect import of a file that also has a used type', () => {
  check({
    'src/index.ts': `
import './extend';
import type { X } from './extend';
export const x = (value: X) => value;
`,
    'src/extend.ts': `export type { M } from './types';\nexport interface X {}`,
    'src/types.ts': `
export interface M {}
declare global {
  /** Doc. */
  interface GlobalM {}
}
`,
  });
});

test('warns about a subpath of a package that `entries` includes', () => {
  const files = {
    'a/package.json': `{ "name": "@x/a" }`,
    'a/src/index.ts': `export * from '@x/b/extra';`,
    'b/package.json': `{ "name": "@x/b" }`,
    'b/src/index.ts': `export const b = 1;`,
    'b/src/extra.ts': `/** BAD-unresolved */\nexport const extra = 1;`,
  };
  const entries = ['*/src/index.ts'];
  assert.deepEqual(summarize(lint(files, { entries })), expectedProblems(files));
});

test('does not treat types in JSX and template literals as public', () => {
  check(
    {
      'src/index.tsx': `
import type { Row } from './row';
export const App = () => <List render={(row: Row) => row.id} />;
export const text = () => \`\${(row: Row) => row.id}\`;
`,
      'src/row.ts': `/** BAD-jsdoc */\nexport interface Row {}`,
    },
    { entries: ['src/index.tsx'] },
  );
});

test('permits JSDoc on each export of a module type', () => {
  check({
    'src/index.ts': `export type Module = typeof import('./module');`,
    'src/module.ts': `
/** Doc. */
export const a = 1;
/** Doc. */
export default function run() {}
`,
  });
});

test('does not warn about an installed package that has only types or CommonJS', () => {
  check({
    'node_modules/@types/estree/index.d.ts': `export interface Node {}`,
    'node_modules/@types/x__y/index.d.ts': `export interface Y {}`,
    'node_modules/legacy/package.json': `{ "name": "legacy", "exports": { "require": "./i.js" } }`,
    'src/index.ts': `
export type { Node } from 'estree';
export type { Y } from '@x/y';
export * from 'legacy';
`,
    'src/a.ts': `/** BAD-jsdoc */\nexport const a = 1;`,
  });
});

test('permits only the used member of a namespace re-export', () => {
  check({
    'src/index.ts': `
import type { ns, more } from './barrel';
export const x = (o: ns.O, p: ns.P, q: more.deep.Q) => 1;
`,
    'src/barrel.ts': `
import * as more from './more';
export * as ns from './o';
export { more };
`,
    'src/more.ts': `export * as deep from './deep';`,
    'src/deep.ts': `
/** Q. */
export interface Q {}
/** BAD-jsdoc */
export interface Unused {}
`,
    'src/o.ts': `
/** O. */
export interface O {}
/** P. */
export interface P {}
/** BAD-jsdoc */
export interface Unused {}
`,
  });
});

test('follows `export *` of an internal barrel only to the used type', () => {
  check({
    'src/index.ts': `
import type { O, Own } from './barrel';
export const x = (o: O, own: Own) => 1;
`,
    'src/barrel.ts': `
export * from './nested';
export * from './z';
export * from 'missing';
/** Own. */
export interface Own {}
`,
    'src/nested.ts': `export * from './o';\nexport * from './nested';`,
    'src/o.ts': `/** O. */\nexport interface O {}`,
    'src/z.ts': `
export const z = 1;
declare global {
  /** BAD-jsdoc */
  interface Z {}
}
`,
  });
});

test('permits JSDoc on the direct properties of a public object only', () => {
  check({
    'src/index.ts': `
import { defineConfig } from './internal';
export const api = {
  /** Value. */
  a: 1,
  /** Shorthand. */
  defineConfig,
  /** Method. */
  get(/** Key. */ key: string, options: Options) {
    /** BAD-jsdoc */
    return { /** BAD-jsdoc */ key };
  },
  /** Arrow. */
  create: () => ({ /** BAD-jsdoc */ a: 1 }),
  /** Accessor. */
  get size() { return 1; },
  /** Nested object. */
  nested: {
    /** BAD-jsdoc */
    b: 1,
  },
  /** BAD-jsdoc */
  ...{ /** BAD-jsdoc */ c: 1 },
  list: [{ /** BAD-jsdoc */ d: 1 }],
};
/** Options of a public method. */
interface Options {}
export const wrapped = ({ /** Wrapped. */ a: 1 } as const) satisfies object;
export namespace N {
  export const inner = { /** In a namespace. */ a: 1 };
}
const listed = { /** Exported below. */ a: 1 };
export { listed };
export const config = defineConfig({ /** BAD-jsdoc */ a: 1 });
export const { x } = { /** BAD-jsdoc */ x: 1 };
export const { /** BAD-jsdoc */ y } = { y: 1 };
export function f({ /** BAD-jsdoc */ a } = { a: 1 }) {}
export function g({ a } = { /** BAD-jsdoc */ a: 1 }) {}
const local = { /** BAD-jsdoc */ a: 1 };
export default { /** Default. */ a: 1 } satisfies object;
`,
    'src/internal.ts': `export const defineConfig = (value: object) => value;
export const internal = { /** BAD-jsdoc */ a: 1 };`,
  });
  check({ 'src/index.ts': `const a = 1;\nexport = { /** Assigned. */ a };` });
});

test('permits JSDoc on values that the public API uses through `typeof`', () => {
  check({
    'src/index.ts': `
import { limits, type Mode } from './limits';
import * as space from './space';

/** Defaults. */
const defaults = {
  /** Retry. */
  retry: 1,
};
export type Defaults = typeof defaults;

/** Modes. */
const modes = ['a', 'b'] as const;
export type AnyMode = (typeof modes)[number];

/** Creates a store. */
function createStore(options: StoreOptions) {
  /** BAD-jsdoc */
  const local: typeof internal = 1;
  return local;
}
/** Store options. */
interface StoreOptions {}
export type Store = ReturnType<typeof createStore>;

/** Base. */
class Base {}
export const make = (base: typeof Base) => base;

/** BAD-jsdoc */
interface Shared {}
/** Value with the name of a type. */
const Shared = 1;
export type SharedValue = typeof Shared;

/** Member. */
const tree = { leaf: 1 };
export type Leaf = typeof tree.leaf;

export type Outside = [typeof limits, typeof space.used, Mode];

export class Client {
  private hidden?: typeof internal;
}
/** BAD-jsdoc */
const internal = 1;
`,
    'src/limits.ts': `
/** Limits. */
export const limits = {
  /** Maximum. */
  max: 1,
};
/** Mode. */
export type Mode = typeof mode;
/** Internal value of a public type. */
const mode = 'a';
/** BAD-jsdoc */
export const unused = 1;
`,
    'src/space.ts': `
/** Used. */
export const used = 1;
/** BAD-jsdoc */
export const unused = 1;
`,
  });
});

test('does not permit JSDoc on a private variable that shares a public declaration', () => {
  check({
    'src/index.ts': `
import type { Hidden } from './hidden';
import { listed } from './listed';
export { listed };

const a = 1,
  /** BAD-jsdoc */
  b = 2;
export type A = typeof a;

/** Doc. */
const c: Hidden = 1,
  /** Doc. */
  d = 2;
export const e = (value: typeof d) => value;

const
  /** BAD-jsdoc */
  f: Internal = 1,
  g = {
    /** Doc. */
    two: 2,
  },
  h: typeof i = 3,
  /** Doc. */
  i: Used = 4;
export { g, h };

/** Doc. */
interface Used {}
/** BAD-jsdoc */
interface Internal {}
`,
    'src/hidden.ts': `
/** BAD-jsdoc */
export interface Hidden {}
`,
    'src/listed.ts': `
export const listed = 1,
  /** BAD-jsdoc */
  other: Other = 2;
/** BAD-jsdoc */
export interface Other {}
`,
  });
});

test('permits JSDoc on an internal default export that a public type of the same file uses', () => {
  check({
    'src/index.ts': `
export type { Store } from './store';
export type { Parent } from './parent';
export type { Other } from './other';
`,
    'src/store.ts': `
/** Creates a store. */
export default function createStore() {}
export type Store = ReturnType<typeof createStore>;
`,
    'src/parent.ts': `
/** Base. */
export default class Base {
  /** Closes. */
  close() {}
}
export type Parent = Base;
`,
    'src/other.ts': `
/** BAD-jsdoc */
export default function unused() {}
export type Other = 1;
`,
  });
});
