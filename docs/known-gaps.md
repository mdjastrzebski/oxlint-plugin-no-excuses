# Known gaps

This list is for maintenance. It contains behavior that is wrong, incomplete or not proven. The behavior was checked on 2026-12-24 with Oxlint 1.99.0.

- **False report:** the rule reports a comment that it should permit.
- **Missed comment:** the rule permits a comment that it should report.

When you close a gap, add a test, remove the entry here, and update the limits in the [README](../README.md#limits).

## False reports

### Inferred types and mixins

```ts
/** Reported. */
interface Result {}
export const load = () => ({}) as Result;

/** Reported. */
class Base {}
export class Client extends mix(Base) {}
```

- **Cause:** the plugin uses syntax only. It has no type information.
- **Possible fix:** inferred types need the TypeScript API, which is slower.

### Built packages of a monorepo

If an entrypoint re-exports a workspace package, and the `exports` of that package point to build output, JSDoc in its source files is reported.

- **Cause:** the import resolves to a file such as `lib/index.d.ts`, not to `src/index.ts`. If the package is not built, the report names the import. If it is built, there is no such message.
- **Workaround:** add the source entrypoint of the package to `entries`.
- **Related:** a type import that the plugin cannot find gives no message, because packages with types only, such as `estree`, often do not resolve.

### Nested objects and call arguments

```ts
export const theme = {
  /** Permitted. */
  colors: {
    /** Reported. */
    primary: 'blue',
  },
};
export default defineConfig({
  /** Reported. */
  name: 'app',
});
```

- **Cause:** `exportedObjectOf` in `src/public-statements.ts` permits only the direct properties of an exported object. `isImplementation` treats all other object expressions as implementation.
- **Call arguments:** without type information, the plugin cannot know if a call returns its argument.
- **Possible fix for nested objects:** permit object expressions that are the value of a permitted property. First check in real projects that this does not permit too many comments.

### JavaScript that is compiled from JavaScript

If `main` is `lib/index.js`, and Babel makes this file from `src/index.js`, JSDoc in `src` is reported without the advice to set `entries`.

- **Cause:** `isBuildOutput` in `src/entry-files.ts` knows build output only by the folders `dist`, `build` and `out`, or by a declaration file. Many JavaScript libraries have their source in `lib`, so this folder name is not sufficient.
- **Workaround:** set `entries`.

### CommonJS

JSDoc on items in `module.exports` is reported. `export =` works.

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

### Disable comments that also disable this rule

```ts
/* eslint-disable */
// Not reported, and the missing reason is also not reported.
```

- **Effect:** `eslint-disable` or `oxlint-disable` without a rule name, or with `no-excuses/no-comments`, hides the reports of this rule. The same applies to one line, with `eslint-disable-line`.
- **Cause:** Oxlint removes the reports. The plugin cannot prevent this.

### Comments in empty blocks

`catch { /* anything */ }` passes. The rule checks that the block is empty, not that the comment gives a useful reason.

- **Why it stays:** `no-empty` reports the block without the comment, so an author cannot satisfy both rules.

### Templates on excuses

`// External fact: this is simpler` passes. The rule checks the form of the comment, not that the fact is true or external. The same applies to the URL in `Ref: <url>`.

- **Why it stays:** a rule cannot tell a useful constraint from an excuse. The template makes the claim easy to find and to reject in a review.

### Weak reasons and license words

- `// @ts-expect-error because` passes. The rule checks that a reason is present, not that it is useful.
- A comment before the first statement passes if it contains a word such as `copyright`, also if it is not a license.

### Text next to a JavaScript type

In a JavaScript file, a JSDoc block with `@type`, `@satisfies`, `@typedef` or `@import` is permitted, together with its description.

- **Cause:** a tool reads the type, so the rule must not ask the author to delete the block. The rule does not check the description.

### Text in public JSDoc

The rule does not check the text of permitted JSDoc. An agent can repeat the name or hide a workaround note there. This needs a review by a person or an agent.

### Type names that a type parameter hides

```ts
/** Permitted, but `identity` does not use this type. */
interface T {}
export function identity<T>(value: T) {}
```

- **Cause:** `findPublicStatements` compares names and ignores scopes. The same applies to `typeof value` if a parameter hides the `value` of the file.

## Maintenance risks

- **Directive list:** `DIRECTIVES` in `src/exceptions.ts` is a manual list. A new tool can need a new pattern. If a pattern is missing, an agent can remove a comment that a build needs. Add a pattern only if a tool reads the comment, the tool behaves differently without it, and a real project uses it. Add a test for each pattern.
- **Reference list:** `LINKS` in the same file has the same problem for new issue trackers.
- **Alpha API:** Oxlint JS plugins are in alpha. Run the tests for each new Oxlint version.
- **Editors:** the plugin checks for changed files at most one time every 2 seconds (`RECHECK_AFTER_MS` in `src/public-exports.ts`) and reads only saved files. An editor can show old results for a short time.

## Not proven

- **Better code:** we do not know if agents improve the code or only delete comments. Give agents the same tasks with and without the plugin, and compare:
  - how clear the code is;
  - important information that is lost;
  - unnecessary abstractions that only satisfy the rule;
  - invented references and misuse of JSDoc;
  - the time that a review needs.
- **Options:** do not add more options or default templates before this trial.
