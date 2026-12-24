import fs from 'node:fs';
import { createRequire, isBuiltin } from 'node:module';
import path from 'node:path';
import type { ESTree } from '@oxlint/plugins';
import {
  parseSync,
  type EcmaScriptModule,
  type ParseResult,
  type StaticExportEntry,
} from 'oxc-parser';
import { ResolverFactory } from 'oxc-resolver';
import {
  DEFAULT_EXPORT,
  EVERY_NAMED_EXPORT,
  findPublicStatements,
  type UsedType,
} from './public-statements.ts';

export type PublicExports = ReadonlyMap<string, ReadonlySet<string>>;

export interface ExportGraph {
  publicExports: PublicExports;
  readFiles: string[];
  hasUnresolvedImports: boolean;
  unresolvedReExports: string[];
}

interface ImportedBinding {
  specifier: string;
  names: string[];
  members: string[];
}

export function buildExportGraph(entryFiles: string[]): ExportGraph {
  const resolver = new ResolverFactory({
    tsconfig: 'auto',
    extensions: ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.d.ts'],
    extensionAlias: {
      '.js': ['.ts', '.tsx', '.d.ts', '.js', '.jsx'],
      '.jsx': ['.tsx', '.jsx'],
      '.mjs': ['.mts', '.d.mts', '.mjs'],
      '.cjs': ['.cts', '.d.cts', '.cjs'],
    },
    conditionNames: ['import', 'types'],
  });
  const publicExports = new Map<string, Set<string>>();
  const modules = new Map<string, ParseResult | null>();
  const pending = new Set<string>();
  const visits = new Set<string>();
  const augmentingFiles = new Set<string>();
  let hasUnresolvedImports = false;
  const unresolvedReExports = new Set<string>();

  for (const file of entryFiles) {
    visit(file, EVERY_NAMED_EXPORT);
    visit(file, DEFAULT_EXPORT);
  }
  for (const file of pending) {
    pending.delete(file);
    visitUsedTypes(file);
    visitSideEffectImports(file);
  }
  return {
    publicExports,
    readFiles: [...modules.keys()],
    hasUnresolvedImports,
    unresolvedReExports: [...unresolvedReExports],
  };

  function visit(file: string, name: string, members: string[] = []): void {
    const names = publicExports.get(file) ?? new Set();
    if (name !== DEFAULT_EXPORT && names.has(EVERY_NAMED_EXPORT)) return;
    const key = [file, name, ...members].join('\0');
    if (visits.has(key)) return;
    visits.add(key);
    if (!names.has(name)) pending.add(file);
    publicExports.set(file, names.add(name));

    for (const source of findSources(file, name, members)) visitReExport(file, source);
  }

  function findSources(file: string, name: string, members: string[]): ImportedBinding[] {
    const { module } = readModule(file) ?? {};
    if (!module) return [];
    const entries = exportEntriesOf(file);
    const isExact = name !== EVERY_NAMED_EXPORT;
    const explicit = entries.filter((entry) => isExact && exportNameOf(entry) === name);
    const sources = (explicit.length > 0 ? explicit : entries)
      .map((entry) => findSource(module, entry, name, members))
      .filter((source) => source !== null);
    if (!isExact || explicit.length > 0) return sources;
    const providers = sources.filter(({ specifier }) =>
      resolve(file, specifier)?.some((target) => provides(target, name)),
    );
    return providers.length > 0
      ? providers
      : sources.filter(({ specifier }) => !resolve(file, specifier));
  }

  function provides(file: string, name: string, checked = new Set<string>()): boolean {
    if (checked.has(file)) return false;
    checked.add(file);
    return parse(file).module.staticExports.some(({ entries }) =>
      entries.some((entry) => {
        if (entry.exportName.kind !== 'None') return exportNameOf(entry) === name;
        const targets = entry.moduleRequest && resolve(file, entry.moduleRequest.value);
        return targets?.some((target) => provides(target, name, checked)) ?? false;
      }),
    );
  }

  function visitReExport(file: string, { specifier, names, members }: ImportedBinding): void {
    const targets = resolve(file, specifier);
    if (!targets && !isInstalledPackage(file, specifier)) {
      hasUnresolvedImports = true;
      unresolvedReExports.add(specifier);
    }
    for (const target of targets ?? []) {
      for (const name of names) visit(target, name, members);
    }
  }

  function visitUsedTypes(file: string): void {
    const parsed = readModule(file);
    if (!parsed) return;
    const { outsideTypes } = findPublicStatements(
      parsed.program as unknown as ESTree.Program,
      publicExports.get(file)!,
      /\.d\.[cm]?ts$/.test(file),
    );
    for (const type of outsideTypes) {
      const source = findTypeSource(parsed.module, type);
      if (!source) continue;
      for (const target of resolve(file, source.specifier) ?? []) {
        for (const name of source.names) visit(target, name, source.members);
      }
    }
  }

  function visitSideEffectImports(file: string): void {
    for (const statement of readModule(file)?.module.staticImports ?? []) {
      if (statement.entries.length === 0) visitAugmentations(file, statement.moduleRequest.value);
    }
  }

  function visitAugmentations(importer: string, specifier: string): void {
    for (const file of resolve(importer, specifier) ?? []) {
      if (augmentingFiles.has(file)) continue;
      augmentingFiles.add(file);
      if (!publicExports.has(file)) publicExports.set(file, new Set());
      pending.add(file);
      for (const { moduleRequest } of exportEntriesOf(file)) {
        if (moduleRequest) visitAugmentations(file, moduleRequest.value);
      }
    }
  }

  function exportEntriesOf(file: string): StaticExportEntry[] {
    return readModule(file)?.module.staticExports.flatMap(({ entries }) => entries) ?? [];
  }

  function readModule(file: string): ParseResult | null {
    let parsed = modules.get(file);
    if (parsed === undefined) {
      const text = fs.readFileSync(file, 'utf8');
      parsed = /\b(?:from|import)\b/.test(text) ? parseSync(file, text) : null;
      modules.set(file, parsed);
    }
    return parsed;
  }

  function parse(file: string): ParseResult {
    const parsed = readModule(file) ?? parseSync(file, fs.readFileSync(file, 'utf8'));
    modules.set(file, parsed);
    return parsed;
  }

  function resolve(file: string, specifier: string): string[] | null {
    const target = resolver.resolveFileSync(file, specifier).path;
    if (!target && isBuiltin(specifier)) return [];
    if (!target) {
      hasUnresolvedImports ||= /^(?:[.#~/]|@\/)/.test(specifier);
      return null;
    }
    const isSource = /\.[cm]?[jt]sx?$/.test(target);
    if (!isSource || target.split(path.sep).includes('node_modules')) return [];
    const implementation = target.replace(/\.d\.([cm]?)ts$/, '.$1js');
    return implementation !== target && fs.existsSync(implementation)
      ? [target, implementation]
      : [target];
  }
}

function isInstalledPackage(importer: string, specifier: string): boolean {
  const [scope = '', name = ''] = specifier.split('/');
  const isScoped = scope.startsWith('@');
  const packageName = isScoped ? `${scope}/${name}` : scope;
  const typesName = isScoped ? `${scope.slice(1)}__${name}` : scope;
  const directories = createRequire(importer).resolve.paths(specifier) ?? [];
  return directories.some((directory) =>
    [packageName, `@types/${typesName}`].some((folder) =>
      isThirdParty(path.join(directory, folder)),
    ),
  );
}

function isThirdParty(folder: string): boolean {
  return fs.existsSync(folder) && fs.realpathSync(folder).split(path.sep).includes('node_modules');
}

function findTypeSource(module: EcmaScriptModule, type: UsedType): ImportedBinding | null {
  return type.kind === 'import'
    ? bindImport(type.specifier, { kind: 'All', name: null }, type.members)
    : findImport(module, type.root, type.members);
}

function findSource(
  module: EcmaScriptModule,
  entry: StaticExportEntry,
  name: string,
  members: string[],
): ImportedBinding | null {
  const specifier = entry.moduleRequest?.value;
  if (entry.exportName.kind === 'None') {
    return specifier && name !== DEFAULT_EXPORT ? { specifier, names: [name], members } : null;
  }

  const exportName = exportNameOf(entry);
  const isRequested =
    exportName === name || (name === EVERY_NAMED_EXPORT && exportName !== DEFAULT_EXPORT);
  if (!isRequested) return null;
  if (!specifier) return findImport(module, entry.localName.name, members);
  return bindImport(specifier, entry.importName, members);
}

function exportNameOf({ exportName }: StaticExportEntry): string | null {
  return exportName.kind === 'Default' ? DEFAULT_EXPORT : exportName.name;
}

function findImport(
  module: EcmaScriptModule,
  localName: string | null,
  members: string[],
): ImportedBinding | null {
  for (const statement of module.staticImports) {
    const entry = statement.entries.find((candidate) => candidate.localName.value === localName);
    if (entry) return bindImport(statement.moduleRequest.value, entry.importName, members);
  }
  return null;
}

function bindImport(
  specifier: string,
  { kind, name }: { kind: string; name: string | null },
  members: string[],
): ImportedBinding {
  if (kind === 'Name' && name) return { specifier, names: [name], members };
  if (kind === 'Default') return { specifier, names: [DEFAULT_EXPORT], members };
  const [member, ...rest] = members;
  if (member !== undefined) return { specifier, names: [member], members: rest };
  return { specifier, names: [EVERY_NAMED_EXPORT, DEFAULT_EXPORT], members: [] };
}
