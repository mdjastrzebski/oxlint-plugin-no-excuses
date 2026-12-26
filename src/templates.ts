export type TemplateVerdict = 'match' | 'mismatch' | 'other';

interface Template {
  start: string;
  pattern: RegExp;
  textGroups: number[];
}

const PLACEHOLDER = /(<text>|<url>)/;
const PLACEHOLDER_PATTERNS: Record<string, string> = {
  '<text>': '([^]*?\\p{L}{2}[^]*?)',
  '<url>': '([^]*?https?://[^\\s/][^]*?)',
};
const URLS = /https?:\/\/\S+/g;

const cache = new Map<string, Template>();

export function judgeTemplates(
  text: string,
  templates: string[],
  maxLines: number,
): TemplateVerdict {
  const lines = text
    .split('\n')
    .map((line) => line.replace(/^[\s*]+/, '').trim())
    .filter((line) => line !== '');
  const content = lines.join('\n');
  const candidates = templates.map(parseTemplate).filter(({ start }) => content.startsWith(start));
  if (candidates.length === 0) return 'other';
  if (lines.length > maxLines) return 'mismatch';
  return candidates.some((template) => matches(content, template)) ? 'match' : 'mismatch';
}

function matches(content: string, { pattern, textGroups }: Template): boolean {
  const match = pattern.exec(content);
  return match !== null && textGroups.every((group) => hasWords(match[group] ?? ''));
}

function hasWords(text: string): boolean {
  return /\p{L}{2}/u.test(text.replaceAll(URLS, ''));
}

function parseTemplate(source: string): Template {
  const cached = cache.get(source);
  if (cached) return cached;

  const parts = source.trim().split(PLACEHOLDER);
  const placeholders = parts.filter((part) => part in PLACEHOLDER_PATTERNS);
  const pattern = parts.map((part) => PLACEHOLDER_PATTERNS[part] ?? literalPattern(part)).join('');
  const template = {
    start: parts[0]!.trim(),
    pattern: new RegExp(`^${pattern}$`, 'u'),
    textGroups: placeholders.flatMap((part, index) => (part === '<text>' ? [index + 1] : [])),
  };
  cache.set(source, template);
  return template;
}

function literalPattern(text: string): string {
  return text.replaceAll(/[\\^$.*+?()[\]{}|/]/g, '\\$&').replaceAll(/\s+/g, '\\s+');
}
