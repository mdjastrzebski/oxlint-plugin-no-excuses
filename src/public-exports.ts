import fs from 'node:fs';
import path from 'node:path';
import {
  ADVICE,
  findConfiguredEntries,
  findPackageEntries,
  isTypeScriptSource,
  type EntryFiles,
} from './entry-files.ts';
import { buildExportGraph, type ExportGraph, type PublicExports } from './export-graph.ts';

type Result = { publicExports: PublicExports } | { problem: string };

interface CachedResult {
  result: Result;
  checkedAt: number;
  fingerprint: string;
  graph: ExportGraph | null;
}

const RECHECK_AFTER_MS = 2000;

const cache = new Map<string, CachedResult>();
const packageFiles = new Map<string, string | null>();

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

function exportsOnlyJavaScript({ publicExports }: { publicExports: PublicExports }): boolean {
  return ![...publicExports.keys()].some(isTypeScriptSource);
}

function readCached(key: string, findEntries: () => EntryFiles): Result {
  const cached = cache.get(key);
  if (cached && performance.now() - cached.checkedAt < RECHECK_AFTER_MS) return cached.result;

  const entryFiles = findEntries();
  if (cached && isCurrent(cached, entryFiles)) {
    cached.checkedAt = performance.now();
    return cached.result;
  }

  const graph = 'files' in entryFiles ? buildExportGraph(entryFiles.files) : null;
  const result = graph ? { publicExports: graph.publicExports } : (entryFiles as Result);
  const fingerprint = fingerprintOf(entryFiles, graph);
  cache.set(key, { result, graph, fingerprint, checkedAt: performance.now() });
  return result;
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
  if (known !== undefined) return known;

  const candidate = path.join(directory, 'package.json');
  const parent = path.dirname(directory);
  let found: string | null = null;
  if (hasPackageName(candidate)) found = candidate;
  else if (parent !== directory) found = findPackageFile(parent);
  packageFiles.set(directory, found);
  return found;
}

function hasPackageName(file: string): boolean {
  return fs.existsSync(file) && Boolean(JSON.parse(fs.readFileSync(file, 'utf8')).name);
}
