#!/usr/bin/env node
import type { WriteFileData } from "./file-writer.ts"
import { Client, DatabaseError } from "pg"
import { configToPgClientConfig } from "./config-to-pg-client-config.ts"
import { DbStatementTypeDescriber } from "./db-statement-type-describer.ts"
import { extractTemplateStringsFromFile } from "./extract-template-strings-from-file.ts"
import { FileWriter } from "./file-writer.ts"
import { getDbColumnDetails } from "./get-db-column-details.ts"
import { getDbTypesById } from "./get-db-types-by-id.ts"
import { getFilesToEvaluate } from "./get-files-to-evaluate.ts"
import { getTextAroundPosition } from "./get-text-around-position.ts"
import { parseConfig } from "./parse-config.ts"

;(async () => {
  // Parse config from rc file if it exists.
  const config = await parseConfig()

  // Create file writer. Augment default type mappings with custom ones from config.
  const fileWriter = new FileWriter(config.typeMappings)

  // Get files to scan for template strings.
  const filesToEvaluate = await getFilesToEvaluate(
    config.rootDir,
    config.fileTransforms,
  )

  // Connect to database.
  const client = new Client(configToPgClientConfig(config.db))

  try {
    await client.connect()

    // Create the statement type describer.
    const statementTypeDescriber = new DbStatementTypeDescriber(client)

    // Get types by ID from the database.
    const dbTypesById = await getDbTypesById(client)

    try {
      // Connect the statement type describer to the database.
      await statementTypeDescriber.connect()

      for (const { readPath, writePath } of filesToEvaluate) {
        // Read template strings from file.
        const templateStrings = await extractTemplateStringsFromFile(readPath)

        if (!templateStrings.length) {
          // File had no template strings.
          // console.debug(`Skipping ${readPath} - no template strings found`)
          continue
        }

        console.log(`Evaluating ${readPath}...`)

        const writeFileData: WriteFileData[] = []
        for (const templateString of templateStrings) {
          try {
            const statementTypes =
              await statementTypeDescriber.describeStatement(
                templateString.text,
              )

            // For each result field, get its comment if applicable, and whether it is not-null.
            const dbColumnDetails = await getDbColumnDetails(
              client,
              statementTypes.resultFields.map(({ tableId, columnId }) => [
                tableId,
                columnId,
              ]),
            )

            writeFileData.push({
              baseName:
                templateString.variableName || `query${writeFileData.length}`,
              parameters: statementTypes.parameterTypeIds.map<
                WriteFileData["parameters"][number]
              >(typeId => {
                const { enumMembers, name: typeName } = dbTypesById.get(
                  typeId,
                ) ?? {
                  enumMembers: [],
                  name: "unknown",
                }
                return { enumMembers, typeName }
              }),
              resultFields: statementTypes.resultFields.map<
                WriteFileData["resultFields"][number]
              >(({ columnId, name: fieldName, tableId, typeId }) => {
                const { enumMembers, name: typeName } = dbTypesById.get(
                  typeId,
                ) ?? {
                  enumMembers: [],
                  name: "unknown",
                }
                const { comment, is_not_null: columnIsNotNull } =
                  dbColumnDetails.get(`${tableId}::${columnId}`)!
                // Use not-null status from template string directive, falling back on column details.
                const isNotNull =
                  templateString.resultFields.find(f => f.name === fieldName)
                    ?.isNotNull ?? columnIsNotNull

                return {
                  comment,
                  enumMembers,
                  fieldName,
                  isNotNull,
                  typeName,
                }
              }),
            })
          } catch (error) {
            if (error instanceof DatabaseError) {
              if (error.position) {
                const errorPosition =
                  templateString.startPosition +
                  Number.parseInt(error.position, 10) -
                  1
                const textAroundPosition = await getTextAroundPosition(
                  readPath,
                  errorPosition,
                )
                console.log(textAroundPosition!.surroundingText)
                console.log({
                  line: textAroundPosition!.line,
                  column: textAroundPosition!.column,
                })
              }
            }
            throw error
          }
        }
        await fileWriter.writeFile(
          writePath,
          config.prependContent,
          writeFileData,
        )
      }
    } finally {
      try {
        await statementTypeDescriber.end()
      } catch (error) {
        console.error(error)
      }
    }
  } catch (error) {
    console.error(error)
  } finally {
    try {
      await client.end()
    } catch (error) {
      console.error(error)
    }
  }
})()
