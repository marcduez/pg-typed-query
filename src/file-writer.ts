// cspell:ignore bpchar bytea citext datemultirange daterange int4multirange int8multirange lseg macaddr nummultirange numrange timestamptz timetz tsmultirange tsquery tsrange tstzmultirange tstzrange tsvector varbit
import fs from "fs"
import type { parseConfig } from "./parse-config.ts"
import ts from "typescript"
import { toPascalCase } from "./to-pascal-case.ts"

export type WriteFileData = {
  baseName: string
  parameters: {
    enumMembers: string[]
    typeName: string
  }[]
  resultFields: {
    comment: string | null
    enumMembers: string[]
    fieldName: string
    isNotNull: boolean
    typeName: string
  }[]
}

type TypeMappings = Awaited<ReturnType<typeof parseConfig>>["typeMappings"]

export class FileWriter {
  constructor(typeMappings: TypeMappings) {
    Object.entries(typeMappings).forEach(([key, value]) => {
      const existing = this.typeGenerators.get(key)
      this.typeGenerators.set(key, {
        param: existing?.param ?? (() => [this.anyType()]),
        result: value
          ? () => [this.literalType(value)]
          : (existing?.result ?? (() => [this.unknownType()])),
      })
    })
  }

  async writeFile(
    path: string,
    prependContent: string | null,
    data: WriteFileData[],
  ) {
    const sourceFile = ts.createSourceFile(
      path,
      "",
      ts.ScriptTarget.ES2022,
      false,
      ts.ScriptKind.TS,
    )

    const nodes: ts.Node[] = [this.getHeaderCommentsNode()]
    if (prependContent) {
      nodes.push(
        ts.factory.createIdentifier(prependContent),
        ts.factory.createIdentifier("\n"),
      )
    }
    data.forEach(({ baseName, parameters, resultFields }, index) => {
      if (index > 0) {
        nodes.push(ts.factory.createIdentifier("\n"))
      }
      nodes.push(
        this.createParamsTupleNode(baseName, parameters),
        ts.factory.createIdentifier("\n"),
        this.createResultInterfaceNode(baseName, resultFields),
      )
    })

    const tsCode = ts
      .createPrinter({ newLine: ts.NewLineKind.LineFeed })
      .printList(
        ts.ListFormat.SourceFileStatements,
        ts.factory.createNodeArray(nodes),
        sourceFile,
      )
    await fs.promises.writeFile(path, tsCode)
  }

  private getHeaderCommentsNode() {
    const emptyLineNode = ts.factory.createIdentifier("\n")

    // Add `/* tslint:disable */` comment at top of file.
    ts.addSyntheticLeadingComment(
      emptyLineNode,
      ts.SyntaxKind.MultiLineCommentTrivia,
      " tslint:disable ",
      true,
    )

    // Add `/* eslint-disable */` comment at top of file.
    ts.addSyntheticLeadingComment(
      emptyLineNode,
      ts.SyntaxKind.MultiLineCommentTrivia,
      " eslint-disable ",
      true,
    )

    // Add `// @generated` comment at top of file.
    ts.addSyntheticLeadingComment(
      emptyLineNode,
      ts.SyntaxKind.SingleLineCommentTrivia,
      " @generated",
      true,
    )

    // Add `// This file was automatically generated and should not be edited.` comment at top of file.
    ts.addSyntheticLeadingComment(
      emptyLineNode,
      ts.SyntaxKind.SingleLineCommentTrivia,
      " This file was automatically generated and should not be edited.",
      true,
    )

    return emptyLineNode
  }

  private createParamsTupleNode(
    baseName: string,
    parameters: WriteFileData["parameters"],
  ) {
    return ts.factory.createTypeAliasDeclaration(
      [ts.factory.createModifier(ts.SyntaxKind.ExportKeyword)],
      ts.factory.createIdentifier(`${toPascalCase(baseName)}Params`),
      undefined, // No generic type parameters
      ts.factory.createTupleTypeNode(
        parameters.map(({ typeName, enumMembers }) =>
          this.createParameterTypeNode({ name: typeName, enumMembers }),
        ),
      ),
    )
  }

  private createResultInterfaceNode(
    baseName: string,
    fields: WriteFileData["resultFields"],
  ) {
    return ts.factory.createInterfaceDeclaration(
      [ts.factory.createModifier(ts.SyntaxKind.ExportKeyword)],
      ts.factory.createIdentifier(`${toPascalCase(baseName)}Result`),
      undefined, // No generic type parameters
      undefined, // No heritage clauses (like extends)
      fields
        // Sort fields by name.
        .sort((a, b) => a.fieldName.localeCompare(b.fieldName))
        .map(({ comment, enumMembers, fieldName, isNotNull, typeName }) => {
          const propertyNode = ts.factory.createPropertySignature(
            undefined, // No modifiers (like readonly)
            ts.factory.createIdentifier(fieldName),
            undefined, // Not optional (?)
            this.createResultFieldTypeNode({
              enumMembers,
              isNotNull,
              name: typeName,
            }),
          )

          if (comment) {
            ts.addSyntheticLeadingComment(
              propertyNode,
              ts.SyntaxKind.MultiLineCommentTrivia,
              ` ${comment} `,
              true,
            )
          }

          return propertyNode
        }, []),
    )
  }

  private createParameterTypeNode({
    enumMembers,
    name,
  }: {
    enumMembers: string[]
    name: string
  }) {
    const types = enumMembers.length
      ? this.enumTypes(enumMembers)
      : this.typeGenerators.get(name)?.param()

    if (!types) {
      return this.anyType()
    }

    // Parameters are always (type | null)
    return ts.factory.createUnionTypeNode([...types, this.nullType()])
  }

  private createResultFieldTypeNode({
    enumMembers,
    isNotNull,
    name,
  }: {
    enumMembers: string[]
    isNotNull: boolean
    name: string
  }) {
    const types = enumMembers.length
      ? this.enumTypes(enumMembers)
      : this.typeGenerators.get(name)?.result()

    if (!types) {
      return this.unknownType()
    }

    if (!isNotNull) {
      types.push(this.nullType())
    }

    return types.length > 1 ? ts.factory.createUnionTypeNode(types) : types[0]!
  }

  // "enum_member_1" | "enum_member_2" | ...
  private enumTypes(enumMembers: string[]) {
    return enumMembers.map(member =>
      ts.factory.createLiteralTypeNode(ts.factory.createStringLiteral(member)),
    )
  }

  // boolean
  private booleanType() {
    return ts.factory.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword)
  }

  // number
  private numberType() {
    return ts.factory.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword)
  }

  // string
  private stringType() {
    return ts.factory.createKeywordTypeNode(ts.SyntaxKind.StringKeyword)
  }

  // void
  private voidType() {
    return ts.factory.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
  }

  // unknown
  private unknownType() {
    return ts.factory.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)
  }

  // any
  private anyType() {
    return ts.factory.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword)
  }

  // null
  private nullType() {
    return ts.factory.createLiteralTypeNode(ts.factory.createNull())
  }

  // Date
  private dateType() {
    return ts.factory.createTypeReferenceNode(
      ts.factory.createIdentifier("Date"),
    )
  }

  private literalType(value: string) {
    return ts.factory.createTypeReferenceNode(
      ts.factory.createIdentifier(value),
      undefined,
    )
  }

  // Heavily inspired by https://raw.githubusercontent.com/adelsz/pgtyped/master/packages/cli/src/types.ts
  private typeGenerators = new Map<
    string,
    { param: () => ts.TypeNode[]; result: () => ts.TypeNode[] }
  >(
    (
      [
        ["bit", "boolean", "boolean"],
        ["bool", "boolean", "boolean"], // aliases: boolean
        ["box", "string", "string"],
        ["bpchar", "string", "string"], // aliases: char, character
        ["bytea", "unknown", "unknown"],
        ["cidr", "string", "string"],
        ["circle", "string", "unknown"],
        ["citext", "string", "string"],
        ["date", "date_or_string", "date"],
        ["datemultirange", "string", "string"],
        ["daterange", "string", "string"],
        ["float4", "number", "number"], // aliases: real
        ["float8", "number", "number"], // aliases: float, double precision
        ["inet", "string", "string"],
        ["int2", "number", "number"], // aliases: smallint
        ["int2vector", "string", "string"],
        ["int4", "number", "number"], // aliases: int, integer
        ["int4multirange", "string", "string"],
        ["int4range", "string", "string"],
        ["int8", "number_or_string", "string"], // aliases: bigint
        ["int8multirange", "string", "string"],
        ["int8range", "string", "string"],
        ["interval", "string", "unknown"], // The node-pg library parses intervals as structured objects.
        ["json", "unknown", "unknown"],
        ["jsonb", "unknown", "unknown"],
        ["jsonpath", "string", "string"],
        ["line", "string", "string"],
        ["lseg", "string", "string"],
        ["macaddr", "string", "string"],
        ["macaddr8", "string", "string"],
        ["money", "string", "string"],
        ["name", "string", "string"],
        ["numeric", "number_or_string", "string"], // aliases: decimal
        ["nummultirange", "string", "string"],
        ["numrange", "string", "string"],
        ["path", "string", "string"],
        ["point", "string", "unknown"], // The node-pg library parses points as structured objects.
        ["polygon", "string", "string"],
        ["text", "string", "string"],
        ["time", "date_or_string", "date"], // aliases: time without time zone
        ["timestamp", "date_or_string", "date"], // aliases: timestamp without time zone
        ["timestamptz", "date_or_string", "date"], // aliases: timestamp with time zone
        ["timetz", "date_or_string", "date"], // aliases: time with time zone
        ["tsmultirange", "string", "string"],
        ["tsquery", "string", "string"],
        ["tsrange", "string", "string"],
        ["tstzmultirange", "string", "string"],
        ["tstzrange", "string", "string"],
        ["tsvector", "string", "string"],
        ["uuid", "string", "string"],
        ["varbit", "string", "string"], // aliases: bit varying
        ["varchar", "string", "string"], // aliases: character varying
        ["void", "void", "void"],
        ["xml", "string", "string"],
      ] as const
    ).flatMap(([name, inputType, resultType]) => {
      return [
        // Non-array variant
        [
          name,
          {
            param: (() => {
              switch (inputType) {
                case "boolean":
                  return () => [this.booleanType()]
                case "date_or_string":
                  return () => [this.dateType(), this.stringType()]
                case "number_or_string":
                  return () => [this.numberType(), this.stringType()]
                case "number":
                  return () => [this.numberType()]
                case "string":
                  return () => [this.stringType()]
                case "unknown":
                  return () => [this.unknownType()]
                case "void":
                  return () => [this.voidType()]
              }
            })(),
            result: (() => {
              switch (resultType) {
                case "boolean":
                  return () => [this.booleanType()]
                case "date":
                  return () => [this.dateType()]
                case "number":
                  return () => [this.numberType()]
                case "string":
                  return () => [this.stringType()]
                case "unknown":
                  return () => [this.unknownType()]
                case "void":
                  return () => [this.voidType()]
              }
            })(),
          },
        ],
        // Array variant
        [
          `_${name}`,
          {
            param: (() => {
              switch (inputType) {
                case "boolean":
                  return () => [
                    ts.factory.createArrayTypeNode(this.booleanType()),
                  ]
                case "date_or_string":
                  return () => [
                    ts.factory.createArrayTypeNode(
                      ts.factory.createUnionTypeNode([
                        this.dateType(),
                        this.stringType(),
                      ]),
                    ),
                  ]
                case "number_or_string":
                  return () => [
                    ts.factory.createArrayTypeNode(
                      ts.factory.createUnionTypeNode([
                        this.numberType(),
                        this.stringType(),
                      ]),
                    ),
                  ]
                case "number":
                  return () => [
                    ts.factory.createArrayTypeNode(this.numberType()),
                  ]
                case "string":
                  return () => [
                    ts.factory.createArrayTypeNode(this.stringType()),
                  ]
                case "unknown":
                  return () => [this.unknownType()]
                case "void":
                  return () => [this.voidType()]
              }
            })(),
            result: (() => {
              switch (resultType) {
                case "boolean":
                  return () => [
                    ts.factory.createArrayTypeNode(this.booleanType()),
                  ]
                case "date":
                  return () => [ts.factory.createArrayTypeNode(this.dateType())]
                case "number":
                  return () => [
                    ts.factory.createArrayTypeNode(this.numberType()),
                  ]
                case "string":
                  return () => [
                    ts.factory.createArrayTypeNode(this.stringType()),
                  ]
                case "unknown":
                  return () => [this.unknownType()]
                case "void":
                  return () => [this.voidType()]
              }
            })(),
          },
        ],
      ]
    }),
  )
}
