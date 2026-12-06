export class Failure extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
// Find the minimal contiguous replacement relative to the common ancestor.
function change(base: string, next: string) {
  let start = 0,
    end = base.length,
    tail = next.length;
  while (start < end && start < tail && base[start] === next[start]) start++;
  while (end > start && tail > start && base[end - 1] === next[tail - 1]) {
    end--;
    tail--;
  }
  return { start, end, text: next.slice(start, tail) };
}
export function merge(base: string, current: string, proposed: string): string {
  if (base === current || proposed === current) return proposed;
  if (base === proposed) return current;
  const [a, b] = [change(base, current), change(base, proposed)].sort(
    (x, y) => x.start - y.start || x.end - y.end,
  );
  if (a.end > b.start || (a.start === b.start && a.end === b.end))
    throw new Failure(409, "Edits overlap. Your draft is still in the editor.");
  return (
    base.slice(0, a.start) +
    a.text +
    base.slice(a.end, b.start) +
    b.text +
    base.slice(b.end)
  );
}
