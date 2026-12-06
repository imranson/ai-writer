import { defaultModel } from "../src/agent.ts";
import { cases, evaluate } from "./suite.ts";
const key = process.env.OLLAMA_API_KEY;
if (!key) throw Error("Set OLLAMA_API_KEY to run live model evaluations.");
for (const model of (
  process.env.EVAL_MODELS ??
  process.env.OLLAMA_MODEL ??
  defaultModel
).split(",")) {
  for (const harness of (
    process.env.EVAL_HARNESSES ?? "document,read-first"
  ).split(",")) {
    if (harness !== "document" && harness !== "read-first")
      throw Error("Unknown harness " + harness);
    for (const c of cases) {
      const result = await evaluate(model.trim(), harness, c, key);
      console.log(JSON.stringify(result));
      if (!result.pass) process.exitCode = 1;
    }
  }
}
