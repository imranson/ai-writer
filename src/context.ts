export interface ContextUsage {
  used: number | null;
  capacity: number | null;
}

export function capacityFor(model: string, override?: number) {
  if (override !== undefined && Number.isSafeInteger(override) && override > 0)
    return override;
  // Ollama publishes a rounded 1M-token window for this cloud model.
  return [
    "deepseek-v4.1-flash:1017-cloud",
    "deepseek-v4.1-flash:1017",
  ].includes(model)
    ? 1_000_000
    : null;
}

export function usedTokens(prompt?: number, generated?: number) {
  if (
    prompt === undefined ||
    generated === undefined ||
    !Number.isSafeInteger(prompt) ||
    !Number.isSafeInteger(generated) ||
    prompt < 0 ||
    generated < 0
  )
    return null;
  return prompt + generated;
}

export function usageLabel({ used, capacity }: ContextUsage) {
  const window = capacity ? " / " + capacity.toLocaleString("en-US") : "";
  if (used === null) return "Last context: —" + window + " tokens";
  const percent = capacity
    ? " (" +
      ((100 * used) / capacity).toLocaleString("en-US", {
        maximumFractionDigits: 1,
      }) +
      "%)"
    : "";
  return (
    "Last context: " +
    used.toLocaleString("en-US") +
    window +
    " tokens" +
    percent
  );
}
export const resetNotice = "Assistant context cleared";
