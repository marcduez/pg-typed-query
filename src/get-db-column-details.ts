// cspell:ignore attnum attrelid attnotnull objoid objsubid
import type { ClientBase } from "pg"

export const getDbColumnDetails = async (
  client: ClientBase,
  columns: [tableId: number, columnId: number][],
) => {
  const { rows } = await client.query<
    {
      column_id: number
      comment: string | null
      is_not_null: boolean
      table_id: number
    },
    [number[], number[]]
  >(
    `
  select
    a.attnum as column_id
    , d.description as comment
    , a.attnotnull as is_not_null
    , a.attrelid as table_id
  from pg_catalog.pg_attribute a
  left join pg_catalog.pg_description d on
    d.objoid = a.attrelid
    and d.objsubid = a.attnum
  inner join unnest($1::int[], $2::int[]) as k(attrelid, attnum) on
    k.attrelid = a.attrelid
    and k.attnum = a.attnum`,
    [
      columns.map(([tableId]) => tableId),
      columns.map(([, columnId]) => columnId),
    ],
  )

  const result: Map<
    string,
    {
      comment: string | null
      is_not_null: boolean
    }
  > = new Map(
    rows.map(({ column_id, comment, is_not_null, table_id }) => [
      `${table_id}::${column_id}`,
      {
        comment,
        is_not_null,
      },
    ]),
  )
  // If table and column IDs are provided that don't exist in the database, re-add them with default values.
  for (const [tableId, columnId] of columns) {
    if (!result.has(`${tableId}::${columnId}`)) {
      result.set(`${tableId}::${columnId}`, {
        comment: null,
        is_not_null: false,
      })
    }
  }
  return result
}
