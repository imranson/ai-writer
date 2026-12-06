import { resetNotice } from "./context.ts";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { blank, clean, merge, Failure } from "./document.ts";
import type { Content, Document } from "./document.ts";

export class Store {
  db: DatabaseSync;
  constructor(path = ":memory:") {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS docs(id TEXT PRIMARY KEY, owner TEXT NOT NULL, rev INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS by_owner ON docs(owner);
      CREATE TABLE IF NOT EXISTS versions(doc TEXT REFERENCES docs(id), rev INTEGER, parent INTEGER, title TEXT, html TEXT, css TEXT, PRIMARY KEY(doc,rev));
      CREATE TABLE IF NOT EXISTS chat(seq INTEGER PRIMARY KEY, doc TEXT REFERENCES docs(id), role TEXT, content TEXT);
      CREATE INDEX IF NOT EXISTS chat_by_doc ON chat(doc,seq);
      CREATE TABLE IF NOT EXISTS context_usage(doc TEXT PRIMARY KEY REFERENCES docs(id), model TEXT, used INTEGER);`);
  }
  transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  create(owner: string) {
    const id = randomUUID();
    return this.transaction(() => {
      this.db.prepare("INSERT INTO docs VALUES(?,?,0)").run(id, owner);
      this.db
        .prepare("INSERT INTO versions VALUES(?,0,NULL,?,?,?)")
        .run(id, blank.title, blank.html, blank.css);
      return this.get(owner, id);
    });
  }
  list(owner: string) {
    return this.db
      .prepare(
        "SELECT d.id,v.title FROM docs d JOIN versions v ON v.doc=d.id AND v.rev=d.rev WHERE owner=? ORDER BY d.rowid DESC",
      )
      .all(owner);
  }
  get(owner: string, id: string): Document {
    const row = this.db
      .prepare("SELECT id, rev AS revision FROM docs WHERE id=? AND owner=?")
      .get(id, owner);
    if (!row) throw new Failure(404, "Document not found");
    const revision = Number(row.revision),
      v = this.version(id, revision);
    return {
      id,
      revision,
      title: v.title,
      html: v.html,
      css: v.css,
      canUndo: v.parent !== null,
    };
  }
  version(id: string, rev: number) {
    if (!Number.isSafeInteger(rev) || rev < 0)
      throw new Failure(400, "Expected a nonnegative integer revision");
    const v = this.db
      .prepare(
        "SELECT title,html,css,parent FROM versions WHERE doc=? AND rev=?",
      )
      .get(id, rev);
    if (!v) throw new Failure(409, "Unknown document revision");
    return v as unknown as Content & { parent: number | null };
  }
  private append(d: Document, parent: number | null, v: Content) {
    const rev = d.revision + 1;
    this.db
      .prepare("INSERT INTO versions VALUES(?,?,?,?,?,?)")
      .run(d.id, rev, parent, v.title, v.html, v.css);
    this.db.prepare("UPDATE docs SET rev=? WHERE id=?").run(rev, d.id);
  }
  save(owner: string, id: string, rev: number, input: Content) {
    return this.transaction(() => {
      const d = this.get(owner, id),
        base = this.version(id, rev),
        next = clean(input);
      for (const k of ["title", "html", "css"] as const)
        next[k] = merge(base[k], d[k], next[k]);
      if (next.title !== d.title || next.html !== d.html || next.css !== d.css)
        this.append(d, d.revision, clean(next));
      return this.get(owner, id);
    });
  }
  undo(owner: string, id: string, rev: number) {
    return this.transaction(() => {
      const d = this.get(owner, id);
      if (d.revision !== rev)
        throw new Failure(
          409,
          "Document changed. Review the latest edit before undoing.",
        );
      const parent = this.version(id, rev).parent;
      if (parent !== null) {
        const prior = this.version(id, parent);
        this.append(d, prior.parent, prior);
      }
      return this.get(owner, id);
    });
  }
  record(id: string, role: string, content: string) {
    this.db
      .prepare("INSERT INTO chat(doc,role,content) VALUES(?,?,?)")
      .run(id, role, content);
  }
  activeHistory(id: string) {
    return this.db
      .prepare(
        `SELECT role,content FROM chat WHERE doc=? AND role IN ('user','assistant')
      AND seq > COALESCE((SELECT MAX(seq) FROM chat WHERE doc=? AND role='reset'),0) ORDER BY seq`,
      )
      .all(id, id) as unknown as { role: string; content: string }[];
  }
  clearContext(id: string) {
    this.transaction(() => {
      this.record(id, "reset", resetNotice);
      this.db.prepare("DELETE FROM context_usage WHERE doc=?").run(id);
    });
  }
  setUsage(id: string, model: string, used: number | null) {
    this.db
      .prepare("INSERT OR REPLACE INTO context_usage VALUES(?,?,?)")
      .run(id, model, used);
  }
  usage(id: string, model: string): number | null {
    const row = this.db
      .prepare("SELECT used FROM context_usage WHERE doc=? AND model=?")
      .get(id, model);
    return typeof row?.used === "number" ? row.used : null;
  }
  history(id: string) {
    return this.db
      .prepare("SELECT role,content FROM chat WHERE doc=? ORDER BY seq")
      .all(id) as unknown as { role: string; content: string }[];
  }
}
