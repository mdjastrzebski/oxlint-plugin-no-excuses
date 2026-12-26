import type { RuleOptionsSchema } from '@oxlint/plugins';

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
     * Templates that a comment can follow. `<text>` stands for a text with at least one word, and
     * `<url>` for a text with a URL. JSDoc is not included. The list replaces the default, and `[]`
     * permits no templates. Default: `["External fact: <text>", "Ref: <url>"]`.
     */
    templates?: string[];
  };
  /** Maximum number of lines in a comment that follows a template. Default: `4`. */
  maxTemplateLines?: number;
}

export interface ResolvedOptions {
  entries: string[] | null;
  jsdoc: NonNullable<NoCommentsOptions['jsdoc']>;
  allow: Required<NonNullable<NoCommentsOptions['allow']>>;
  maxTemplateLines: number;
}

export const optionsSchema: RuleOptionsSchema = [
  {
    type: 'object',
    additionalProperties: false,
    properties: {
      entries: { type: 'array', items: { type: 'string' }, minItems: 1 },
      maxTemplateLines: { type: 'integer', minimum: 1 },
      jsdoc: { enum: ['public', 'exported', 'all', 'none'] },
      allow: {
        type: 'object',
        additionalProperties: false,
        properties: {
          licenses: { type: 'boolean' },
          directives: { enum: [true, false, 'with-reason'] },
          links: { type: 'boolean' },
          templates: {
            type: 'array',
            items: {
              type: 'string',
              pattern: '^([^<]|<(text|url)>)*<(text|url)>([^<]|<(text|url)>)*$',
            },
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
    maxTemplateLines: options.maxTemplateLines ?? 4,
    allow: {
      licenses: true,
      directives: 'with-reason',
      links: true,
      templates: ['External fact: <text>', 'Ref: <url>'],
      ...options.allow,
    },
  };
}
