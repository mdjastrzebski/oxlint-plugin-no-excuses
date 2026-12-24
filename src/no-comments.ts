import fs from 'node:fs';
import path from 'node:path';
import type { Comment, Context, ESTree, Rule } from '@oxlint/plugins';
import { groupComments, isJsDoc, judgeException, type CommentGroup } from './exceptions.ts';
import { DEFAULT_EXPORT, EVERY_NAMED_EXPORT } from './export-graph.ts';
import { optionsSchema, resolveOptions, type NoCommentsOptions } from './options.ts';
import { findPublicExports } from './public-exports.ts';
import { findPermittedJsDoc } from './permitted-jsdoc.ts';

export const noComments: Rule = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Ban comments, except JSDoc on the public API' },
    messages: {
      comment:
        'Comment not allowed. Make the code clear without it: rename, extract a function, add a type or add a test. Do not move this text to JSDoc.',
      jsdoc:
        'JSDoc not allowed here: this item is not part of the public API. Make the name and the types clear. Do not export the item only to keep this text.',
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

  const rejected: { group: CommentGroup; messageId: 'comment' | 'reason' }[] = [];
  const rejectedJsDoc: Comment[] = [];
  for (const group of groupComments(comments, context.sourceCode.text)) {
    const verdict = judgeException(group, { allow: options.allow, codeStart, isJavaScript });
    if (verdict === 'permitted') continue;
    if (verdict === 'comment' && isJsDoc(group[0])) rejectedJsDoc.push(group[0]);
    else rejected.push({ group, messageId: verdict === 'reason' ? 'reason' : 'comment' });
  }

  for (const { group, messageId } of rejected) report(context, group, messageId);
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
    for (const comment of candidates) report(context, [comment], 'comment');
    return;
  }

  let exportedNames: ReadonlySet<string> | undefined;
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
  }

  const isDeclarationFile = /\.d\.[cm]?ts$/.test(context.filename);
  const permitted = exportedNames
    ? findPermittedJsDoc(context.sourceCode, program, exportedNames, candidates, isDeclarationFile)
    : new Set<number>();
  for (const comment of candidates) {
    if (!permitted.has(comment.range[0])) report(context, [comment], 'jsdoc');
  }
}

function realPathOf(filename: string): string {
  const file = path.resolve(filename);
  return fs.existsSync(file) ? fs.realpathSync(file) : file;
}

function report(context: Context, group: CommentGroup, messageId: string): void {
  const last = group.at(-1) ?? group[0];
  context.report({ loc: { start: group[0].loc.start, end: last.loc.end }, messageId });
}
