// Addressable codes from pochtovyindex.ru (CC BY 4.0), see apps/web/README.md.
import codes from "./postal-codes.json" with { type: "json" };

const ranges = Object.entries(codes).flatMap(([region, list]) =>
  list.split(" ").map((entry) => {
    const [first, last = first] = entry.split("-");
    return { first, last, region };
  }),
);

export function postalRegion(code: string) {
  if (!/^\d{6}$/.test(code)) return;
  return ranges.find(({ first, last }) => code >= first && code <= last)
    ?.region;
}

export function postalError(code: string) {
  if (!/^\d{6}$/.test(code)) return "Введите 6 цифр индекса без пробелов.";
  return postalRegion(code)
    ? ""
    : "Индекс не найден среди адресных индексов России. Проверьте цифры.";
}
