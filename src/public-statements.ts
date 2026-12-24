import type { ESTree } from '@oxlint/plugins';

export const EVERY_NAMED_EXPORT = '*';
export const DEFAULT_EXPORT = 'default';

export type UsedType =
  | { kind: 'name'; root: string; member: string | null }
  | { kind: 'import'; specifier: string; member: string | null };

export interface PublicStatements {
  statements: ReadonlySet<ESTree.Statement>;
  outsideTypes: UsedType[];
}

type AnyNode = ESTree.Node & {
  accessibility?: string | null;
  key?: ESTree.Node;
};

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

export function findPublicStatements(
  program: ESTree.Program,
  exportedNames: ReadonlySet<string>,
  isDeclarationFile: boolean,
  needsUsedTypes: (internalTypes: ESTree.Statement[]) => boolean = () => true,
): PublicStatements {
  const localNames = findExportedLocals(program, exportedNames);
  const statements = new Set(
    program.body.filter((statement) => isPublicStatement(statement, exportedNames, localNames)),
  );
  const localTypes = new Map<string, ESTree.Statement[]>();
  for (const statement of program.body) {
    const name = declaredTypeName(statement);
    if (name) localTypes.set(name, [...(localTypes.get(name) ?? []), statement]);
  }

  const outsideTypes: UsedType[] = [];
  const internalTypes = [...localTypes.values()].flat().filter((type) => !statements.has(type));
  if (!needsUsedTypes(internalTypes)) return { statements, outsideTypes };

  for (const statement of statements) addUsedTypes(statement, isDeclarationFile);
  return { statements, outsideTypes };

  function addUsedTypes(node: ESTree.Node, isInAmbient: boolean): void {
    const isAmbient = isInAmbient || isAmbientNode(node);
    const used = usedType(node);
    const local = used?.kind === 'name' ? localTypes.get(used.root) : undefined;
    if (local) for (const statement of local) statements.add(statement);
    else if (used) outsideTypes.push(used);
    for (const child of publicChildren(node, isAmbient)) {
      if (!isPrivate(child)) addUsedTypes(child, isAmbient);
    }
  }
}

function usedType(node: ESTree.Node): UsedType | null {
  if (node.type === 'TSImportType') {
    const [member = null] = namesIn(node.qualifier);
    return { kind: 'import', specifier: node.source.value, member };
  }
  const [root, member = null] = namesIn(typeExpressionOf(node));
  return root === undefined ? null : { kind: 'name', root, member };
}

function typeExpressionOf(node: ESTree.Node): ESTree.Node | null {
  switch (node.type) {
    case 'TSTypeReference':
      return node.typeName;
    case 'TSInterfaceHeritage':
    case 'TSClassImplements':
      return node.expression;
    case 'ClassDeclaration':
    case 'ClassExpression':
      return node.superClass;
    default:
      return null;
  }
}

function declaredTypeName(statement: ESTree.Statement): string | null {
  const declaration =
    statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
  return declaration && TYPE_DECLARATIONS.has(declaration.type)
    ? (declaredNames(declaration)[0] ?? null)
    : null;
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

export function nameOf(node: ESTree.ModuleExportName): string {
  return node.type === 'Literal' ? node.value : node.name;
}

export function isExported(name: string, exportedNames: ReadonlySet<string>): boolean {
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
  return namesIn(node)[0] ?? null;
}

function namesIn(node: ESTree.Node | null): string[] {
  if (node?.type === 'Identifier') return [node.name];
  if (node?.type === 'TSQualifiedName') return joinNames(node.left, node.right);
  if (node?.type === 'MemberExpression') return joinNames(node.object, node.property);
  return [];
}

function joinNames(parent: ESTree.Node, member: ESTree.Node): string[] {
  const names = namesIn(parent);
  return names.length === 0 ? [] : [...names, ...namesIn(member)];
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

export function publicChildren(node: ESTree.Node, isAmbient: boolean): ESTree.Node[] {
  if (node.type === 'TSModuleBlock') {
    const exportsEachMember = isAmbient && !node.body.some(isExportList);
    return exportsEachMember
      ? node.body
      : node.body.filter((statement) => statement.type === 'ExportNamedDeclaration');
  }
  const children: ESTree.Node[] = [];
  for (const key in node) {
    if (key === 'parent') continue;
    const value: unknown = node[key as keyof typeof node];
    if (Array.isArray(value)) value.forEach(addPublic);
    else addPublic(value);
  }
  return children;

  function addPublic(value: unknown): void {
    if (isNode(value) && !isImplementation(value)) children.push(value);
  }
}

export function isAmbientNode(node: ESTree.Node): boolean {
  return 'declare' in node && node.declare === true;
}

function isExportList(statement: ESTree.Node): boolean {
  return statement.type === 'ExportNamedDeclaration' && !statement.declaration;
}

function isImplementation({ type }: ESTree.Node): boolean {
  if (type === 'BlockStatement' || type === 'StaticBlock') return true;
  if (type === 'TemplateLiteral' || type.startsWith('JSX')) return true;
  return type.endsWith('Expression') && !PUBLIC_EXPRESSIONS.has(type);
}

function isNode(value: unknown): value is ESTree.Node {
  return (
    typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string'
  );
}

export function isPrivate(node: AnyNode): boolean {
  return node.accessibility === 'private' || node.key?.type === 'PrivateIdentifier';
}
