import fs from 'node:fs';
import path from 'node:path';

export type EntryFiles = { files: string[] } | { problem: string };

type ExportsField = string | null | ExportsField[] | { [key: string]: ExportsField };

interface Manifest {
  name?: string;
  exports?: ExportsField;
  main?: string;
}

const SOURCE = /\.[cm]?[jt]sx?$/;
const JAVASCRIPT = /\.[cm]?jsx?$/;
const TYPESCRIPT = /\.[cm]?tsx?$/;
const DECLARATION = /\.d\.[cm]?ts$/;

export const ADVICE =
  'Set the option `entries`, or set `jsdoc` to `exported` if there is no public API.';

export function findConfiguredEntries(patterns: string[], cwd: string): EntryFiles {
  const files = new Set<string>();
  for (const pattern of patterns) {
    const matches = matchFiles(pattern, cwd);
    if (matches.length === 0) {
      return { problem: `the entry \`${pattern}\` matches no source file in ${cwd}.` };
    }
    for (const file of matches) files.add(file);
  }
  return { files: [...files] };
}

export function findPackageEntries(packageFile: string): EntryFiles {
  const manifest = readManifest(packageFile);
  if (!manifest) return { problem: `${packageFile} is not valid JSON.` };
  const exportsField = manifest.exports ?? manifest.main;
  if (exportsField === undefined) {
    return { problem: `${packageFile} has no \`exports\`. ${ADVICE}` };
  }

  const root = path.dirname(packageFile);
  const subpaths = Object.entries(toSubpaths(exportsField));
  const excluded = subpaths.filter(([, value]) => value === null).map(([subpath]) => subpath);
  const files = new Set<string>();
  for (const [subpath, value] of subpaths) {
    const targets = collectTargets(value).filter(isCode);
    if (targets.length === 0) continue;
    const hasDeclarations = targets.some((target) => DECLARATION.test(target));
    const sources = targets
      .filter((target) => !(hasDeclarations && JAVASCRIPT.test(target)))
      .flatMap((target) => findSources(target, subpath, excluded, root));
    if (sources.length === 0) {
      return {
        problem: `\`exports["${subpath}"]\` in ${packageFile} does not point to source files. ${ADVICE}`,
      };
    }
    for (const file of sources) files.add(file);
  }
  if (files.size === 0) return { problem: `${packageFile} exports no source files. ${ADVICE}` };
  return { files: [...files] };
}

export function readManifest(packageFile: string): Manifest | null {
  if (!fs.existsSync(packageFile)) return null;
  try {
    return JSON.parse(fs.readFileSync(packageFile, 'utf8')) as Manifest | null;
  } catch {
    return null;
  }
}

function toSubpaths(field: ExportsField): { [subpath: string]: ExportsField } {
  const isSubpathMap =
    typeof field === 'object' &&
    field !== null &&
    !Array.isArray(field) &&
    Object.keys(field).some((key) => key.startsWith('.'));
  return isSubpathMap ? field : { '.': field };
}

function collectTargets(value: ExportsField): string[] {
  if (value === null) return [];
  if (typeof value === 'string') return [value];
  return Object.values(value).flatMap(collectTargets);
}

function findSources(target: string, subpath: string, excluded: string[], root: string): string[] {
  if (isBuildOutput(target, root)) return [];
  if (!target.includes('*')) return matchFiles(target, root);

  const [prefix = '', suffix = ''] = path.join(root, target).split('*');
  return matchFiles(target.replace('*', '**/*'), root).filter((file) => {
    const wildcard = file.slice(prefix.length, file.length - suffix.length);
    const exported = subpath.replace('*', wildcard.replaceAll(path.sep, '/'));
    return !excluded.some(
      (pattern) => isMoreSpecific(pattern, subpath) && matchesSubpath(pattern, exported),
    );
  });
}

function isMoreSpecific(pattern: string, other: string): boolean {
  if (!pattern.includes('*')) return true;
  return (pattern.indexOf('*') - other.indexOf('*') || pattern.length - other.length) > 0;
}

function matchesSubpath(pattern: string, subpath: string): boolean {
  const [prefix = '', suffix] = pattern.split('*');
  if (suffix === undefined) return pattern === subpath;
  return subpath.startsWith(prefix) && subpath.endsWith(suffix);
}

function matchFiles(pattern: string, cwd: string): string[] {
  const candidates = /[*?{[]/.test(pattern)
    ? fs.globSync(pattern, { cwd, exclude: ['**/node_modules'] })
    : [pattern];
  return candidates
    .filter((file) => isSource(file) && !file.split(path.sep).includes('node_modules'))
    .map((file) => path.resolve(cwd, file))
    .filter((file) => fs.statSync(file, { throwIfNoEntry: false })?.isFile())
    .map((file) => fs.realpathSync(file));
}

export function isTypeScriptSource(file: string): boolean {
  return TYPESCRIPT.test(file) && !DECLARATION.test(file);
}

function isBuildOutput(target: string, root: string): boolean {
  if (isTypeScriptSource(target)) return false;
  if (/^(?!(?:\.\/)?src\/)(?:.*\/)?(?:dist|build|out)\//.test(target)) return true;
  const declarations = target.replace(/\.([cm]?)jsx?$/, '.d.$1ts');
  return declarations !== target && fs.existsSync(path.join(root, declarations));
}

function isCode(target: string): boolean {
  return target !== './*' && (SOURCE.test(target) || !path.extname(target));
}

function isSource(file: string): boolean {
  return SOURCE.test(file) && !DECLARATION.test(file);
}
