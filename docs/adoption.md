# Adopt the rule in an existing project

You do not have to repair all old comments before you start. Turn on the rule for new code, then clean the old comments in small pull requests.

## Start

1. **Set the options.** Turn on the rule as an `error`, as in the [setup](../README.md#setup), and run `npx oxlint`. If a report says `Cannot check JSDoc`, set [`entries`](../README.md#entries) or [`jsdoc`](../README.md#jsdoc) before step 2. This report hides the other JSDoc reports of the file, so they would appear later as new problems.
2. **Record a baseline.** Run `npx oxlint --suppress-all`, and commit `oxlint-suppressions.json`. Lint then fails only when a file gets more reports. This command hides the reports of all rules, so repair the other rules first. If you have only a few comments, repair them now and skip the baseline.
3. **Add the [instructions](#what-to-do-with-each-comment) for your agents.** Without them, an agent can delete a useful fact only to pass lint.
4. **Clean the old comments,** [one folder for each pull request](#clean-old-comments). Start with the code that you change most often.

The baseline has two limits. It contains only counts, so lint does not see a new comment that replaces an old one in the same file. Its commands work in Oxlint 1.99, but [are not stable yet](https://github.com/oxc-project/oxc/issues/28275). The alternative is to turn on the rule for one folder at a time with `overrides`.

## What to do with each comment

These steps are for people and agents. Copy them to `AGENTS.md` or `CLAUDE.md`:

```md
## Comments

The lint rule `no-excuses/no-comments` reports most comments. Do not delete a comment only to pass lint. Use the first step that fits:

1. **Noise:** it repeats the code, or is stale. Delete it.
2. **Excuse:** it excuses a hack, or is a `TODO`. Do the work if it is part of your task. Else file an issue, then delete the comment. If you cannot file an issue, list it in the pull request description.
3. **Description:** it says what the code is. Use a better name, a smaller function or a type.
4. **Behavior:** it says how our code must behave. Add a test, then delete the comment.
5. **External fact:** it is a fact from outside our code, and a test cannot show it. Write `// External fact: <text>`, and say what breaks if a person ignores it. For the source of copied code or a value, write `// Ref: <url>`.
6. **Decision:** it explains our own choice. Refer to the issue, pull request or decision record that has the decision, such as `// Ref: #12` or `// Ref: ADR-0042`. If you cannot find one, ask. Do not invent a reference.

- If a useful comment already has a reference, put the reference first: `// Safari drops the event (#12)` becomes `// Ref: #12 Safari drops the event`.
- Do not move the text to a long name, to JSDoc or to a disable comment.
- Do not export an item only to keep its JSDoc.
- Do not run `oxlint --suppress-all`, although Oxlint suggests it. It hides new comments.
- In the pull request description, list each fact that you removed from a comment, and where it is now.
```

A test is better than a template, because it fails when a person breaks the code:

```ts
// Before: the dashboard reads this key, do not rename it
return { meanDuration };

// After, in the test file
test('the report has the key that the dashboard reads', () => {
  expect(createReport([10, 20])).toHaveProperty('meanDuration', 15);
});
```

Use a template if a test cannot show the fact:

```ts
// External fact: setTimeout runs almost immediately if the delay does not fit in 32 bits.
const MAX_DELAY_MS = 2_147_483_647;
```

For most decisions, a reference to an issue or pull request is sufficient. If your team keeps decision records (ADRs), use one for a decision that affects more than one part of the code.

## Clean old comments

Give an agent one folder at a time. It first lists the comments, so that you can correct a decision before it changes the code:

```text
Clean the old comments in src/cart. Follow the "Comments" section of AGENTS.md.

1. Remove the `no-excuses/no-comments` entries of this folder from oxlint-suppressions.json, then run `npx oxlint`.
2. Do not edit the code yet. Show me a table of the reported comments: the location, the label of the step that fits, and what you will do. Wait for my approval.
3. Repair the reports. Do not change behavior.
4. Run `npx oxlint --prune-suppressions`, lint and the tests.
```

In the review, check these points:

- **Lost facts:** is each important fact from a deleted comment now in a name, a type, a test or a template?
- **Missing tests:** can a test replace a new `External fact:`? In a small trial, agents wrote fewer tests when templates were available.
- **False templates:** is each fact really from outside the code? Does each `Ref:` exist, and does it support the comment? Lint checks only the form.
- **Larger baseline:** a higher count in `oxlint-suppressions.json` hides a new comment. Accept it only if old code moved to another file, or if a plugin update reports more comments.
