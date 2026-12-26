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
    /**
     * Templates that a comment of up to 4 lines can follow. `<text>` stands for a text with at least
     * one word, `<url>` for a text with a URL, and `<ref>` for a text that starts with a URL, an
     * issue such as `#12`, or a key such as `ABC-12` or `RFC 9110`. JSDoc is not included. The list
     * replaces the default, and `[]` permits no templates.
     * Default: `["External fact: <text>", "Ref: <ref>"]`.
     */
    templates?: string[];
  };
}

export interface ResolvedOptions {
  entries: string[] | null;
  jsdoc: NonNullable<NoCommentsOptions['jsdoc']>;
  allow: Required<NonNullable<NoCommentsOptions['allow']>>;
}

export const optionsSchema: RuleOptionsSchema = [
  {
    type: 'object',
    additionalProperties: false,
    properties: {
      entries: { type: 'array', items: { type: 'string' }, minItems: 1 },
      jsdoc: { enum: ['public', 'exported', 'all', 'none'] },
      allow: {
        type: 'object',
        additionalProperties: false,
        properties: {
          licenses: { type: 'boolean' },
          directives: { enum: [true, false, 'with-reason'] },
          templates: {
            type: 'array',
            items: {
              type: 'string',
              pattern: '^[^\\s<][^<]*<(text|url|ref)>([^<]|<(text|url|ref)>)*$',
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
    allow: {
      licenses: true,
      directives: 'with-reason',
      templates: ['External fact: <text>', 'Ref: <ref>'],
      ...options.allow,
    },
  };
}
