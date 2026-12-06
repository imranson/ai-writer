import { connect, initialize } from "./database.ts";
import { Store } from "./store.ts";
import { app } from "./server.ts";
if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to the PostgreSQL connection URL");
const db = connect(process.env.DATABASE_URL);
await initialize(db);
const server = app(new Store(db), {
  apiKey: process.env.OLLAMA_API_KEY,
  model: process.env.OLLAMA_MODEL,
  capacity: Number(process.env.OLLAMA_CONTEXT_WINDOW),
  password: process.env.APP_PASSWORD,
  secure: process.env.NODE_ENV === "production" || !!process.env.RAILWAY_ENVIRONMENT_ID,
});
server.listen(Number(process.env.PORT ?? 3000), "0.0.0.0", () =>
  console.log(
    "Folio listening on port " + (server.address() as { port: number }).port,
  ),
);
