export type TemplateVerdict = 'match' | 'mismatch' | 'other';

interface Template {
  start: RegExp;
  prefix: RegExp;
  parts: Part[];
}

interface Part {
  findFirstValidEnd: FindFirstValidEnd;
  literalAfter: RegExp;
}

type FindFirstValidEnd = (content: string, starts: number[]) => number | undefined;

const MAX_LINES = 4;
const PLACEHOLDER = /(<text>|<url>|<ref>)/;
const URL_WITH_HOST = /https?:\/\/[\p{L}\p{N}[]/iu;
const URL_OR_WORD = /https?:\/\/\S+|(?<word>\p{L}{2})/giu;
const REFERENCES = [
  new RegExp(`\\s*${URL_WITH_HOST.source}`, 'iuy'),
  /\s*(?:(?:[\w.-]+\/[\w.-]+)?#\d+|[A-Z][A-Z\d_]+[- ]\d+)\b/y,
];

const PLACEHOLDERS: Record<string, FindFirstValidEnd> = {
  '<text>': findFirstWordEnd,
  '<url>': findFirstUrlEnd,
  '<ref>': findFirstReferenceEnd,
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
  const prefixEnd = prefix.exec(content)?.[0].length;
  if (prefixEnd === undefined) return false;
  let starts = [prefixEnd];
  for (const part of parts) starts = findPartEnds(content, starts, part);
  return starts.length > 0;
}

function findPartEnds(
  content: string,
  starts: number[],
  { findFirstValidEnd, literalAfter }: Part,
): number[] {
  const ends: number[] = [];
  const firstValidEnd = starts.length > 0 ? findFirstValidEnd(content, starts) : undefined;
  if (firstValidEnd === undefined) return ends;
  literalAfter.lastIndex = firstValidEnd;
  for (let match = literalAfter.exec(content); match; match = literalAfter.exec(content)) {
    const isInsideScheme = content.startsWith('://', match.index);
    if (!isInsideScheme) ends.push(match.index + match[0].length);
    literalAfter.lastIndex = match.index + 1;
  }
  return [...new Set(ends)];
}

function findFirstWordEnd(content: string, starts: number[]): number | undefined {
  const firstStart = Math.min(...starts);
  const text = content.slice(firstStart);
  const word = [...text.matchAll(URL_OR_WORD)].find(({ groups }) => groups?.word);
  return word && firstStart + word.index + word[0].length;
}

function findFirstUrlEnd(content: string, starts: number[]): number | undefined {
  const firstStart = Math.min(...starts);
  const url = URL_WITH_HOST.exec(content.slice(firstStart));
  return url ? firstStart + url.index + url[0].length : undefined;
}

function findFirstReferenceEnd(content: string, starts: number[]): number | undefined {
  for (const start of starts.toSorted((a, b) => a - b)) {
    for (const reference of REFERENCES) {
      reference.lastIndex = start;
      if (reference.test(content)) return reference.lastIndex;
    }
  }
  return undefined;
}

export function hasUrl(text: string): boolean {
  return URL_WITH_HOST.test(text);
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
      findFirstValidEnd: PLACEHOLDERS[rest[index]!]!,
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
