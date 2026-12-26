import fs from 'node:fs';
import path from 'node:path';
import type { Comment, Context, ESTree, Rule } from '@oxlint/plugins';
import {
  groupComments,
  isInEmptyBlock,
  isJsDoc,
  judgeException,
  type CommentGroup,
} from './exceptions.ts';
import { optionsSchema, resolveOptions, type NoCommentsOptions } from './options.ts';
import { findPublicExports } from './public-exports.ts';
import { findPermittedJsDoc } from './permitted-jsdoc.ts';
import { DEFAULT_EXPORT, EVERY_NAMED_EXPORT } from './public-statements.ts';

export const noComments: Rule = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Ban comments, except JSDoc on the public API' },
    messages: {
      comment:
        'Comment not allowed. Make the code clear without it: rename, extract a function, add a type or add a test. Do not move this text to JSDoc.{{prefixAdvice}}',
      prefix:
        'Comment with a prefix is not complete or too long. Permitted: {{prefixes}}. The maximum number of lines is {{maxPrefixedLines}}: move a longer text to the documentation.',
      jsdoc:
        'JSDoc not allowed here: this item is not part of the public API. Make the name and the types clear. Do not export the item only to keep this text.',
      unresolved:
        'JSDoc not allowed here: this item does not seem to be part of the public API. The result can be wrong, because the entrypoints re-export `{{specifier}}` and the plugin cannot find it. Install and build the dependencies, or correct the import, before you remove this JSDoc.',
      reason: 'Directive without a reason. Fix the cause, or add the reason to the directive.',
      entries: 'Cannot check JSDoc: {{problem}}',
    },
    schema: optionsSchema,
  },
  create: (context) => ({
    Program: (program) => checkProgram(context, program),
  }),
};

function checkProgram(context: Context, program: ESTree.Program): void {
  const comments = context.sourceCode
    .getAllComments()
    .filter((comment) => comment.type !== 'Shebang');
  if (comments.length === 0) return;

  const options = resolveOptions(context.options[0] as NoCommentsOptions | undefined);
  const codeStart = program.body[0]?.range[0] ?? Infinity;
  const isJavaScript = /\.[cm]?jsx?$/.test(context.filename);

  const rejected: { group: CommentGroup; messageId: 'comment' | 'reason' | 'prefix' }[] = [];
  const rejectedJsDoc: Comment[] = [];
  for (const group of groupComments(comments, context.sourceCode.text)) {
    const verdict = judgeException(group, {
      allow: options.allow,
      maxPrefixedLines: options.maxPrefixedLines,
      codeStart,
      isJavaScript,
    });
    if (verdict === 'permitted') continue;
    const isOrdinary = verdict === 'comment' || verdict === 'prefix';
    if (isOrdinary && isInEmptyBlock(context.sourceCode, group)) continue;
    if (verdict === 'comment' && isJsDoc(group[0])) rejectedJsDoc.push(group[0]);
    else rejected.push({ group, messageId: verdict === 'refused' ? 'comment' : verdict });
  }

  const prefixes = Object.entries(options.allow.prefixes)
    .map(([name, content]) => `\`${name}:\` with a ${content === 'url' ? 'URL' : 'text'}`)
    .join(', ');
  const prefixAdvice =
    prefixes &&
    ` Only if the code cannot show this fact, start a \`//\` comment with a prefix that is true for it: ${prefixes}.`;
  for (const { group, messageId } of rejected) {
    report(context, group, messageId, {
      prefixes,
      prefixAdvice,
      maxPrefixedLines: String(options.maxPrefixedLines),
    });
  }
  if (rejectedJsDoc.length > 0) checkJsDoc(context, program, rejectedJsDoc, options);
}

function checkJsDoc(
  context: Context,
  program: ESTree.Program,
  candidates: Comment[],
  options: ReturnType<typeof resolveOptions>,
): void {
  if (options.jsdoc === 'all') return;
  if (options.jsdoc === 'none') {
    for (const comment of candidates) report(context, [comment], 'comment', { prefixAdvice: '' });
    return;
  }

  let exportedNames: ReadonlySet<string> | undefined;
  let unresolvedReExport: string | undefined;
  if (options.jsdoc === 'exported') {
    exportedNames = new Set([EVERY_NAMED_EXPORT, DEFAULT_EXPORT]);
  } else {
    const file = realPathOf(context.filename);
    const result = findPublicExports(file, options.entries, context.cwd);
    if ('problem' in result) {
      context.report({
        loc: candidates[0]!.loc,
        messageId: 'entries',
        data: { problem: result.problem },
      });
      return;
    }
    exportedNames = result.publicExports.get(file);
    unresolvedReExport = result.unresolvedReExports[0];
  }

  const isDeclarationFile = /\.d\.[cm]?ts$/.test(context.filename);
  const permitted = exportedNames
    ? findPermittedJsDoc(context.sourceCode, program, exportedNames, candidates, isDeclarationFile)
    : new Set<number>();
  for (const comment of candidates) {
    if (permitted.has(comment.range[0])) continue;
    if (unresolvedReExport) {
      report(context, [comment], 'unresolved', { specifier: unresolvedReExport });
    } else report(context, [comment], 'jsdoc');
  }
}

function realPathOf(filename: string): string {
  const file = path.resolve(filename);
  return fs.existsSync(file) ? fs.realpathSync(file) : file;
}

function report(
  context: Context,
  group: CommentGroup,
  messageId: string,
  data?: Record<string, string>,
): void {
  const last = group.at(-1) ?? group[0];
  context.report({ loc: { start: group[0].loc.start, end: last.loc.end }, messageId, data });
}
