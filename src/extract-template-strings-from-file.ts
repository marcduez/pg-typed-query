import fs from "node:fs"
import ts from "typescript"

const TEMPLATE_STRING_PREFIX_LENGTH = 4

export const extractTemplateStringsFromFile = async (path: string) => {
  const sourceCode = await fs.promises.readFile(path, "utf-8")
  const sourceFile = ts.createSourceFile(
    path,
    sourceCode,
    ts.ScriptTarget.ES2022,
    true,
  )

  const results: {
    resultFields: { name: string; isNotNull: boolean }[]
    startPosition: number
    text: string
    variableName: string | null
  }[] = []
  const visit = (node: ts.Node) => {
    if (
      ts.isTaggedTemplateExpression(node) &&
      node.tag.getText(sourceFile) === "sql"
    ) {
      // Strip backticks.
      const text = node.template.getText(sourceFile).slice(1, -1)

      // Get position in file of template string.
      // Position is node start position, plus length of "sql`".
      const startPosition =
        node.getStart(sourceFile) + TEMPLATE_STRING_PREFIX_LENGTH

      let variableName = extractNameDirective(text)
      if (!variableName) {
        // Climb the node tree to find the variable declaration
        let currentParent = node.parent
        while (currentParent) {
          if (ts.isVariableDeclaration(currentParent)) {
            variableName = currentParent.name.getText(sourceFile)
            break
          }
          currentParent = currentParent.parent
        }
      }

      results.push({
        resultFields:
          // Get fields in @notNull directives.
          extractNotNullDirectives(text)
            .map(s => ({
              name: s,
              isNotNull: true,
            }))
            // Add fields in @null directives.
            .concat(
              extractNullDirectives(text).map(s => ({
                name: s,
                isNotNull: false,
              })),
            )
            // Remove duplicate fields.
            .filter(
              (item, index, arr) =>
                arr.findLastIndex(i => i.name === item.name) === index,
            ),
        startPosition,
        text,
        variableName,
      })
    }
    ts.forEachChild(node, visit)
  }

  visit(sourceFile)
  return results
}

/**
 * Extracts the directive that begins with `@name` from a SQL statement.
 * To override the name used to generate the parameter and result types, add a directive like `@name MyQuery`.
 *
 * @param text - The text to extract the name directive from.
 * @returns The name directive string, or null if no name directive is found.
 */
const extractNameDirective = (text: string) =>
  text.match(/(?:^|\n)\s*--\s*@name\s*(\w+)/i)?.[1] ??
  text.match(/\/\*\s*@name\s*(\w+)/i)?.[1] ??
  null

/**
 * Extracts the directives that begin with `@notNull` from a SQL statement.
 * To mark a field as non-nullable, add a directive like `@notNull my_field`.
 *
 * @param text - The text to extract the not-null directives from.
 * @returns The not-null directive strings.
 */
export const extractNotNullDirectives = (text: string) => {
  const patterns = [
    /(?:^|\n)\s*--\s*@notNull\s*(\S+)/gi,
    /\/\*\s*@notNull\s*(\S+)/gi,
  ] as const

  const directives: string[] = []
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      if (match[1]) {
        directives.push(match[1])
      }
    }
  }
  return directives
}

/**
 * Extracts the directives that begin with `@null` from a SQL statement.
 * To mark a field as nullable, add a directive like `@null my_field`.
 *
 * @param text - The text to extract the null directives from.
 * @returns The null directive strings.
 */
export const extractNullDirectives = (text: string) => {
  const patterns = [
    /(?:^|\n)\s*--\s*@null\s*(\S+)/gi,
    /\/\*\s*@null\s*(\S+)/gi,
  ] as const

  const directives: string[] = []
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      if (match[1]) {
        directives.push(match[1])
      }
    }
  }
  return directives
}
