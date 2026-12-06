import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Store } from "./store.ts";
import { app } from "./server.ts";
const dir =
  process.env.RAILWAY_VOLUME_MOUNT_PATH ?? process.env.DATA_DIR ?? "data";
mkdirSync(dir, { recursive: true });
const server = app(new Store(join(dir, "folio.sqlite")), {
  apiKey: process.env.OLLAMA_API_KEY,
  model: process.env.OLLAMA_MODEL,
  capacity: Number(process.env.OLLAMA_CONTEXT_WINDOW),
  password: process.env.APP_PASSWORD,
  secure: !!process.env.RAILWAY_ENVIRONMENT_ID,
});
server.listen(Number(process.env.PORT ?? 3000), "0.0.0.0", () =>
  console.log(
    "Folio listening on port " + (server.address() as { port: number }).port,
  ),
);
