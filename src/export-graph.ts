import fs from 'node:fs';
import path from 'node:path';
import { parseSync, type EcmaScriptModule, type StaticExportEntry } from 'oxc-parser';
import { ResolverFactory } from 'oxc-resolver';

export const EVERY_NAMED_EXPORT = '*';
export const DEFAULT_EXPORT = 'default';

export type PublicExports = ReadonlyMap<string, ReadonlySet<string>>;

export interface ExportGraph {
  publicExports: PublicExports;
  readFiles: string[];
  hasUnresolvedImports: boolean;
}

interface ImportedBinding {
  specifier: string;
  names: string[];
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
  const modules = new Map<string, EcmaScriptModule | null>();
  let hasUnresolvedImports = false;

  for (const file of entryFiles) {
    visit(file, EVERY_NAMED_EXPORT);
    visit(file, DEFAULT_EXPORT);
  }
  return { publicExports, readFiles: [...modules.keys()], hasUnresolvedImports };

  function visit(file: string, name: string): void {
    const names = publicExports.get(file) ?? new Set();
    if (names.has(name)) return;
    publicExports.set(file, names.add(name));

    const module = readModule(file);
    if (!module) return;
    for (const entry of module.staticExports.flatMap((statement) => statement.entries)) {
      const source = findSource(module, entry, name);
      if (!source) continue;
      for (const target of resolve(file, source.specifier)) {
        for (const sourceName of source.names) visit(target, sourceName);
      }
    }
  }

  function readModule(file: string): EcmaScriptModule | null {
    let module = modules.get(file);
    if (module === undefined) {
      const text = fs.readFileSync(file, 'utf8');
      module = /\bfrom\b/.test(text) ? parseSync(file, text).module : null;
      modules.set(file, module);
    }
    return module;
  }

  function resolve(file: string, specifier: string): string[] {
    const target = resolver.resolveFileSync(file, specifier).path;
    if (!target) {
      hasUnresolvedImports = true;
      return [];
    }
    const isSource = /\.[cm]?[jt]sx?$/.test(target);
    if (!isSource || target.split(path.sep).includes('node_modules')) return [];
    const implementation = target.replace(/\.d\.([cm]?)ts$/, '.$1js');
    return implementation !== target && fs.existsSync(implementation)
      ? [target, implementation]
      : [target];
  }
}

function findSource(
  module: EcmaScriptModule,
  entry: StaticExportEntry,
  name: string,
): ImportedBinding | null {
  const specifier = entry.moduleRequest?.value;
  if (entry.exportName.kind === 'None') {
    return specifier && name !== DEFAULT_EXPORT ? { specifier, names: [name] } : null;
  }

  const exportName =
    entry.exportName.kind === 'Default' ? DEFAULT_EXPORT : (entry.exportName.name ?? '');
  const isRequested =
    exportName === name || (name === EVERY_NAMED_EXPORT && exportName !== DEFAULT_EXPORT);
  if (!isRequested) return null;
  if (!specifier) return findImport(module, entry.localName.name);
  return { specifier, names: namesOf(entry.importName.kind, entry.importName.name) };
}

function findImport(module: EcmaScriptModule, localName: string | null): ImportedBinding | null {
  for (const statement of module.staticImports) {
    const entry = statement.entries.find((candidate) => candidate.localName.value === localName);
    if (entry) {
      return {
        specifier: statement.moduleRequest.value,
        names: namesOf(entry.importName.kind, entry.importName.name),
      };
    }
  }
  return null;
}

function namesOf(kind: string, name: string | null): string[] {
  if (kind === 'Name' && name) return [name];
  if (kind === 'Default') return [DEFAULT_EXPORT];
  return [EVERY_NAMED_EXPORT, DEFAULT_EXPORT];
}
