import type { ESTree } from '@oxlint/plugins';

export const EVERY_NAMED_EXPORT = '*';
export const DEFAULT_EXPORT = 'default';

export type UsedType =
  | { kind: 'name'; root: string; members: string[]; isValue: boolean }
  | { kind: 'import'; specifier: string; members: string[] };

export interface PublicStatements {
  statements: ReadonlySet<ESTree.Statement>;
  privateDeclarators: ReadonlySet<ESTree.Node>;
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

const VALUE_DECLARATIONS = new Set([
  'VariableDeclaration',
  'FunctionDeclaration',
  'TSDeclareFunction',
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
  needsUsedTypes: (internalStatements: ESTree.Statement[]) => boolean = () => true,
): PublicStatements {
  const localNames = findExportedLocals(program, exportedNames);
  const statements = new Set(
    program.body.filter((statement) => isPublicStatement(statement, exportedNames, localNames)),
  );
  const privateDeclarators = new Set<ESTree.Node>(
    program.body.flatMap((statement) =>
      findPrivateDeclarators(statement, exportedNames, localNames),
    ),
  );
  const localTypes = groupByName(program, TYPE_DECLARATIONS);
  const localValues = groupByName(program, VALUE_DECLARATIONS);

  const outsideTypes: UsedType[] = [];
  const locals = new Set([...localTypes.values(), ...localValues.values()].flat());
  const internalStatements = [...locals].filter(
    (statement) =>
      !statements.has(statement) ||
      declaratorsOf(statement).some((declarator) => privateDeclarators.has(declarator)),
  );
  if (!needsUsedTypes(internalStatements)) {
    return { statements, privateDeclarators, outsideTypes };
  }

  const pending = new Set<ESTree.Node>(statements);
  for (const node of pending) addUsedTypes(node, isDeclarationFile);
  return { statements, privateDeclarators, outsideTypes };

  function addUsedTypes(node: ESTree.Node, isInAmbient: boolean): void {
    const isAmbient = isInAmbient || isAmbientNode(node);
    const used = usedType(node);
    const local = used?.kind === 'name' ? findLocal(used) : undefined;
    if (used?.kind === 'name' && local)
      for (const statement of local) addPublic(statement, used.root);
    else if (used) outsideTypes.push(used);
    for (const child of publicChildren(node, isAmbient)) {
      if (!isPrivate(child) && !privateDeclarators.has(child)) addUsedTypes(child, isAmbient);
    }
  }

  function addPublic(statement: ESTree.Statement, name: string): void {
    statements.add(statement);
    pending.add(statement);
    for (const declarator of declaratorsOf(statement)) {
      if (boundNames(declarator.id).includes(name) && privateDeclarators.delete(declarator)) {
        pending.add(declarator);
      }
    }
  }

  function findLocal({ root, isValue }: { root: string; isValue: boolean }) {
    return (isValue ? localValues : localTypes).get(root);
  }
}

function usedType(node: ESTree.Node): UsedType | null {
  if (node.type === 'TSImportType') {
    return { kind: 'import', specifier: node.source.value, members: namesIn(node.qualifier) };
  }
  const [root, ...members] = namesIn(typeExpressionOf(node));
  if (root === undefined) return null;
  return { kind: 'name', root, members, isValue: node.type === 'TSTypeQuery' };
}

function typeExpressionOf(node: ESTree.Node): ESTree.Node | null {
  switch (node.type) {
    case 'TSTypeReference':
      return node.typeName;
    case 'TSTypeQuery':
      return node.exprName;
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

function groupByName(
  program: ESTree.Program,
  declarationTypes: ReadonlySet<string>,
): Map<string, ESTree.Statement[]> {
  const groups = new Map<string, ESTree.Statement[]>();
  for (const statement of program.body) {
    const declaration = declarationOf(statement);
    if (!declaration || !declarationTypes.has(declaration.type)) continue;
    for (const name of declaredNames(declaration)) {
      groups.set(name, [...(groups.get(name) ?? []), statement]);
    }
  }
  return groups;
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

function findPrivateDeclarators(
  statement: ESTree.Statement,
  exportedNames: ReadonlySet<string>,
  localNames: ReadonlySet<string>,
): ESTree.VariableDeclarator[] {
  const isExport = statement.type === 'ExportNamedDeclaration';
  return declaratorsOf(statement).filter(
    ({ id }) =>
      !boundNames(id).some(
        (name) => localNames.has(name) || (isExport && isExported(name, exportedNames)),
      ),
  );
}

function declarationOf(statement: ESTree.Statement): ESTree.Node | null {
  const isExport =
    statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration';
  return isExport ? statement.declaration : statement;
}

function declaratorsOf(statement: ESTree.Statement): ESTree.VariableDeclarator[] {
  const declaration = declarationOf(statement);
  return declaration?.type === 'VariableDeclaration' ? declaration.declarations : [];
}

function defaultExportOf(statement: ESTree.Node): ESTree.Node | null {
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
  const object = exportedObjectOf(node);
  if (object) children.push(object);
  return children;

  function addPublic(value: unknown): void {
    if (isNode(value) && !isImplementation(value)) children.push(value);
  }
}

function exportedObjectOf(node: ESTree.Node): ESTree.Node | null {
  const value = unwrapType(exportedValueOf(node));
  return value?.type === 'ObjectExpression' ? value : null;
}

function exportedValueOf(node: ESTree.Node): ESTree.Node | null {
  if (node.type === 'VariableDeclarator') return node.id.type === 'Identifier' ? node.init : null;
  return defaultExportOf(node);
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
