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
  'VariableDeclarator',
]);

const TYPE_DECLARATIONS = new Set([
  'TSInterfaceDeclaration',
  'TSTypeAliasDeclaration',
  'TSEnumDeclaration',
  'TSModuleDeclaration',
  'ClassDeclaration',
]);

const PUBLIC_EXPRESSIONS = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'TSEmptyBodyFunctionExpression',
  'ClassExpression',
]);

const TYPE_WRAPPERS = new Set([
  'ParenthesizedExpression',
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

export function findPermittedJsDoc(
  sourceCode: SourceCode,
  program: ESTree.Program,
  exportedNames: ReadonlySet<string>,
  candidates: Comment[],
  isDeclarationFile: boolean,
): Set<number> {
  const permitted = new Set<number>();

  permitModuleDoc();
  const publicStatements = findPublicStatements(
    program,
    exportedNames,
    candidates,
    isDeclarationFile,
  );
  for (const statement of publicStatements) {
    permitBefore(statement);
    permitSpecifiers(statement);
    permitMembers(statement);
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

  function permitSpecifiers(statement: ESTree.Statement): void {
    if (statement.type !== 'ExportNamedDeclaration') return;
    for (const specifier of statement.specifiers) {
      if (isExported(nameOf(specifier.exported), exportedNames)) permitBefore(specifier);
    }
  }

  function permitMembers(node: ESTree.Node): void {
    if (!hasCommentIn(node.range, candidates)) return;
    const parameters = parametersOf(node);
    for (const child of publicChildren(node, isDeclarationFile)) {
      if (isPrivate(child)) continue;
      const isMember = MEMBERS.has(child.type) || node.type === 'TSModuleBlock';
      if (isMember || parameters.includes(child)) permitBefore(child);
      permitMembers(child);
    }
  }
}

function findPublicStatements(
  program: ESTree.Program,
  exportedNames: ReadonlySet<string>,
  candidates: Comment[],
  isDeclarationFile: boolean,
): ReadonlySet<ESTree.Statement> {
  const localNames = findExportedLocals(program, exportedNames);
  const publicStatements = new Set(
    program.body.filter((statement) => isPublicStatement(statement, exportedNames, localNames)),
  );
  const otherTypes = new Map<string, ESTree.Statement[]>();
  let hasDocumentedTypes = false;
  let previousEnd = 0;
  for (const statement of program.body) {
    const name = publicStatements.has(statement) ? null : declaredTypeName(statement);
    if (name) {
      otherTypes.set(name, [...(otherTypes.get(name) ?? []), statement]);
      hasDocumentedTypes ||= hasCommentIn([previousEnd, statement.range[1]], candidates);
    }
    previousEnd = statement.range[1];
  }
  if (!hasDocumentedTypes) return publicStatements;

  for (const statement of publicStatements) {
    if (otherTypes.size === 0) break;
    addUsedTypes(statement);
  }
  return publicStatements;

  function addUsedTypes(node: ESTree.Node): void {
    const name = usedTypeName(node);
    if (name) {
      for (const statement of otherTypes.get(name) ?? []) publicStatements.add(statement);
      otherTypes.delete(name);
    }
    for (const child of publicChildren(node, isDeclarationFile)) {
      if (!isPrivate(child)) addUsedTypes(child);
    }
  }
}

function declaredTypeName(statement: ESTree.Statement): string | null {
  const declaration =
    statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
  return declaration && TYPE_DECLARATIONS.has(declaration.type)
    ? (declaredNames(declaration)[0] ?? null)
    : null;
}

function usedTypeName(node: ESTree.Node): string | null {
  let type: ESTree.Node | null = null;
  if (node.type === 'TSTypeReference') type = node.typeName;
  if (node.type === 'TSInterfaceHeritage' || node.type === 'TSClassImplements') {
    type = node.expression;
  }
  if (node.type === 'ClassDeclaration' || node.type === 'ClassExpression') type = node.superClass;
  return leftmostName(type);
}

function findExportedLocals(
  program: ESTree.Program,
  exportedNames: ReadonlySet<string>,
): Set<string> {
  const locals = new Set<string>();
  for (const statement of program.body) {
    if (statement.type === 'ExportNamedDeclaration' && !statement.source) {
      for (const { exported, local } of statement.specifiers) {
        if (isExported(nameOf(exported), exportedNames) && local.type === 'Identifier') {
          locals.add(local.name);
        }
      }
    }
    const value = unwrapType(defaultExportOf(statement));
    if (value?.type === 'Identifier' && exportedNames.has(DEFAULT_EXPORT)) locals.add(value.name);
  }
  return locals;
}

function isPublicStatement(
  statement: ESTree.Statement,
  exportedNames: ReadonlySet<string>,
  localNames: ReadonlySet<string>,
): boolean {
  if (isAugmentation(statement)) return true;
  if (defaultExportOf(statement)) return exportedNames.has(DEFAULT_EXPORT);
  if (statement.type === 'ExportNamedDeclaration') {
    return (
      statement.specifiers.some(({ exported }) => isExported(nameOf(exported), exportedNames)) ||
      declaredNames(statement.declaration).some(
        (name) => localNames.has(name) || isExported(name, exportedNames),
      )
    );
  }
  if (statement.type === 'ExportAllDeclaration') {
    return statement.exported !== null && isExported(nameOf(statement.exported), exportedNames);
  }
  return declaredNames(statement).some((name) => localNames.has(name));
}

function defaultExportOf(statement: ESTree.Statement): ESTree.Node | null {
  if (statement.type === 'ExportDefaultDeclaration') return statement.declaration;
  if (statement.type === 'TSExportAssignment') return statement.expression;
  return null;
}

function isAugmentation(statement: ESTree.Statement): boolean {
  if (statement.type !== 'TSModuleDeclaration') return false;
  return statement.kind === 'global' || statement.id.type === 'Literal';
}

function unwrapType(node: ESTree.Node | null): ESTree.Node | null {
  let value = node;
  while (value && TYPE_WRAPPERS.has(value.type) && 'expression' in value) {
    value = value.expression as ESTree.Node;
  }
  return value;
}

function nameOf(node: ESTree.ModuleExportName): string {
  return node.type === 'Literal' ? node.value : node.name;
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
  const id = 'id' in node && typeof node.id === 'object' ? node.id : null;
  const name = leftmostName(id);
  return name === null ? [] : [name];
}

function leftmostName(node: ESTree.Node | null): string | null {
  let first = node;
  while (first?.type === 'TSQualifiedName' || first?.type === 'MemberExpression') {
    first = first.type === 'TSQualifiedName' ? first.left : first.object;
  }
  return first?.type === 'Identifier' ? first.name : null;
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

function publicChildren(node: ESTree.Node, isDeclarationFile: boolean): ESTree.Node[] {
  if (node.type === 'TSModuleBlock') {
    const exportsEachMember =
      (isDeclarationFile || isDeclared(node)) && !node.body.some(isExportList);
    return exportsEachMember
      ? node.body
      : node.body.filter((statement) => statement.type === 'ExportNamedDeclaration');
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

function parametersOf(node: ESTree.Node): ESTree.Node[] {
  if (node.type === 'TSTypeParameterDeclaration') return [];
  if (node.type === 'TSTypeParameterInstantiation') return [];
  return 'params' in node ? node.params : [];
}

function isDeclared(node: ESTree.Node | null): boolean {
  if (!node) return false;
  return ('declare' in node && node.declare === true) || isDeclared(node.parent);
}

function isExportList(statement: ESTree.Node): boolean {
  return statement.type === 'ExportNamedDeclaration' && !statement.declaration;
}

function hasCommentIn([start, end]: [number, number], sortedComments: Comment[]): boolean {
  let low = 0;
  let high = sortedComments.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sortedComments[middle]!.range[0] < start) low = middle + 1;
    else high = middle;
  }
  const next = sortedComments[low];
  return next !== undefined && next.range[1] <= end;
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
