# oxlint-plugin-no-excuses

An [Oxlint](https://oxc.rs/docs/guide/usage/linter) plugin that bans code comments, except JSDoc on your public API.

Agents (and humans) use comments to excuse unclear code. This plugin makes them improve the code instead: rename, extract a function, add a type or add a test. JSDoc on the public API stays, because it helps the people and agents that use the API.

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
```

## Setup

The package is not on npm yet. It needs Node.js 22.18 or later, and is tested with Oxlint 1.99.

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
        "links": true,
      },
    },
  ],
}
```

### `entries`

The public entrypoints, as paths or globs relative to the working directory. In a monorepo, use a glob such as `packages/*/src/index.ts`.

Without this option, the plugin reads `exports` (or `main`) of the nearest `package.json` with a name. If it finds no source files there, it reports a problem and does not guess.

### `jsdoc`

Where JSDoc is permitted:

- `public`: on items that the entrypoints export, directly or through re-exports.
- `exported`: on each `export`.
- `all`: everywhere.
- `none`: nowhere.

For `public` and `exported`, JSDoc is also permitted on these parts of a permitted item:

- Members of classes, interfaces, object types, enums and namespaces. `private` and `#private` members are not included.
- Types in function signatures.
- A `@module` or `@packageDocumentation` block at the top of an entrypoint.

### `allow`

Comments that are permitted although they are not JSDoc:

- `licenses`: license headers before the first statement.
- `directives`: comments for tools, such as `@ts-expect-error` or `eslint-disable`. The values are `true`, `false` and `with-reason`. Comments that suppress a check need a reason, such as `@ts-expect-error`, `eslint-disable` and coverage markers. Other comments that tools read need no reason, such as `@__PURE__`, `webpackChunkName`, `@vite-ignore`, `/// <reference>`, `@jsx`, `prettier-ignore` and source map links. In JavaScript files, this includes JSDoc with `@type`, `@satisfies`, `@typedef` or `@import`.
- `links`: comments with a link to an issue, a pull request or an RFC, such as `https://github.com/o/r/issues/12`, `o/r#12`, `Fixes #12`, `(#12)` or `RFC 9110`. Consecutive `//` lines are one comment, so one link permits all of them.

### Tests, generated files and slow adoption

Use the Oxlint configuration: `overrides`, `ignorePatterns` or the severity `warn`.

## Limits

- **Types that are not exported:** if a public function uses a type that no entrypoint exports, JSDoc on that type is reported. Export the type from the entrypoint. Inferred return types have the same limit.
- **Object literals:** JSDoc on the properties of a public object is reported. Use an interface.
- **CommonJS:** the plugin does not read `module.exports`. It does read `export =`.
- **Editors:** the plugin reads other files from the disk, at most one time every 2 seconds. Save a file to see the effect of a changed export.
- **No autofix:** the code must be repaired, not only the comment deleted.

## How it works

The plugin parses the entrypoints with `oxc-parser` and follows the re-exports with `oxc-resolver`. It does not use TypeScript at runtime, so it stays fast.

Full Oxlint runs with only this rule, compared with a JS plugin that only reads the comments (median of 5 runs, 4 CPU cores):

| Library          | Minimal JS plugin | This plugin |
| ---------------- | ----------------- | ----------- |
| zustand          | 0.11 s            | 0.13 s      |
| vue runtime-core | 0.15 s            | 0.22 s      |
| hono             | 0.18 s            | 0.23 s      |
| valibot          | 0.19 s            | 0.29 s      |
| date-fns         | 0.23 s            | 0.29 s      |
| zod              | 0.23 s            | 0.33 s      |
| effect           | 0.70 s            | 1.16 s      |

## Development

```sh
pnpm install
pnpm test
pnpm typecheck
pnpm lint
pnpm format
```

`pnpm lint` runs this plugin on its own code.

## License

[MIT](LICENSE)
