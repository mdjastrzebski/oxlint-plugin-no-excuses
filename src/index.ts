import type { Plugin } from '@oxlint/plugins';
import { noComments } from './no-comments.ts';

export type { NoCommentsOptions } from './options.ts';

/** The Oxlint plugin. Add it to `jsPlugins` and enable the rule `no-excuses/no-comments`. */
const plugin: Plugin = {
  meta: { name: 'no-excuses' },
  rules: { 'no-comments': noComments },
};

export default plugin;
