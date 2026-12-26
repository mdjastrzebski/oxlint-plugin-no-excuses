export type TemplateVerdict = 'match' | 'mismatch' | 'other';

interface Template {
  start: RegExp;
  prefix: RegExp;
  parts: Part[];
}

interface Part {
  accepts: (text: string) => boolean;
  literalAfter: RegExp;
}

const MAX_LINES = 4;
const PLACEHOLDER = /(<text>|<url>|<ref>)/;
const URL_WITH_HOST = /https?:\/\/[\p{L}\p{N}[]/iu;
const URLS = /https?:\/\/\S+/gi;
const URL_FIRST = new RegExp(`^\\s*${URL_WITH_HOST.source}`, 'iu');
const ISSUE_OR_KEY_FIRST = /^\s*(?:(?:[\w.-]+\/[\w.-]+)?#\d+|[A-Z][A-Z\d_]+[- ]\d+)\b/;

const PLACEHOLDER_CHECKS: Record<string, Part['accepts']> = {
  '<text>': hasWords,
  '<url>': hasUrl,
  '<ref>': startsWithReference,
};

const cache = new Map<string, Template>();

export function judgeTemplates(lines: string[], templates: string[]): TemplateVerdict {
  const textLines = lines.map((line) => line.trim()).filter((line) => line !== '');
  const content = textLines.join('\n');
  const candidates = templates.map(parseTemplate).filter(({ start }) => start.test(content));
  if (candidates.length === 0) return 'other';
  if (textLines.length > MAX_LINES) return 'mismatch';
  return candidates.some((template) => matches(content, template)) ? 'match' : 'mismatch';
}

function matches(content: string, { prefix, parts }: Template): boolean {
  let position = prefix.exec(content)?.[0].length;
  if (position === undefined) return false;
  for (const [index, part] of parts.entries()) {
    position = findPartEnd(content, position, part, index === parts.length - 1);
    if (position === undefined) return false;
  }
  return true;
}

function findPartEnd(
  content: string,
  start: number,
  { accepts, literalAfter }: Part,
  isLast: boolean,
): number | undefined {
  literalAfter.lastIndex = start;
  for (let match = literalAfter.exec(content); match; match = literalAfter.exec(content)) {
    const end = match.index + match[0].length;
    const isInsideScheme = content.startsWith('://', match.index);
    const isAtEnd = !isLast || end === content.length;
    if (isAtEnd && !isInsideScheme && accepts(content.slice(start, match.index))) return end;
    literalAfter.lastIndex = match.index + 1;
  }
  return undefined;
}

function hasWords(text: string): boolean {
  return /\p{L}{2}/u.test(text.replaceAll(URLS, ''));
}

export function hasUrl(text: string): boolean {
  return URL_WITH_HOST.test(text);
}

function startsWithReference(text: string): boolean {
  return URL_FIRST.test(text) || ISSUE_OR_KEY_FIRST.test(text);
}

function parseTemplate(source: string): Template {
  const cached = cache.get(source);
  if (cached) return cached;

  const [start = '', ...rest] = source.trim().split(PLACEHOLDER);
  const parts: Part[] = [];
  for (let index = 0; index < rest.length; index += 2) {
    const literal = literalPattern(rest[index + 1] ?? '');
    const isLast = index + 2 >= rest.length;
    parts.push({
      accepts: PLACEHOLDER_CHECKS[rest[index]!]!,
      literalAfter: new RegExp(isLast ? `${literal}$` : literal, 'g'),
    });
  }
  const template = {
    start: new RegExp(`^${literalPattern(start.trimEnd())}`),
    prefix: new RegExp(`^${literalPattern(start)}`),
    parts,
  };
  cache.set(source, template);
  return template;
}

function literalPattern(text: string): string {
  return text.replaceAll(/[\\^$.*+?()[\]{}|]/g, '\\$&').replaceAll(/\s+/g, '\\s+');
}
