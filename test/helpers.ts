import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
import type { NoCommentsOptions } from '../src/options.ts';

const PROJECT = path.resolve(import.meta.dirname, '..');
const OXLINT = path.join(PROJECT, 'node_modules/oxlint/bin/oxlint');
const PLUGIN = path.join(PROJECT, 'src/index.ts');

const MESSAGES = {
  'Comment not allowed': 'comment',
  'JSDoc not allowed here: this item does not seem': 'unresolved',
  'JSDoc not allowed': 'jsdoc',
  'Directive without': 'reason',
  'Comment does not follow': 'template',
  'Cannot check JSDoc': 'entries',
};

export interface Problem {
  file: string;
  line: number;
  kind: string;
  message: string;
}

export function createProject(files: Record<string, string>): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'no-excuses-')));
  after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeFiles(root, files);
  return root;
}

export function writeFiles(root: string, files: Record<string, string>): void {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

export function lint(files: Record<string, string>, options?: NoCommentsOptions): Problem[] {
  const { problems, output } = runOxlint(createProject(files), options);
  if (!problems) throw new Error(output);
  return problems;
}

export function runOxlint(
  root: string,
  options?: object,
  target = '.',
): { problems: Problem[] | null; output: string } {
  const config = path.join(root, '.oxlintrc.json');
  fs.writeFileSync(
    config,
    JSON.stringify({
      jsPlugins: [PLUGIN],
      categories: { correctness: 'off' },
      rules: { 'no-excuses/no-comments': options ? ['error', options] : 'error' },
    }),
  );
  const result = spawnSync(process.execPath, [OXLINT, '-c', config, '-f', 'json', target], {
    cwd: root,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: root },
  });
  const output = result.stdout + result.stderr;
  if (!result.stdout.trimStart().startsWith('{')) return { problems: null, output };

  const { diagnostics } = JSON.parse(result.stdout) as {
    diagnostics: { message: string; filename: string; labels: { span: { line: number } }[] }[];
  };
  const problems = diagnostics.map(({ message, filename, labels }) => ({
    file: filename,
    line: labels[0]?.span.line ?? 0,
    kind: kindOf(message),
    message,
  }));
  problems.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  return { problems, output };
}

export function summarize(problems: Problem[]): string[] {
  return problems.map(({ file, line, kind }) => `${file}:${line} ${kind}`);
}

export function expectedProblems(files: Record<string, string>): string[] {
  return Object.entries(files)
    .flatMap(([file, content]) =>
      content.split('\n').flatMap((text, index) => {
        const kind = /BAD-(\w+)/.exec(text)?.[1];
        return kind ? [{ file, line: index + 1, kind, message: '' }] : [];
      }),
    )
    .toSorted((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
    .map(({ file, line, kind }) => `${file}:${line} ${kind}`);
}

function kindOf(message: string): string {
  const match = Object.entries(MESSAGES).find(([start]) => message.startsWith(start));
  return match?.[1] ?? message;
}
