// Design fixture only. One part, square test bed and fixed drill.mjs rates.
// The eventual client must show the totals returned by POST /quotes.
export function estimate(size, quantity) {
  if (size.length !== 3 || !size.every(n => Number.isFinite(n) && n > 0)) return null;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) return null;

  const [x, y, z] = size.map(Math.ceil);
  const capacity = Math.floor(100 / (x + 2)) * Math.floor(100 / (y + 2));
  if (!capacity || z > 100) return null;
  const beds = Math.ceil(quantity / capacity);
  const milligrams = Math.ceil(x * y * z * 0.31) * quantity;
  const seconds = Math.ceil(milligrams / 5) + beds * 300;
  if (seconds > 30 * 86400) return null;

  // All amounts are in kopecks. Round each cost up separately.
  const plastic = Math.ceil(milligrams * 100000 / 1000000);
  const machine = Math.ceil(seconds * 10000 / 3600);
  const labor = Math.ceil(beds * 600 * 12000 / 3600);
  const direct = plastic + machine + labor + 500;
  const reserve = Math.ceil(direct / 100);
  const print = Math.max(1000, Math.ceil((direct + reserve) * 10 / 9));
  const delivery = 35000;
  return { print, delivery, total: print + delivery };
}
