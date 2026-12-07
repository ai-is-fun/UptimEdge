import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

function toBindValue(val: unknown): SQLInputValue {
  if (val === null) return null
  if (val === undefined) {
    throw new TypeError("Type 'undefined' not supported for D1 bind value")
  }
  if (
    typeof val === 'string' ||
    typeof val === 'number' ||
    typeof val === 'bigint' ||
    val instanceof Uint8Array
  ) {
    return val
  }
  if (val instanceof ArrayBuffer) {
    return new Uint8Array(val)
  }
  throw new TypeError(`Type '${typeof val}' not supported for D1 bind value`)
}

function toPlainRow(row: Record<string, unknown>): Record<string, unknown> {
  return { ...row }
}

function buildMeta(
  startMs: number,
  changes = 0,
  lastRowId = 0,
  rowsRead = 0,
  rowsWritten = 0
): D1Meta & Record<string, unknown> {
  return {
    duration: Math.max(0, performance.now() - startMs),
    size_after: 0,
    rows_read: rowsRead,
    rows_written: rowsWritten,
    last_row_id: lastRowId,
    changed_db: changes > 0,
    changes,
  }
}

class MemoryD1PreparedStatement implements D1PreparedStatement {
  readonly #db: DatabaseSync
  readonly #query: string
  readonly #params: SQLInputValue[]

  constructor(db: DatabaseSync, query: string, params: SQLInputValue[] = []) {
    this.#db = db
    this.#query = query
    this.#params = params
  }

  bind(...values: unknown[]): D1PreparedStatement {
    return new MemoryD1PreparedStatement(this.#db, this.#query, values.map(toBindValue))
  }

  executeSync<T = Record<string, unknown>>(): D1Result<T> {
    const startMs = performance.now()
    const stmt = this.#db.prepare(this.#query)
    const columns = stmt.columns()

    if (columns.length > 0) {
      const rawRows = stmt.all(...this.#params) as Record<string, unknown>[]
      const results = rawRows.map(toPlainRow) as T[]
      return {
        success: true,
        meta: buildMeta(startMs, 0, 0, results.length, 0),
        results,
      }
    }

    const res = stmt.run(...this.#params)
    const changes = Number(res.changes ?? 0)
    const lastRowId = Number(res.lastInsertRowid ?? 0)
    return {
      success: true,
      meta: buildMeta(startMs, changes, lastRowId, 0, changes),
      results: [],
    }
  }

  async first<T = unknown>(colName: string): Promise<T | null>
  async first<T = Record<string, unknown>>(): Promise<T | null>
  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.#db.prepare(this.#query)
    const row = stmt.get(...this.#params) as Record<string, unknown> | undefined
    if (!row) return null
    const plain = toPlainRow(row)
    if (colName !== undefined) {
      if (!(colName in plain)) {
        throw new Error(`Column "${colName}" not found in D1 result`)
      }
      return (plain[colName] ?? null) as T | null
    }
    return plain as T
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return this.executeSync<T>()
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    return this.executeSync<T>()
  }

  raw<T = unknown[]>(options: { columnNames: true }): Promise<[string[], ...T[]]>
  raw<T = unknown[]>(options?: { columnNames?: false }): Promise<T[]>
  async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<[string[], ...T[]] | T[]> {
    const stmt = this.#db.prepare(this.#query)
    const colNames = stmt.columns().map((c, idx) => c.name ?? c.column ?? `col_${idx}`)
    if (colNames.length === 0) {
      stmt.run(...this.#params)
      return options?.columnNames ? [[]] : []
    }
    const rawRows = stmt.all(...this.#params) as Record<string, unknown>[]
    const matrix = rawRows.map((row) => colNames.map((name) => row[name])) as T[]
    if (options?.columnNames) {
      return [colNames, ...matrix]
    }
    return matrix
  }
}

export function createTestD1(): D1Database {
  const sqlite = new DatabaseSync(':memory:')

  const makeSession = (): D1DatabaseSession => ({
    prepare(query: string): D1PreparedStatement {
      return new MemoryD1PreparedStatement(sqlite, query)
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      sqlite.exec('BEGIN')
      try {
        const results: D1Result<T>[] = []
        for (const stmt of statements) {
          if (stmt instanceof MemoryD1PreparedStatement) {
            results.push(stmt.executeSync<T>())
          } else {
            results.push(await stmt.all<T>())
          }
        }
        sqlite.exec('COMMIT')
        return results
      } catch (err) {
        try {
          sqlite.exec('ROLLBACK')
        } catch {
          // ignore rollback errors if transaction already aborted
        }
        throw err
      }
    },
    getBookmark(): D1SessionBookmark | null {
      return null
    },
  })

  const rootSession = makeSession()

  return {
    prepare(query: string): D1PreparedStatement {
      return rootSession.prepare(query)
    },
    batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      return rootSession.batch<T>(statements)
    },
    async exec(query: string): Promise<D1ExecResult> {
      const startMs = performance.now()
      sqlite.exec(query)
      const count = query
        .split(';')
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && !s.startsWith('--')).length
      return {
        count,
        duration: Math.max(0, performance.now() - startMs),
      }
    },
    withSession(): D1DatabaseSession {
      return makeSession()
    },
    async dump(): Promise<ArrayBuffer> {
      throw new Error('dump() is not supported in MemoryD1')
    },
  }
}

export async function applySchemaSql(db: D1Database): Promise<void> {
  const schemaPath = resolve(process.cwd(), 'schema.sql')
  const sql = readFileSync(schemaPath, 'utf8')
  await db.exec(sql)
}
