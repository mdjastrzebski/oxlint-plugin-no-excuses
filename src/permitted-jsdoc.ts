import type { Comment, ESTree, SourceCode } from '@oxlint/plugins';
import { isJsDoc } from './exceptions.ts';
import {
  EVERY_NAMED_EXPORT,
  findPublicStatements,
  isAmbientNode,
  isExported,
  isPrivate,
  nameOf,
  publicChildren,
} from './public-statements.ts';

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

export function findPermittedJsDoc(
  sourceCode: SourceCode,
  program: ESTree.Program,
  exportedNames: ReadonlySet<string>,
  candidates: Comment[],
  isDeclarationFile: boolean,
): Set<number> {
  const permitted = new Set<number>();

  permitModuleDoc();
  const { statements, privateDeclarators } = findPublicStatements(
    program,
    exportedNames,
    isDeclarationFile,
    (internalStatements) => internalStatements.some(hasJsDoc),
  );
  for (const statement of statements) {
    permitBefore(statement);
    permitSpecifiers(statement);
    permitMembers(statement, isDeclarationFile);
  }
  return permitted;

  function hasJsDoc(statement: ESTree.Statement): boolean {
    const index = program.body.indexOf(statement);
    const start = program.body[index - 1]?.range[1] ?? 0;
    return hasCommentIn([start, statement.range[1]], candidates);
  }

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

  function permitMembers(node: ESTree.Node, isInAmbient: boolean): void {
    if (!hasCommentIn(node.range, candidates)) return;
    const isAmbient = isInAmbient || isAmbientNode(node);
    const parameters = parametersOf(node);
    for (const child of publicChildren(node, isAmbient)) {
      if (isPrivate(child) || privateDeclarators.has(child)) continue;
      const isMember =
        MEMBERS.has(child.type) ||
        node.type === 'TSModuleBlock' ||
        (node.type === 'ObjectExpression' && child.type === 'Property');
      if (isMember || parameters.includes(child)) permitBefore(child);
      permitMembers(child, isAmbient);
    }
  }
}

function parametersOf(node: ESTree.Node): ESTree.Node[] {
  if (node.type === 'TSTypeParameterDeclaration') return [];
  if (node.type === 'TSTypeParameterInstantiation') return [];
  return 'params' in node ? node.params : [];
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

function firstPartOf(node: ESTree.Node): ESTree.Node {
  const declaration = 'declaration' in node ? node.declaration : null;
  const decorated = declaration ?? node;
  const decorator = 'decorators' in decorated ? decorated.decorators?.[0] : undefined;
  return decorator && decorator.range[0] < node.range[0] ? decorator : node;
}
