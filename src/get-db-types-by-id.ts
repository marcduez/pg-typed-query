// cspell:ignore typname, enumlabel typtype enumtypid typbasetype
import type { ClientBase } from "pg"

export const getDbTypesById = async (client: ClientBase) => {
  const { rows } = await client.query<{
    type_id: number
    type_name: string
    enum_member: string | null
  }>(`
  select
    t.oid as type_id
    , coalesce(t2.typname, t.typname) as type_name
    , e.enumlabel as enum_member
  from pg_catalog.pg_type t
  left join pg_catalog.pg_enum e on t.typtype = 'e' and t.oid = e.enumtypid
  left join pg_catalog.pg_type t2 on t.typtype = 'd' and t2.oid = t.typbasetype
  order by 2, 3`)

  const result: Map<number, { name: string; enumMembers: string[] }> = new Map()

  rows.forEach(row => {
    // Add item if not already present.
    if (!result.has(row.type_id)) {
      result.set(row.type_id, { name: row.type_name, enumMembers: [] })
    }
    // If row has an enum member, add it to the item.
    if (row.enum_member) {
      result.get(row.type_id)!.enumMembers.push(row.enum_member)
    }
  })

  return result
}
