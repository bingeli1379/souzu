import mysql from 'mysql2/promise'

// Without TLS, MySQL 8 hands a client its public key to send the password under, the first time
// a user signs in after it starts. mysql2 refuses unless told, as someone on the way could put in
// a key of their own (D243): to this machine there is no way in between. Elsewhere the connection
// string says so itself, with ?allowPublicKeyRetrieval=true, or uses TLS.
function onThisMachine(url: string): boolean {
  if (!URL.canParse(url)) return false
  const { hostname, searchParams } = new URL(url)
  return (
    ['localhost', '127.0.0.1', '[::1]'].includes(hostname) &&
    !searchParams.has('allowPublicKeyRetrieval')
  )
}

// database: the one to put the tables in. Left out, the one the connection string names.
export function openPool(url: string, database?: string): mysql.Pool {
  if (database !== undefined && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(database))
    throw new Error(`${database} is not a plain database name`)
  const pool = mysql.createPool({
    uri: url,
    ...(database === undefined ? {} : { database }),
    ...(onThisMachine(url) ? { allowPublicKeyRetrieval: true } : {}),
  })
  // `souzu pause` and the other short commands open the store and end; idle connections must
  // not keep their process alive. mysql2 has no allowExitOnIdle like pg, so a connection holds
  // the process only while it is out of the pool. The events hand over mysql2's own connection.
  type Socket = { stream?: { ref(): void; unref(): void } }
  pool.on('acquire', (c) => (c as unknown as Socket).stream?.ref())
  pool.on('release', (c) => (c as unknown as Socket).stream?.unref())
  return pool
}

// souzu's tables live in a database of their own, so a shared server shows one more database
// rather than a dozen tables among its own, and dropping it removes it all (as D141 for postgres).
export const DEFAULT_DATABASE = 'souzu'

export async function openDatabase(url: string, database: string): Promise<mysql.Pool> {
  const pool = openPool(url)
  try {
    // Binary collation: refs, usernames and status keys compare exactly, as everywhere else.
    await pool.query(
      `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`,
    )
  } catch (e) {
    throw new Error(
      `database ${database}: ${e instanceof Error ? e.message : String(e)}; create it, or let the user create databases`,
    )
  } finally {
    await pool.end()
  }
  return openPool(url, database)
}

// MySQL's code for a duplicate key, from a unique index or a primary key.
export const isDuplicate = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'ER_DUP_ENTRY'

const isDeadlock = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'ER_LOCK_DEADLOCK'

const ATTEMPTS = 10

// Writing a row that is not there yet locks the gap it goes into, and two transactions can hold
// one gap: MySQL ends either of them, undone whole, for its client to run again. So work may run
// several times and must do nothing but its queries on conn. A single statement that takes such
// locks goes through here too.
export async function transaction<T>(
  pool: mysql.Pool,
  work: (conn: mysql.PoolConnection) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const conn = await pool.getConnection()
    try {
      await conn.beginTransaction()
      const result = await work(conn)
      await conn.commit()
      return result
    } catch (e) {
      await conn.rollback()
      if (!isDeadlock(e) || attempt === ATTEMPTS) throw e
    } finally {
      conn.release()
    }
    // Apart from the others ended with it, or they run into each other again.
    await new Promise((r) => setTimeout(r, Math.random() * 10 * attempt))
  }
}
