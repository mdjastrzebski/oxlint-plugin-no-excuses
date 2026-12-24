import fs from 'node:fs';
import path from 'node:path';
import {
  ADVICE,
  findConfiguredEntries,
  findPackageEntries,
  isTypeScriptSource,
  readManifest,
  type EntryFiles,
} from './entry-files.ts';
import { buildExportGraph, type ExportGraph } from './export-graph.ts';

type Result = ExportGraph | { problem: string };

interface PackageLookup {
  packageFile: string | null;
  checkedAt: number;
}

interface CachedResult {
  result: Result;
  checkedAt: number;
  fingerprint: string;
  graph: ExportGraph | null;
}

const RECHECK_AFTER_MS = 2000;

const cache = new Map<string, CachedResult>();
const packageFiles = new Map<string, PackageLookup>();

export function findPublicExports(file: string, entries: string[] | null, cwd: string): Result {
  if (entries) {
    const key = JSON.stringify([cwd, entries]);
    return readCached(key, () => findConfiguredEntries(entries, cwd));
  }

  const packageFile = findPackageFile(path.dirname(file));
  if (!packageFile) {
    return {
      problem: `no package.json with a name found for ${file}. Set the option \`entries\`.`,
    };
  }
  const result = readCached(packageFile, () => findPackageEntries(packageFile));
  if (isTypeScriptSource(file) && 'publicExports' in result && exportsOnlyJavaScript(result)) {
    return {
      problem: `${packageFile} exports only JavaScript, but this file is TypeScript. ${ADVICE}`,
    };
  }
  return result;
}

function exportsOnlyJavaScript({ publicExports }: ExportGraph): boolean {
  return ![...publicExports.keys()].some(isTypeScriptSource);
}

function readCached(key: string, findEntries: () => EntryFiles): Result {
  const cached = cache.get(key);
  if (cached && isRecent(cached.checkedAt)) return cached.result;

  const entryFiles = findEntries();
  if (cached && isCurrent(cached, entryFiles)) {
    cached.checkedAt = performance.now();
    return cached.result;
  }

  const graph = 'files' in entryFiles ? buildGraph(entryFiles.files) : null;
  const result = graph ?? (entryFiles as { problem: string });
  const fingerprint = fingerprintOf(entryFiles, graph);
  cache.set(key, { result, graph, fingerprint, checkedAt: performance.now() });
  return result;
}

function buildGraph(files: string[]): ExportGraph {
  const graph = buildExportGraph(files);
  if (graph.unresolvedReExports.length === 0) return graph;

  const checkedPackages = files.map(packageNameOf);
  const unresolvedReExports = graph.unresolvedReExports.filter(
    (specifier) => !checkedPackages.some((name) => name && `${specifier}/`.startsWith(`${name}/`)),
  );
  return { ...graph, unresolvedReExports };
}

function packageNameOf(file: string): string | undefined {
  const packageFile = findPackageFile(path.dirname(file));
  return packageFile ? readManifest(packageFile)?.name : undefined;
}

function isRecent(checkedAt: number): boolean {
  return performance.now() - checkedAt < RECHECK_AFTER_MS;
}

function isCurrent(cached: CachedResult, entryFiles: EntryFiles): boolean {
  if (cached.graph?.hasUnresolvedImports) return false;
  return cached.fingerprint === fingerprintOf(entryFiles, cached.graph);
}

function fingerprintOf(entryFiles: EntryFiles, graph: ExportGraph | null): string {
  const modifiedTimes = graph?.readFiles.map(
    (file) => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs,
  );
  return JSON.stringify([entryFiles, modifiedTimes]);
}

function findPackageFile(directory: string): string | null {
  const known = packageFiles.get(directory);
  if (known && isRecent(known.checkedAt)) {
    const { packageFile } = known;
    if (!packageFile || fs.existsSync(packageFile)) return packageFile;
  }

  const packageFile = searchPackageFile(directory);
  packageFiles.set(directory, { packageFile, checkedAt: performance.now() });
  return packageFile;
}

function searchPackageFile(directory: string): string | null {
  const candidate = path.join(directory, 'package.json');
  if (hasPackageName(candidate)) return candidate;
  const parent = path.dirname(directory);
  return parent === directory ? null : searchPackageFile(parent);
}

function hasPackageName(file: string): boolean {
  return Boolean(readManifest(file)?.name);
}
