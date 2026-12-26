# oxlint-plugin-no-excuses

**No excuses for sloppy code.**

An [Oxlint](https://oxc.rs/docs/guide/usage/linter) plugin that bans code comments, except JSDoc on your public API and short, marked facts from outside your code.

Agents (and humans) use comments to excuse unclear code. This plugin reports the comment and asks for a better name, a smaller function, a type or a test instead. JSDoc on your public API stays, because people and agents need it to use the API.

The plugin finds comments. It cannot check that the new code is better, or that no important information is lost. Review that part of each change.

```ts
// src/index.ts is the entrypoint
export { createClient } from './client';
```

```ts
/** Creates a client. Throws if the URL is invalid. */ // ✅ public API
export function createClient() {
  // retry because the server is slow                     ❌ comment in code
}

/** Parses the URL. */ //                                  ❌ exported, but internal
export function parseUrl() {}

// External fact: Safari drops the first frame after resume. ✅ fact from outside the code
const FIRST_FRAME = 2;
```

## Setup

```sh
npm install --save-dev oxlint oxlint-plugin-no-excuses
```

The plugin needs Node.js 22.18 or later, and is tested with Oxlint 1.99. Oxlint JS plugins are in alpha, so a new Oxlint version can break the plugin.

```jsonc
// .oxlintrc.json
{
  "jsPlugins": ["oxlint-plugin-no-excuses"],
  "rules": {
    "no-excuses/no-comments": "error",
  },
}
```

- **Library with `exports` that point to source files:** no options are necessary.
- **Library with `exports` that point to build output, such as `dist`:** set `entries`.
- **App with no public API:** set `jsdoc` to `exported` or `none`.

If your project already has many comments, follow the [adoption guide](docs/adoption.md).

## Options

These are the default values, except `entries`:

```jsonc
{
  "no-excuses/no-comments": [
    "error",
    {
      "entries": ["src/index.ts"],
      "jsdoc": "public",
      "allow": {
        "licenses": true,
        "directives": "with-reason",
        "templates": ["External fact: <text>", "Ref: <ref>"],
      },
    },
  ],
}
```

### `entries`

The public entrypoints, as paths or globs relative to the working directory. In a monorepo, use a glob such as `packages/*/src/index.ts`.

Without this option, the plugin reads `exports` (or `main`) of the nearest `package.json` with a name. If it finds no source files there, or finds only JavaScript for a TypeScript file, it reports a problem and does not guess.

### `jsdoc`

Where JSDoc is permitted:

- `public`: on items that the entrypoints export, directly or through re-exports.
- `exported`: on each `export`.
- `all`: everywhere.
- `none`: nowhere.

For `public` and `exported`, JSDoc is also permitted on these parts of a permitted item:

- Members of classes, interfaces, object types, enums and namespaces. `private` and `#private` members are not included.
- Direct properties of an exported object, such as `export const theme = { ... }`. Properties of nested objects and of objects in call arguments are not included.
- Parameters and types in function signatures.
- Types that a permitted item uses in its signature, its members, `extends` or `implements`, and values that it uses through `typeof`, also in other files. An export from an entrypoint is not necessary.
- `declare global` and `declare module 'x'` blocks in a file with public exports, or in a file that a public file loads with a side-effect import, such as `import './extend-expect'`.
- A `@module` or `@packageDocumentation` block at the top of an entrypoint.

### `allow`

Comments that are permitted although they are not JSDoc. Comments in an empty block, such as `catch { /* The cache is optional. */ }`, are always permitted, because the ESLint rule `no-empty` asks for it. Function bodies are not included.

- `licenses`: license headers before the first statement.
- `directives`: comments for tools, such as `@ts-expect-error` or `eslint-disable`. The values are `true`, `false` and `with-reason`. Comments that suppress a check need a reason, such as `@ts-expect-error`, `eslint-disable`, `fallow-ignore` and coverage markers. Put the reason in the same comment: a `//` line after a directive is a separate comment. An issue number or a URL is also a reason. Other comments that tools read need no reason, such as `@__PURE__`, `webpackChunkName`, `@vite-ignore`, `/// <reference>`, `@jsx`, `prettier-ignore` and source map links. With `false`, a directive is reported also if it has a reason. In JavaScript files, directives include JSDoc with `@type`, `@satisfies`, `@typedef` or `@import`. With `false`, these blocks follow the `jsdoc` option instead.
- `templates`: the templates that a comment can follow. The maximum is 4 lines, and JSDoc is not included. Consecutive `//` lines are one comment. These are the default templates:
  - `External fact: <text>` is for a limit or a bug of a platform, a tool or a library. Add a link to the source if there is one.
  - `Ref: <ref>` is for an issue, a specification, a decision, or the source of copied code or a value. For a link to code, use a link to a commit, because it does not change.

```ts
// External fact: Safari drops the first frame after resume.

// Ref: https://github.com/facebook/react-native/blob/<commit>/<file>

// Ref: #12 Remove this check after the fix.
```

A template must start with a literal prefix, such as `Ref:`, and contain one or more of these placeholders. All other characters must match exactly:

- `<text>`: a text with at least one word. A link alone is not sufficient.
- `<url>`: a text with an `http` or `https` link. Other words are optional.
- `<ref>`: a text that starts with a reference. Other words can follow. A reference is a URL, an issue or pull request such as `#12` or `o/r#12`, or a key in capital letters with a number, such as `ABC-12`, `ADR-0042` or `RFC 9110`.

To change the templates, set your own list. It replaces the default list, so include the templates that you want to keep. An empty list permits no templates.

```jsonc
"templates": ["External fact: <text>", "Ref: <ref>", "WORKAROUND(<text>): <text>"]
```

The rule checks only the form of a comment that follows a template. In a review, ask these questions:

- Is it a fact from outside the code, and not an excuse for our own choice? A design choice needs a `Ref:` to an issue, a pull request or a decision record.
- Is the comment still necessary if the names, types, structure and tests are as good as possible?
- What breaks if a person ignores it?

### Tests and generated files

Use the Oxlint configuration: `overrides`, `ignorePatterns` or the severity `warn`.

## Limits

These are the main limits. See [Known gaps](docs/known-gaps.md) for all of them, with causes and possible fixes.

- **Inferred types:** if a public item uses a type only through inference, and no entrypoint exports that type, JSDoc on the type is reported. Do not export a type only to keep its JSDoc. If its text is important, put it in the JSDoc of the public item.
- **Packages that are not installed or built:** the plugin cannot follow a re-export that it cannot find. The report then names the import. In a monorepo, install the dependencies, and add the source entrypoint of each package to `entries`.
- **Object literals:** JSDoc on the properties of a nested object or of a call argument, such as `defineConfig({ ... })`, is reported.
- **Disable comments:** `eslint-disable` without a rule name also hides the reports of this rule.
- **CommonJS:** the plugin does not read `module.exports`. It does read `export =`.
- **Editors:** the plugin reads other files from the disk, at most one time every 2 seconds. Save a file to see the effect of a changed export.
- **No autofix:** the code must be repaired, not only the comment deleted.

## How it works

The plugin parses the entrypoints with `oxc-parser` and follows the re-exports and the types that public items use with `oxc-resolver`. It does not use TypeScript at runtime, so it stays fast.

Full Oxlint runs with only this rule, compared with a JS plugin that only reads the comments (median of 5 runs, 4 CPU cores, test files not included):

| Library      | Minimal JS plugin | This plugin |
| ------------ | ----------------- | ----------- |
| RNTL         | 0.18 s            | 0.25 s      |
| zod          | 0.40 s            | 0.75 s      |
| effect       | 0.91 s            | 1.94 s      |
| agent-device | 1.37 s            | 2.67 s      |

RNTL is React Native Testing Library.

## Development

```sh
pnpm install
pnpm format
pnpm validate
```

`pnpm validate` runs all checks: format, lint, type check and tests. `pnpm lint` runs this plugin on its own code.

## Credits

- **Idea of the plugin:** Lauren Tan ([@poteto](https://github.com/poteto)). In her talk [All Code Is Slop (Except Mine)](https://www.youtube.com/watch?v=O_zcc6Xl12g&t=498s) (AI Engineer, 2026, from 8:18), she explains why her team decided to "ban 99% of comments": they go stale, people do not read them, nothing enforces them, and they let an agent justify the wrong solution.
- **Parts of the [adoption guide](docs/adoption.md):** Matt Pocock ([@mattpocock](https://github.com/mattpocock)). In [a prompt](https://x.com/mattpocockuk/status/2123798388227403983), he classifies comments first, files issues for excuses, and moves decisions to ADRs.

## License

[MIT](LICENSE)
