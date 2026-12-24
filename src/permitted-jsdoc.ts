import type { Comment, ESTree, SourceCode } from '@oxlint/plugins';
import { isJsDoc } from './exceptions.ts';
import { DEFAULT_EXPORT, EVERY_NAMED_EXPORT } from './export-graph.ts';

type AnyNode = ESTree.Node & {
  accessibility?: string | null;
  key?: ESTree.Node;
};

const MEMBERS = new Set([
  'PropertyDefinition',
  'MethodDefinition',
  'AccessorProperty',
  'TSAbstractPropertyDefinition',
  'TSAbstractMethodDefinition',
  'TSAbstractAccessorProperty',
  'TSParameterProperty',
  'TSPropertySignature',
  'TSMethodSignature',
  'TSIndexSignature',
  'TSCallSignatureDeclaration',
  'TSConstructSignatureDeclaration',
  'TSEnumMember',
]);

const PUBLIC_EXPRESSIONS = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'TSEmptyBodyFunctionExpression',
  'ClassExpression',
]);

export function findPermittedJsDoc(
  sourceCode: SourceCode,
  program: ESTree.Program,
  exportedNames: ReadonlySet<string>,
  candidates: Comment[],
): Set<number> {
  const permitted = new Set<number>();
  const localNames = findExportedLocals(program, exportedNames);

  permitModuleDoc();
  for (const statement of program.body) {
    if (isPublicStatement(statement, exportedNames, localNames)) {
      permitBefore(statement);
      permitMembers(statement);
    }
  }
  return permitted;

  function permitModuleDoc(): void {
    if (!exportedNames.has(EVERY_NAMED_EXPORT)) return;
    const moduleDoc = sourceCode
      .getAllComments()
      .find(
        (comment) => isJsDoc(comment) && /@(?:packageDocumentation|module)\b/.test(comment.value),
      );
    const codeStart = program.body[0]?.range[0] ?? Infinity;
    if (moduleDoc && moduleDoc.range[0] < codeStart) permitted.add(moduleDoc.range[0]);
  }

  function permitBefore(node: ESTree.Node): void {
    const jsDoc = sourceCode.getCommentsBefore(firstPartOf(node)).findLast(isJsDoc);
    if (jsDoc) permitted.add(jsDoc.range[0]);
  }

  function permitMembers(node: ESTree.Node): void {
    if (!containsAny(node, candidates)) return;
    for (const child of publicChildren(node)) {
      if (isPrivate(child)) continue;
      if (MEMBERS.has(child.type) || node.type === 'TSModuleBlock') permitBefore(child);
      permitMembers(child);
    }
  }
}

function findExportedLocals(
  program: ESTree.Program,
  exportedNames: ReadonlySet<string>,
): Set<string> {
  const locals = new Set<string>();
  for (const statement of program.body) {
    if (statement.type === 'ExportNamedDeclaration' && !statement.source) {
      for (const { exported, local } of statement.specifiers) {
        const exportedName = exported.type === 'Literal' ? exported.value : exported.name;
        if (isExported(exportedName, exportedNames) && local.type === 'Identifier') {
          locals.add(local.name);
        }
      }
    }
    const value = defaultExportOf(statement);
    if (value?.type === 'Identifier' && exportedNames.has(DEFAULT_EXPORT)) locals.add(value.name);
  }
  return locals;
}

function isPublicStatement(
  statement: ESTree.Statement,
  exportedNames: ReadonlySet<string>,
  localNames: ReadonlySet<string>,
): boolean {
  if (defaultExportOf(statement)) return exportedNames.has(DEFAULT_EXPORT);
  if (statement.type === 'ExportNamedDeclaration') {
    return declaredNames(statement.declaration).some(
      (name) => localNames.has(name) || isExported(name, exportedNames),
    );
  }
  return declaredNames(statement).some((name) => localNames.has(name));
}

function defaultExportOf(statement: ESTree.Statement): ESTree.Node | null {
  if (statement.type === 'ExportDefaultDeclaration') return statement.declaration;
  if (statement.type === 'TSExportAssignment') return statement.expression;
  return null;
}

function isExported(name: string, exportedNames: ReadonlySet<string>): boolean {
  if (exportedNames.has(name)) return true;
  return name !== DEFAULT_EXPORT && exportedNames.has(EVERY_NAMED_EXPORT);
}

function declaredNames(node: ESTree.Node | null): string[] {
  if (!node) return [];
  if (node.type === 'VariableDeclaration') {
    return node.declarations.flatMap(({ id }) => boundNames(id));
  }
  const id = 'id' in node ? node.id : null;
  return id && typeof id === 'object' && 'name' in id && typeof id.name === 'string'
    ? [id.name]
    : [];
}

function boundNames(pattern: ESTree.Node | null): string[] {
  switch (pattern?.type) {
    case 'Identifier':
      return [pattern.name];
    case 'ObjectPattern':
      return pattern.properties.flatMap((property) =>
        boundNames(property.type === 'RestElement' ? property : property.value),
      );
    case 'ArrayPattern':
      return pattern.elements.flatMap(boundNames);
    case 'AssignmentPattern':
      return boundNames(pattern.left);
    case 'RestElement':
      return boundNames(pattern.argument);
    default:
      return [];
  }
}

function publicChildren(node: ESTree.Node): ESTree.Node[] {
  if (node.type === 'TSModuleBlock') {
    return node.body.filter((statement) => statement.type === 'ExportNamedDeclaration');
  }
  const children: ESTree.Node[] = [];
  for (const [key, value] of Object.entries(node)) {
    if (key === 'parent') continue;
    for (const child of Array.isArray(value) ? value : [value]) {
      if (isNode(child) && !isImplementation(child)) children.push(child);
    }
  }
  return children;
}

function containsAny(node: ESTree.Node, sortedComments: Comment[]): boolean {
  let low = 0;
  let high = sortedComments.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sortedComments[middle]!.range[0] < node.range[0]) low = middle + 1;
    else high = middle;
  }
  const next = sortedComments[low];
  return next !== undefined && next.range[1] <= node.range[1];
}

function isImplementation({ type }: ESTree.Node): boolean {
  if (type === 'BlockStatement' || type === 'StaticBlock') return true;
  return type.endsWith('Expression') && !PUBLIC_EXPRESSIONS.has(type);
}

function firstPartOf(node: ESTree.Node): ESTree.Node {
  const declaration = 'declaration' in node ? node.declaration : null;
  const decorated = declaration ?? node;
  const decorator = 'decorators' in decorated ? decorated.decorators?.[0] : undefined;
  return decorator && decorator.range[0] < node.range[0] ? decorator : node;
}

function isNode(value: unknown): value is ESTree.Node {
  return typeof value === 'object' && value !== null && 'type' in value && 'range' in value;
}

function isPrivate(node: AnyNode): boolean {
  return node.accessibility === 'private' || node.key?.type === 'PrivateIdentifier';
}
