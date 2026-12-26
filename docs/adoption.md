# Adopt the rule in an existing project

A project with many comments gets many reports at first. You do not have to repair them before you start. Turn on the rule for new code, then clean the old comments in small pull requests.

## Start

1. **Set the options first.** Turn on the rule as an `error`, as in the [setup](../README.md#setup), and run `npx oxlint`. If a report says `Cannot check JSDoc`, set [`entries`](../README.md#entries) or [`jsdoc`](../README.md#jsdoc). Do this before step 2: this report replaces all JSDoc reports of the file, so they would appear later as new problems.
2. **Record the old reports in a baseline.** Run `npx oxlint --suppress-all`, and commit `oxlint-suppressions.json`. Lint then passes, and fails when a file gets more reports. The command records the reports of all rules with the severity `error`, so repair the reports of other rules first. See the [limits of the baseline](#limits-of-the-baseline).
3. **Give your agents instructions.** Copy the [text below](#instructions-for-agents). Without it, an agent can delete a useful fact only to pass lint.
4. **Clean the old comments.** Make one pull request for each folder, and do not mix it with other changes. Start with the code that you change most often. You can stop when a repair costs more than it gives.

If you have only a few reports, repair them immediately. You then need no baseline.

## What to do with each comment

First ask: if the names, types, structure and tests were as good as possible, would a reader still need this comment? Usually the answer is no.

| The comment                                               | What to do                                                                                                                                                                |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repeats the code, or is a section title                   | **Delete** it.                                                                                                                                                            |
| Is stale: old code, or text about code that changed       | **Delete** it.                                                                                                                                                            |
| Excuses a hack, such as "hacky, but works"                | Repair the hack, or file an **issue** for it. Then delete the comment.                                                                                                    |
| Says what a value or a block of code is                   | **Rename**, extract a function, or add a type.                                                                                                                            |
| Says how the code must behave, or what must not change    | Add a **test**, then delete the comment.                                                                                                                                  |
| Gives a limit or a bug of a platform, a tool or a library | Use the **template** `External fact: <text>`.                                                                                                                             |
| Gives the source of copied code, an algorithm or a value  | Use the **template** `Ref: <url>`.                                                                                                                                        |
| Explains your own design choice                           | Link the issue or pull request that has the decision. Move a large decision to a [decision record](#decision-record). If the choice is not important, delete the comment. |
| Is a `TODO`                                               | Do it, link an issue, or delete it.                                                                                                                                       |
| Suppresses a check, without a reason                      | Repair the cause, or add the reason.                                                                                                                                      |
| Is JSDoc on an internal item                              | Use the row above that fits its text. Do not export the item only to keep the JSDoc.                                                                                      |

The categories for excuses, stale comments and decision records come from [a prompt by Matt Pocock](https://x.com/mattpocockuk/status/2123798388227403983) ([@mattpocock](https://github.com/mattpocock)). The idea to classify all comments before you change them is also his.

### Rename

```ts
// Before: the first render includes the mount, so skip it
const rest = durations.slice(1);

// After
const [mountDuration, ...updateDurations] = durations;
```

A name says what a thing is. Do not put a full explanation in it, as in `MIN_ITERATIONS_FOR_SLOW_CLOCK_ON_OLD_DEVICES`. Use a test or a template for that.

### Test

```ts
// Before: the dashboard reads this key, do not rename it
return { meanDuration };

// After, in the test file
test('the report has the key that the dashboard reads', () => {
  expect(createReport([10, 20])).toHaveProperty('meanDuration', 15);
});
```

A test fails when a person breaks the code. A comment does not. Thus, use a template only if a test cannot show the fact.

### Template

```ts
// Before: do not increase this!
const MAX_DELAY_MS = 2_147_483_647;

// After
// External fact: setTimeout runs almost immediately if the delay does not fit in 32 bits.
const MAX_DELAY_MS = 2_147_483_647;
```

Say what breaks if a person ignores the fact. Do not use a template for your own choice, such as `External fact: this is simpler`. The rule cannot find this mistake.

### Decision record

If your team keeps architecture decision records (ADRs), move a large decision there, and delete the comment. If the code needs a pointer to the record, add a template for it, because the rule does not know ADR links:

```jsonc
"templates": ["External fact: <text>", "Ref: <url>", "Decision: <text>"]
```

```ts
// Decision: docs/adr/0012-keep-insertion-order.md
const itemsById = new Map<string, Item>();
```

## Instructions for agents

Add this to `AGENTS.md` or `CLAUDE.md`. If you changed `templates`, use your own templates in step 5. In step 6, name your `Decision:` template, or remove the words about decision records if you do not keep them.

```md
## Comments

The lint rule `no-excuses/no-comments` reports most comments. Do not delete a comment only to pass lint. For each reported comment, use the first step that fits:

1. It repeats the code, or is stale: delete it.
2. It excuses a hack: repair the hack if this is part of your task. Else file an issue that describes the hack, then delete the comment. If you cannot file an issue, list the hack in the pull request description.
3. It says what a value or a block of code is: use a better name, a smaller function or a type.
4. It says how our code must behave: add a test, then delete the comment.
5. It is a fact from outside our code, and a test cannot show it: write `// External fact: <text>`, and say what breaks if a person ignores it. For the source of copied code or a value, write `// Ref: <url>`.
6. It explains our own choice: link the issue, pull request or decision record that has the decision. If you cannot find one, ask. Do not invent a link.

- Do not move the text to a long name, to JSDoc or to a disable comment.
- Do not export an item only to keep its JSDoc.
- Do not run `oxlint --suppress-all`, although Oxlint suggests it. It hides new comments.
- In the pull request description, list each fact that you removed from a comment, and where it is now.
```

To clean old comments, give an agent one folder at a time. The agent first lists all comments, so that you can find a wrong decision before it changes the code:

```text
Clean the old comments in src/cart. Follow the "Comments" section of AGENTS.md.

1. Remove the `no-excuses/no-comments` entries of this folder from oxlint-suppressions.json, then run `npx oxlint`.
2. Do not edit the code yet. Show me a table of the reported comments: the location, the step of the "Comments" section that fits, and what you will do. Mark each comment that contains a fact. Wait for my approval.
3. Repair the reports. Do not change behavior: file an issue for each hack.
4. Run `npx oxlint --prune-suppressions`, lint and the tests.
```

## What to review

- **Lost facts:** read the deleted comments in the diff. Is each important fact now in a name, a type, a test or a template?
- **Hidden hacks:** does each deleted excuse have a repair or an issue?
- **Missing tests:** in a small trial, agents lost no facts when templates were available, but they wrote fewer tests. For each new `External fact:`, ask if a test can replace it.
- **False templates:** search the diff for `External fact:` and `Ref:`, and use the [review questions](../README.md#allow) in the README.
- **Larger baseline:** if a count in `oxlint-suppressions.json` increases, a new comment is hidden. Accept this only if old code moved to another file.

## Limits of the baseline

- After you repair an old report, lint fails until you run `npx oxlint --prune-suppressions`.
- The baseline contains only the number of reports for each file. Lint does not see a new comment that replaces an old one in the same file.
- Reports with the severity `warn` are not recorded.
- The baseline commands work in Oxlint 1.99, but [they are not stable or documented yet](https://github.com/oxc-project/oxc/issues/28275).

If you do not want a baseline, turn on the rule for one folder at a time with `overrides`.
