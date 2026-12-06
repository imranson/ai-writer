import pg from "pg";

export interface Queryable {
  query<T extends Record<string, any>>(
    sql: string,
    params?: any[],
  ): Promise<{ rows: T[] }>;
}
export interface Database extends Queryable {
  transaction<T>(fn: (client: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function connect(url: string): Database {
  const pool = new pg.Pool({ connectionString: url });
  return {
    query: (sql, params) => pool.query(sql, params),
    close: () => pool.end(),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn(client);
        await client.query("COMMIT");
        return result;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },
  };
}

export async function initialize(db: Database) {
  await db.transaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(79042518)");
    const schema = `CREATE TABLE IF NOT EXISTS accounts(
      id text PRIMARY KEY, username text UNIQUE NOT NULL, password_hash text NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions(
        digest text PRIMARY KEY, owner text NOT NULL REFERENCES accounts(id), expires timestamptz NOT NULL);
      CREATE TABLE IF NOT EXISTS docs(
        id text PRIMARY KEY, owner text NOT NULL, rev integer NOT NULL, seq bigserial UNIQUE);
      CREATE INDEX IF NOT EXISTS docs_by_owner ON docs(owner,seq);
      CREATE TABLE IF NOT EXISTS versions(doc text REFERENCES docs(id), rev integer, parent integer,
        title text NOT NULL, html text NOT NULL, css text NOT NULL, PRIMARY KEY(doc,rev));
      CREATE TABLE IF NOT EXISTS chat(seq bigserial PRIMARY KEY, doc text REFERENCES docs(id), role text, content text);
      CREATE INDEX IF NOT EXISTS chat_by_doc ON chat(doc,seq);
      CREATE TABLE IF NOT EXISTS context_usage(doc text PRIMARY KEY REFERENCES docs(id), model text, used integer);
    `;
    for (const statement of schema.split(";").filter((sql) => sql.trim()))
      await client.query(statement);
  });
}
