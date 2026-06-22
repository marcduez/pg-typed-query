// cspell:ignore pgtypedqueryrc
import fs from "node:fs"
import path from "node:path"

export type Config = {
  db: {
    user: string | null
    password: string | null
    host: string | null
    port: number | null
    database: string | null
    connectionString: string | null
  }
  fileTransforms: {
    exclude: string[]
    include: string
    template: string
  }[]
  prependContent: string | null
  rootDir: string | null
  typeMappings: Record<string, string>
}

const DEFAULT_CONFIG_NAME = ".pgtypedqueryrc.json"

export const parseConfig = async () => {
  const workingDir = process.cwd()
  const configPath = path.resolve(workingDir, DEFAULT_CONFIG_NAME)

  const raw = JSON.parse(
    fs.existsSync(configPath)
      ? await fs.promises.readFile(configPath, "utf-8")
      : "{}",
  ) as {
    db?: {
      user?: string
      password?: string
      host?: string
      port?: number
      database?: string
      connectionString?: string
    }
    fileTransforms?: {
      include?: string
      exclude?: string[]
      template?: string
    }[]
    prependContent?: string | null
    rootDir?: string
    typeMappings?: Record<string, string>
  }

  return {
    db: {
      user: raw.db?.user ?? null,
      password: raw.db?.password ?? null,
      host: raw.db?.host ?? null,
      port: raw.db?.port ?? null,
      database: raw.db?.database ?? null,
      connectionString: raw.db?.connectionString ?? null,
    },
    fileTransforms: (raw.fileTransforms ?? []).map(transform => ({
      exclude: transform.exclude ?? [],
      include: transform.include || "**/*.ts",
      template: transform.template || "{{dir}}/{{name}}.queries.ts",
    })),
    prependContent: raw.prependContent || null,
    rootDir: path.resolve(workingDir, raw.rootDir || "."),
    typeMappings: Object.fromEntries(
      Object.entries(raw.typeMappings ?? {}).map(([key, value]) => [
        key,
        value,
      ]),
    ),
  } satisfies Config
}
