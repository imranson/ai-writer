// Run against a stopped SQLite workspace so its WAL and main file form a stable snapshot.
import { DatabaseSync } from "node:sqlite";
import { connect, initialize } from "./database.ts";

const path = process.argv[2],
  url = process.env.DATABASE_URL;
if (!path || !url)
  throw Error("Set DATABASE_URL and pass the path to folio.sqlite");
const source = new DatabaseSync(path, { readOnly: true }),
  target = connect(url);
try {
  await initialize(target);
  const count = await target.transaction(async (tx) => {
    let imported = 0;
    for (const d of source
      .prepare("SELECT * FROM docs ORDER BY rowid")
      .iterate()) {
      const result = await tx.query(
        "INSERT INTO docs(id,owner,rev) VALUES($1,$2,$3) ON CONFLICT(id) DO NOTHING RETURNING id",
        [d.id, "legacy:" + d.owner, d.rev],
      );
      if (!result.rows.length) continue;
      for (const v of source
        .prepare("SELECT * FROM versions WHERE doc=? ORDER BY rev")
        .iterate(d.id))
        await tx.query("INSERT INTO versions VALUES($1,$2,$3,$4,$5,$6)", [
          d.id,
          v.rev,
          v.parent,
          v.title,
          v.html,
          v.css,
        ]);
      for (const m of source
        .prepare("SELECT * FROM chat WHERE doc=? ORDER BY seq")
        .iterate(d.id))
        await tx.query("INSERT INTO chat(doc,role,content) VALUES($1,$2,$3)", [
          d.id,
          m.role,
          m.content,
        ]);
      for (const u of source
        .prepare("SELECT * FROM context_usage WHERE doc=?")
        .iterate(d.id))
        await tx.query("INSERT INTO context_usage VALUES($1,$2,$3)", [
          d.id,
          u.model,
          u.used,
        ]);
      imported++;
    }
    return imported;
  });
  console.log("Imported " + count + " documents.");
} finally {
  source.close();
  await target.close();
}
