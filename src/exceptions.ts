import type { Comment, ESTree, SourceCode } from '@oxlint/plugins';
import type { ResolvedOptions, PrefixContent } from './options.ts';

export type CommentGroup = [Comment, ...Comment[]];

interface JudgeContext {
  allow: ResolvedOptions['allow'];
  maxPrefixedLines: number;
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
  { allow, maxPrefixedLines, codeStart, isJavaScript }: JudgeContext,
): 'permitted' | 'comment' | 'refused' | 'reason' | 'prefix' {
  const text = group.map((comment) => comment.value).join('\n');
  const isHeader = group[0].range[0] < codeStart;

  const hasLink = allow.links && LINKS.some((link) => link.test(text));

  const directive = findDirective(text, isJavaScript);
  if (directive) {
    if (allow.directives === false) {
      return directive.pattern === JAVASCRIPT_TYPES ? 'comment' : 'refused';
    }
    if (allow.directives === true || !directive.reason || hasLink) return 'permitted';
    return directive.reason.test(text) ? 'permitted' : 'reason';
  }

  const isLicense = allow.licenses && isHeader && LICENSE.test(text);
  if (isLicense || hasLink) return 'permitted';
  return isJsDoc(group[0]) ? 'comment' : judgePrefix(text, allow.prefixes, maxPrefixedLines);
}

function judgePrefix(
  text: string,
  prefixes: Record<string, PrefixContent>,
  maxPrefixedLines: number,
): 'permitted' | 'comment' | 'prefix' {
  const lines = text
    .split('\n')
    .map((line) => line.replace(/^[\s*]+/, '').trim())
    .filter((line) => line !== '');
  const content = lines.join('\n');
  const prefix = Object.entries(prefixes).find(([name]) => content.startsWith(`${name}:`));
  if (!prefix) return 'comment';
  const [name, required] = prefix;
  const rest = content.slice(name.length + 1);
  const isComplete =
    required === 'url' ? URL.test(rest) : /\p{L}{2}/u.test(rest.replaceAll(EVERY_URL, ''));
  return isComplete && lines.length <= maxPrefixedLines ? 'permitted' : 'prefix';
}

export function isInEmptyBlock(sourceCode: SourceCode, group: CommentGroup): boolean {
  const end = (group.at(-1) ?? group[0]).range[1];
  const hasNoCodeAfter = /^\s*(?:\}|\/[/*])/.test(sourceCode.text.slice(end, end + 200));
  if (!hasNoCodeAfter) return false;
  const node = sourceCode.getNodeByRangeIndex(group[0].range[0]);
  return node?.type === 'BlockStatement' && node.body.length === 0 && !isFunction(node.parent);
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

const URL = /https?:\/\/[^\s/]+\S*/i;
const EVERY_URL = new RegExp(URL, 'gi');

const LICENSE = /^!|@license|@preserve|\bcopyright\b|SPDX-License-Identifier|\blicensed under\b/i;

const LINKS = [
  /https?:\/\/[^\s)]+\/(?:issues?|pull|pulls|pull-requests|discussions|merge_requests)\/[\w-]*\d/i,
  /https?:\/\/[^\s)]+\/browse\/[a-z]\w*-\d+/i,
  /https?:\/\/(?:bugs|bugzilla|issues|issuetracker|crbug)\.[^\s)]+/i,
  /\/(?:doc\/html\/)?rfc\/?\d{3,5}\b/i,
  /\bRFC[ -]?\d{3,5}\b/i,
  /(?:^|[\s([])[\w.-]+\/[\w.-]+#\d+\b/,
  /\bGH-\d+\b/,
  /^\s*#\d{2,}\b/,
  /\(#\d{2,}\)/,
  /\b(?:issue|pr|pull request|bug|see|refs?|fix(?:es|ed)?|close[sd]?|resolve[sd]?):? #\d+\b/i,
];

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
