# Known gaps

This list is for maintenance. It contains behavior that is wrong, incomplete or not proven. The behavior was checked on 2026-12-24 with Oxlint 1.99.0.

- **False report:** the rule reports a comment that it should permit.
- **Missed comment:** the rule permits a comment that it should report.

When you close a gap, add a test, remove the entry here, and update the limits in the [README](../README.md#limits).

## False reports

### Types from other files

```ts
// src/index.ts
import type { Options } from './options';
export function connect(options: Options) {}

// src/options.ts
/** Reported, because no entrypoint exports `Options`. */
export interface Options {}
```

- **Cause:** the export graph follows exports only. It does not know which types a signature uses. `src/permitted-jsdoc.ts` finds used types, but only in the file that Oxlint checks.
- **Possible fix:** in `src/export-graph.ts`, collect the types that public signatures use, and visit their files. The graph must then read the syntax tree of each public file, not only its imports and exports. Measure the time on a large library, such as effect.

### Inferred types, `typeof` and mixins

```ts
/** Reported. */
interface Result {}
export const load = () => ({}) as Result;

/** Reported. */
const defaults = { retry: 1 };
export type Defaults = typeof defaults;

/** Reported. */
class Base {}
export class Client extends mix(Base) {}
```

- **Cause:** the plugin uses syntax only. It has no type information.
- **Possible fix:** `typeof` is easy: read `TSTypeQuery` in `usedTypeName`, and also permit values. Inferred types need the TypeScript API, which is slower.

### Object literals

JSDoc on the properties of a public object is reported. This includes the argument of a call, such as `export default defineConfig({ ... })`.

- **Cause:** `isImplementation` in `src/permitted-jsdoc.ts` treats object expressions as implementation.
- **Possible fix:** permit the direct properties of an exported object. Do not permit JSDoc in call arguments or function bodies.

### CommonJS

JSDoc on items in `module.exports` is reported. `export =` works.

### External constraints without a link

```ts
// Safari drops the first frame after resume.
```

- **Cause:** this is a decision, not an error. A rule cannot tell a useful constraint from an excuse, so it asks for an issue or RFC link. Links to other documents, such as MDN, are not sufficient.
- **Effect:** an agent can delete important information to make the rule pass.
- **Possible fix:** decide after the agent trial below.

## Missed comments

### A reference permits the full comment

```ts
// Increment the counter.
// This increases its value by one.
// See #123
count++;
```

- **Cause:** `judgeException` in `src/exceptions.ts` permits a group of `//` lines or a block comment if it contains one reference. It does not check that the reference exists. The same applies to JSDoc on internal items.
- **Why it stays:** real references are usually part of a sentence, such as `(see issue #117)` in ky. A strict form would reject these. In ky, React Native Testing Library, hono, zod and valibot, this exception permits 70 comments. We read 13, and none was plain narration. Code from agents can be different.
- **Possible fix:** require one form, for example `<reason> (<reference>)` on one line, or limit the number of lines.

### Weak reasons and license words

- `// @ts-expect-error because` passes. The rule checks that a reason is present, not that it is useful.
- A comment before the first statement passes if it contains a word such as `copyright`, also if it is not a license.

### Text in public JSDoc

The rule does not check the text of permitted JSDoc. An agent can repeat the name or hide a workaround note there. This needs a review by a person or an agent.

### Type names that a type parameter hides

```ts
/** Permitted, but `identity` does not use this type. */
interface T {}
export function identity<T>(value: T) {}
```

- **Cause:** `usedTypeName` compares names and ignores scopes.

## Maintenance risks

- **Directive list:** `DIRECTIVES` in `src/exceptions.ts` is a manual list. A new tool can need a new pattern. If a pattern is missing, an agent can remove a comment that a build needs.
- **Reference list:** `LINKS` in the same file has the same problem for new issue trackers.
- **Alpha API:** Oxlint JS plugins are in alpha. Run the tests for each new Oxlint version.
- **Editors:** the plugin checks for changed files at most one time every 2 seconds (`RECHECK_AFTER_MS` in `src/public-exports.ts`) and reads only saved files. An editor can show old results for a short time.
- **No CI:** the repository runs no checks automatically.

## Not proven

- **Better code:** we do not know if agents improve the code or only delete comments. Run a trial on changes that agents write. Measure if the code improves, and if important information stays.
- **Speed after support for used types:** hono, zod and valibot had no clear change (0.52 s to 0.52 s, 0.57 s to 0.61 s, 0.53 s to 0.52 s; median of 7 runs). The table in the README is older than this change, and effect was not measured again.
