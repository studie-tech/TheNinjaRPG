import { getTableColumns, getTableName, isTable } from "drizzle-orm";
import * as schema from "@/drizzle/schema";

// A migration may reach the database before the application that uses it.
// Require every mapped column, but tolerate extra tables and columns.
const requiredColumns = Object.values(schema).flatMap((table) =>
  isTable(table)
    ? Object.values(getTableColumns(table)).map(
        (column) => `${getTableName(table)}.${column.name}`,
      )
    : [],
);

/** Identify the first missing table or column for the server log. */
export const findMissingColumn = (
  tables: { tableName: string; columnNames: string[] }[],
) => {
  const available = new Set(
    tables.flatMap(({ tableName, columnNames }) =>
      columnNames.map((name) => `${tableName}.${name}`),
    ),
  );
  return requiredColumns.find((column) => !available.has(column));
};
