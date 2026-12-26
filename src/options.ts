import type { RuleOptionsSchema } from '@oxlint/plugins';

/** What must follow a prefix: a text, or a URL. */
export type PrefixContent = 'text' | 'url';

/** Options of the rule `no-excuses/no-comments`. */
export interface NoCommentsOptions {
  /**
   * Public entrypoints, as paths or globs relative to the working directory.
   * Used only when `jsdoc` is `public`. Default: `exports` of the nearest `package.json`.
   */
  entries?: string[];
  /**
   * Where JSDoc is permitted: on items that the entrypoints export (`public`), on each `export`
   * (`exported`), everywhere (`all`) or nowhere (`none`). Default: `public`.
   */
  jsdoc?: 'public' | 'exported' | 'all' | 'none';
  /** Comments that are permitted although they are not JSDoc. */
  allow?: {
    /** License headers before the first statement. Default: `true`. */
    licenses?: boolean;
    /** Directives for tools, such as `@ts-expect-error`. Default: `with-reason`. */
    directives?: boolean | 'with-reason';
    /** Comments with a link to an issue, a pull request or an RFC. Default: `true`. */
    links?: boolean;
    /**
     * Names of the prefixes that can start a comment, such as `External fact: ...`, and
     * what must follow the prefix. JSDoc is not included. A map replaces the default, and `false` permits
     * no prefixes. Default: `{ "External fact": "text", "Ref": "url" }`.
     */
    prefixes?: false | Record<string, PrefixContent>;
  };
  /** Maximum number of lines in a comment that starts with a prefix. Default: `4`. */
  maxPrefixedLines?: number;
}

export interface ResolvedOptions {
  entries: string[] | null;
  jsdoc: NonNullable<NoCommentsOptions['jsdoc']>;
  allow: Omit<Required<NonNullable<NoCommentsOptions['allow']>>, 'prefixes'> & {
    prefixes: Record<string, PrefixContent>;
  };
  maxPrefixedLines: number;
}

const DEFAULT_PREFIXES: Record<string, PrefixContent> = { 'External fact': 'text', Ref: 'url' };

export const optionsSchema: RuleOptionsSchema = [
  {
    type: 'object',
    additionalProperties: false,
    properties: {
      entries: { type: 'array', items: { type: 'string' }, minItems: 1 },
      maxPrefixedLines: { type: 'integer', minimum: 1 },
      jsdoc: { enum: ['public', 'exported', 'all', 'none'] },
      allow: {
        type: 'object',
        additionalProperties: false,
        properties: {
          licenses: { type: 'boolean' },
          directives: { enum: [true, false, 'with-reason'] },
          links: { type: 'boolean' },
          prefixes: {
            anyOf: [
              { enum: [false] },
              {
                type: 'object',
                additionalProperties: false,
                patternProperties: { '^[^\\s:]([^:]*[^\\s:])?$': { enum: ['text', 'url'] } },
              },
            ],
          },
        },
      },
    },
  },
];

export function resolveOptions(options: NoCommentsOptions = {}): ResolvedOptions {
  return {
    entries: options.entries ?? null,
    jsdoc: options.jsdoc ?? 'public',
    maxPrefixedLines: options.maxPrefixedLines ?? 4,
    allow: {
      licenses: true,
      directives: 'with-reason',
      links: true,
      ...options.allow,
      prefixes:
        options.allow?.prefixes === false ? {} : (options.allow?.prefixes ?? DEFAULT_PREFIXES),
    },
  };
}
