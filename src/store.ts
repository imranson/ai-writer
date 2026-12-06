import { resetNotice } from "./context.ts";
import { randomUUID } from "node:crypto";
import { blank, clean, merge, Failure } from "./document.ts";
import type { Content, Document } from "./document.ts";
import type { Database, Queryable } from "./database.ts";

export class Store {
  db: Database;
  constructor(db: Database) {
    this.db = db;
  }

  async create(owner: string, client?: Queryable): Promise<Document> {
    if (!client) return this.db.transaction((tx) => this.create(owner, tx));
    const id = randomUUID();
    await client.query("INSERT INTO docs(id,owner,rev) VALUES($1,$2,0)", [
      id,
      owner,
    ]);
    await client.query("INSERT INTO versions VALUES($1,0,NULL,$2,$3,$4)", [
      id,
      blank.title,
      blank.html,
      blank.css,
    ]);
    return { id, revision: 0, ...blank, canUndo: false };
  }
  async list(owner: string) {
    return (
      await this.db.query<{ id: string; title: string }>(
        "SELECT d.id,v.title FROM docs d JOIN versions v ON v.doc=d.id AND v.rev=d.rev WHERE owner=$1 ORDER BY d.seq DESC",
        [owner],
      )
    ).rows;
  }
  async get(owner: string, id: string, tx?: Queryable): Promise<Document> {
    const {
      rows: [doc],
    } = await (tx ?? this.db).query<Document>(
      `SELECT d.id,d.rev AS revision,v.title,v.html,v.css,(v.parent IS NOT NULL) AS "canUndo"
       FROM docs d JOIN versions v ON v.doc=d.id AND v.rev=d.rev WHERE d.id=$1 AND d.owner=$2`,
      [id, owner],
    );
    if (!doc) throw new Failure(404, "Document not found");
    return doc;
  }
  async version(id: string, rev: number, client: Queryable = this.db) {
    if (!Number.isSafeInteger(rev) || rev < 0)
      throw new Failure(400, "Expected a nonnegative integer revision");
    const {
      rows: [v],
    } = await client.query<Content & { parent: number | null }>(
      "SELECT title,html,css,parent FROM versions WHERE doc=$1 AND rev=$2",
      [id, rev],
    );
    if (!v) throw new Failure(409, "Unknown document revision");
    return v;
  }
  private async edit(
    owner: string,
    id: string,
    change: (
      d: Document,
      tx: Queryable,
    ) => Promise<{ content: Content; parent: number | null } | undefined>,
  ) {
    return this.db.transaction(async (tx) => {
      // Acquire the lock before reading the head so a waiting writer sees the committed revision.
      await tx.query(
        "SELECT id FROM docs WHERE id=$1 AND owner=$2 FOR UPDATE",
        [id, owner],
      );
      const doc = await this.get(owner, id, tx);
      const next = await change(doc, tx);
      if (!next) return doc;
      const { content, parent } = next,
        rev = doc.revision + 1;
      await tx.query("INSERT INTO versions VALUES($1,$2,$3,$4,$5,$6)", [
        id,
        rev,
        parent,
        content.title,
        content.html,
        content.css,
      ]);
      await tx.query("UPDATE docs SET rev=$2 WHERE id=$1", [id, rev]);
      return this.get(owner, id, tx);
    });
  }
  save(owner: string, id: string, rev: number, input: Content) {
    return this.edit(owner, id, async (d, tx) => {
      const base = await this.version(id, rev, tx),
        next = clean(input);
      for (const k of ["title", "html", "css"] as const)
        next[k] = merge(base[k], d[k], next[k]);
      if (next.title !== d.title || next.html !== d.html || next.css !== d.css)
        return { content: clean(next), parent: d.revision };
    });
  }
  undo(owner: string, id: string, rev: number) {
    return this.edit(owner, id, async (d, tx) => {
      if (d.revision !== rev)
        throw new Failure(
          409,
          "Document changed. Review the latest edit before undoing.",
        );
      const { parent } = await this.version(id, rev, tx);
      if (parent !== null) {
        const prior = await this.version(id, parent, tx);
        return { content: prior, parent: prior.parent };
      }
    });
  }
  async record(
    id: string,
    role: string,
    content: string,
    client: Queryable = this.db,
  ) {
    await client.query("INSERT INTO chat(doc,role,content) VALUES($1,$2,$3)", [
      id,
      role,
      content,
    ]);
  }
  async activeHistory(id: string) {
    return (
      await this.db.query<{ role: string; content: string }>(
        `SELECT role,content FROM chat WHERE doc=$1 AND role IN ('user','assistant')
      AND seq > COALESCE((SELECT MAX(seq) FROM chat WHERE doc=$1 AND role='reset'),0) ORDER BY seq`,
        [id],
      )
    ).rows;
  }
  async clearContext(id: string) {
    await this.db.transaction(async (tx) => {
      await this.record(id, "reset", resetNotice, tx);
      await tx.query("DELETE FROM context_usage WHERE doc=$1", [id]);
    });
  }
  async setUsage(id: string, model: string, used: number | null) {
    await this.db.query(
      `INSERT INTO context_usage VALUES($1,$2,$3) ON CONFLICT(doc)
      DO UPDATE SET model=excluded.model,used=excluded.used`,
      [id, model, used],
    );
  }
  async usage(id: string, model: string): Promise<number | null> {
    return (
      (
        await this.db.query(
          "SELECT used FROM context_usage WHERE doc=$1 AND model=$2",
          [id, model],
        )
      ).rows[0]?.used ?? null
    );
  }
  async history(id: string) {
    return (
      await this.db.query<{ role: string; content: string }>(
        "SELECT role,content FROM chat WHERE doc=$1 ORDER BY seq",
        [id],
      )
    ).rows;
  }
}
