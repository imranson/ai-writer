import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { Failure } from "./document.ts";
import type { Store } from "./store.ts";

const derive = promisify(scrypt);
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export async function authenticate(
  store: Store,
  register: boolean,
  input: Record<string, unknown>,
  legacy?: string,
) {
  const username =
    typeof input.username === "string"
      ? input.username.trim().toLowerCase()
      : "";
  const password = input.password;
  if (
    !/^[a-z0-9_.-]{3,64}$/.test(username) ||
    typeof password !== "string" ||
    password.length > 256 ||
    password.length < 12
  )
    throw new Failure(
      register ? 400 : 401,
      register
        ? "Use a 3–64 character username (letters, numbers, dots, dashes or underscores) and a 12–256 character password."
        : "Incorrect username or password",
    );
  const account = register
    ? undefined
    : (
        await store.db.query(
          "SELECT id,password_hash FROM accounts WHERE username=$1",
          [username],
        )
      ).rows[0];
  const [salt, expected] = account?.password_hash.split(".") ?? [
    randomBytes(16).toString("hex"),
    "",
  ];
  const hash = (await derive(password, salt, 64)) as Buffer;
  if (
    !register &&
    (!account || !timingSafeEqual(hash, Buffer.from(expected, "hex")))
  )
    throw new Failure(401, "Incorrect username or password");
  const owner = account?.id ?? randomUUID(),
    token = randomBytes(32).toString("hex");
  await store.db.transaction(async (tx) => {
    if (register) {
      const { rows } = await tx.query(
        "INSERT INTO accounts VALUES($1,$2,$3) ON CONFLICT(username) DO NOTHING RETURNING id",
        [owner, username, salt + "." + hash.toString("hex")],
      );
      if (!rows.length) throw new Failure(409, "Username already in use");
    }
    if (legacy)
      await tx.query("UPDATE docs SET owner=$1 WHERE owner=$2", [
        owner,
        "legacy:" + digest(legacy),
      ]);
    if (
      register &&
      !(await tx.query("SELECT id FROM docs WHERE owner=$1 LIMIT 1", [owner]))
        .rows.length
    )
      await store.create(owner, tx);
    await tx.query("DELETE FROM sessions WHERE expires <= now()");
    await tx.query(
      "INSERT INTO sessions VALUES($1,$2,now() + interval '30 days')",
      [digest(token), owner],
    );
  });
  return token;
}
