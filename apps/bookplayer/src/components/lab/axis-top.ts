/** The top of an axis with a line halfway: a round number at or above `max`,
 * whose half is a round whole number too. */
export function axisTop(max: number): number {
  const half = Math.max(1, max / 2);
  const magnitude = 10 ** Math.floor(Math.log10(half));
  const round = [1, 2, 3, 4, 5, 6, 8, 10].find((n) => n * magnitude >= half);
  return 2 * (round ?? 10) * magnitude;
}
