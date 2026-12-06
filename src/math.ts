// Parse numeric expressions without executing model-supplied code.
export function calculate(expression: unknown): number {
  if (typeof expression !== "string" || expression.length > 2048)
    throw Error("Expected a math expression of at most 2048 characters");
  const tokens = expression.match(/(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[a-zA-Z][a-zA-Z0-9]*|\*\*|[^\s]/g) ?? [];
  let index = 0;
  function expect(token: string) {
    if (tokens[index++] !== token) throw Error("Expected " + token);
  }
  function atom(): number {
    const token = tokens[index++];
    if (!token) throw Error("Expected a number");
    if (token === "(") {
      const value = sum();
      expect(")");
      return value;
    }
    if (/^[\d.]/.test(token)) return Number(token);
    if (token === "pi") return Math.PI;
    if (token === "e") return Math.E;
    const fn = Object.getOwnPropertyDescriptor(Math, token)?.value;
    if (typeof fn !== "function" || token === "random")
      throw Error("Unknown math function or constant: " + token);
    expect("(");
    const args = [sum()];
    while (tokens[index] === ",") { index++; args.push(sum()); }
    expect(")");
    if (!["min", "max", "hypot"].includes(token) && args.length !== fn.length)
      throw Error(token + " expects " + fn.length + " arguments");
    return fn(...args);
  }
  function power(): number {
    if (tokens[index] === "-") { index++; return -power(); }
    if (tokens[index] === "+") { index++; return power(); }
    const value = atom();
    if (tokens[index] === "^" || tokens[index] === "**") {
      index++;
      return value ** power();
    }
    return value;
  }
  function product(): number {
    let value = power();
    while (["*", "/", "%"].includes(tokens[index])) {
      const op = tokens[index++], right = power();
      value = op === "*" ? value * right : op === "/" ? value / right : value % right;
    }
    return value;
  }
  function sum(): number {
    let value = product();
    while (tokens[index] === "+" || tokens[index] === "-") {
      const op = tokens[index++], right = product();
      value = op === "+" ? value + right : value - right;
    }
    return value;
  }
  const value = sum();
  if (index !== tokens.length) throw Error("Unexpected token: " + tokens[index]);
  if (!Number.isFinite(value)) throw Error("Result is outside the finite real numbers");
  return value;
}
