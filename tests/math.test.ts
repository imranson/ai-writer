import { test } from "node:test";
import assert from "node:assert/strict";
import { calculate } from "../src/math.ts";

test("calculator handles signed powers, scientific notation and nested functions", () => {
  assert.equal(calculate("2^-3"), 0.125);
  assert.equal(calculate("1.5e2 / (2 + 3)"), 30);
  assert.equal(calculate("max(-2, hypot(3, 4), sin(pi / 2))"), 5);
});

test("calculator rejects invalid syntax, invalid arity and non-finite results", () => {
  for (const expression of ["2 +", "(3", "1 2", "sqrt(4, 9)", "1 / 0", "sqrt(-1)", "unknown(1)"]) {
    assert.throws(() => calculate(expression), Error, expression);
  }
});
