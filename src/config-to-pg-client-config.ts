import type { Config } from "./parse-config.ts"
import type { ClientConfig } from "pg"

export const configToPgClientConfig = (db: Config["db"]) => {
  return {
    user: db.user ?? undefined,
    password: db.password ?? undefined,
    host: db.host ?? undefined,
    port: db.port ?? undefined,
    database: db.database ?? undefined,
    connectionString: db.connectionString ?? undefined,
  } as ClientConfig
}
