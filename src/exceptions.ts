import type { Comment, ESTree, SourceCode } from '@oxlint/plugins';
import type { ResolvedOptions } from './options.ts';
import { hasUrl, judgeTemplates } from './templates.ts';

export type CommentGroup = [Comment, ...Comment[]];

interface JudgeContext {
  allow: ResolvedOptions['allow'];
  codeStart: number;
  isJavaScript: boolean;
}

export function isJsDoc(comment: Comment): boolean {
  return comment.type === 'Block' && comment.value.startsWith('*');
}

export function groupComments(comments: Comment[], text: string): CommentGroup[] {
  const groups: CommentGroup[] = [];
  let previous: Comment | undefined;
  for (const comment of comments) {
    if (previous && continuesLineComment(previous, comment, text)) groups.at(-1)!.push(comment);
    else groups.push([comment]);
    previous = comment;
  }
  return groups;
}

export function judgeException(
  group: CommentGroup,
  { allow, codeStart, isJavaScript }: JudgeContext,
): 'permitted' | 'comment' | 'refused' | 'reason' | 'template' {
  const text = group.map((comment) => comment.value).join('\n');
  const isHeader = group[0].range[0] < codeStart;

  const directive = findDirective(text, isJavaScript);
  if (directive) {
    if (allow.directives === false) {
      return directive.pattern === JAVASCRIPT_TYPES ? 'comment' : 'refused';
    }
    if (allow.directives === true || !directive.reason) return 'permitted';
    const hasReason = directive.reason.test(text) || hasUrl(text) || ISSUE.test(text);
    return hasReason ? 'permitted' : 'reason';
  }

  if (allow.licenses && isHeader && LICENSE.test(text)) return 'permitted';
  if (isJsDoc(group[0])) return 'comment';
  const verdict = judgeTemplates(group.flatMap(linesWithoutStars), allow.templates);
  if (verdict === 'match') return 'permitted';
  return verdict === 'mismatch' ? 'template' : 'comment';
}

export function isInEmptyBlock(sourceCode: SourceCode, group: CommentGroup): boolean {
  const end = (group.at(-1) ?? group[0]).range[1];
  const hasNoCodeAfter = /^\s*(?:\}|\/[/*])/.test(sourceCode.text.slice(end, end + 200));
  if (!hasNoCodeAfter) return false;
  const node = sourceCode.getNodeByRangeIndex(group[0].range[0]);
  return node?.type === 'BlockStatement' && node.body.length === 0 && !isFunction(node.parent);
}

function linesWithoutStars({ type, value }: Comment): string[] {
  const lines = value.split('\n');
  return type === 'Line'
    ? lines
    : lines.map((line, index) => (index === 0 ? line : line.replace(/^\s*\*/, '')));
}

function isFunction(node: ESTree.Node): boolean {
  return node.type.includes('Function');
}

function continuesLineComment(previous: Comment, comment: Comment, text: string): boolean {
  return (
    previous.type === 'Line' &&
    comment.type === 'Line' &&
    comment.loc.start.line === previous.loc.end.line + 1 &&
    text.slice(previous.range[1], comment.range[0]).trim() === '' &&
    !findDirective(previous.value, false) &&
    !findDirective(comment.value, false)
  );
}

interface Directive {
  pattern: RegExp;
  reason?: RegExp;
}

function findDirective(text: string, isJavaScript: boolean): Directive | undefined {
  if (isJavaScript && JAVASCRIPT_TYPES.test(text)) return { pattern: JAVASCRIPT_TYPES };
  return DIRECTIVES.find(({ pattern }) => pattern.test(text));
}

const LICENSE = /^!|@license|@preserve|\bcopyright\b|SPDX-License-Identifier|\blicensed under\b/i;

const ISSUE = /#\d+\b/;

const JAVASCRIPT_TYPES = /^\*(?:[^]*\n)?[*\s]*@(?:type|satisfies|typedef|import)\b/;

const DIRECTIVES: Directive[] = [
  { pattern: /^[*\s]*[@#]__(?:PURE|NO_SIDE_EFFECTS|INLINE|NOINLINE|KEY)__/ },
  { pattern: /^[*\s]*(?:@vite-ignore|webpack[A-Z]\w*:|turbopack[A-Z]\w*:)/ },
  { pattern: /^[*\s]*(?:prettier|oxfmt|dprint)-ignore\b/ },
  { pattern: /^[*\s]*(?:eslint|oxlint)-enable\b/ },
  { pattern: /^[*\s]*@(?:jsx\w*\s|ts-check\b|(?:no)?flow\b|bun\b|refresh reset\b)/ },
  { pattern: /^[*\s]*@(?:vitest|jest)-environment\b/ },
  { pattern: /^\s*globals?\s+[\w$]+(?:\s*:\s*\w+)?(?:\s*,\s*[\w$]+(?:\s*:\s*\w+)?)*\s*$/ },
  { pattern: /^\s*(?:eslint-env\s|eslint\s+[\w@/-]+\s*:)/ },
  { pattern: /^[*\s]*(?:(?:istanbul|v8|c8) ignore (?:stop|end)|node:coverage enable)\b/ },
  { pattern: /^\s*biome-ignore-end\s/ },
  { pattern: /^\/\s*<(?:reference|amd-)/ },
  { pattern: /^[#@] ?source(?:Mapping)?URL=/ },
  {
    pattern: /^[*\s]*(?:eslint|oxlint)-disable(?:-next-line|-line)?\b/,
    reason: /\s--+\s*.*\p{L}{2}/u,
  },
  {
    pattern: /^\s*fallow-ignore(?:-next-line|-file)?\b/,
    reason: /\s--+\s*.*\p{L}{2}/u,
  },
  {
    pattern: /^\s*deno-lint-ignore(?:-file)?\b/,
    reason: /\s--+\s*.*\p{L}{2}/u,
  },
  {
    pattern: /^\s*\$Flow(?:FixMe|ExpectedError|Issue)\b/,
    reason: /\$Flow\w+(?:\[[\w-]+\])?[\s:(-]+.*\p{L}{2}/u,
  },
  {
    pattern: /^\s*node:coverage (?:disable|ignore next)\b/,
    reason: /(?:disable|ignore next)(?:\s+\d+)?[\s:(-]+.*\p{L}{2}/u,
  },
  {
    pattern: /^[*\s/]*@ts-(?:expect-error|ignore|nocheck)\b/,
    reason: /@ts-(?:expect-error|ignore|nocheck)[\s:(-]+.*\p{L}{2}/u,
  },
  {
    pattern: /^[*\s]*biome-ignore(?:-\w+)?\s/,
    reason: /:(?!\s*<).*\p{L}{2}/u,
  },
  {
    pattern: /^[*\s]*(?:istanbul|v8|c8) ignore\b/,
    reason:
      /ignore\s+(?:next|if|else|file|start)(?!(?:\s+\d+)?[\s:(-]*@preserve)(?:\s+\d+)?[\s:(-]+.*\p{L}{2}/u,
  },
];
