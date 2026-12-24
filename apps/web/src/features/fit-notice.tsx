import { TriangleAlert } from "lucide-react";
import type { checkBatch } from "@/shared/fit";
import { formatSize } from "./dimensions";

export function FitNotice({
  issue,
  apply,
  disabled,
}: {
  issue: ReturnType<typeof checkBatch>;
  apply: (sizes: number[][]) => void;
  disabled: boolean;
}) {
  if (!issue) return null;
  const { adjustment, dimensions, material } = issue;
  const { bed, scale, sizes } = adjustment ?? {};
  return (
    <div className="fit-notice" role="alert">
      <strong>
        <TriangleAlert size={19} aria-hidden />
        {issue.mixed
          ? "Выберите один материал для всей партии"
          : !bed
            ? "Нет доступного принтера для " + material
            : dimensions?.length === 1
              ? "Деталь не помещается на стол"
              : "Все детали нельзя напечатать на одном принтере в текущем размере"}
      </strong>
      {bed && dimensions ? (
        <>
          <p>
            Доступно для {material} с учётом отступов — {formatSize(bed)} мм.
            Поворот на столе уже учтён.
          </p>
          {dimensions.map((d, i) => (
            <p key={i}>
              {dimensions.length > 1 && "Деталь " + (i + 1) + " · "}
              Сейчас — {formatSize(d)} мм
              {sizes && (
                <>
                  <br />
                  После подгонки — {formatSize(sizes[i])} мм
                </>
              )}
            </p>
          ))}
          {sizes && scale ? (
            <>
              <p>
                Уменьшим {sizes.length === 1 ? "деталь" : "все детали"}{" "}
                пропорционально. Исходный файл сохранится.
              </p>
              <button
                type="button"
                className="outlined"
                disabled={disabled}
                onClick={() => apply(sizes)}
              >
                Подогнать до{" "}
                {(scale * 100).toLocaleString("ru", {
                  maximumFractionDigits: 3,
                })}{" "}
                %
              </button>
            </>
          ) : (
            <p>
              Автоподгонка выходит за пределы допустимых размеров. Измените
              габариты вручную.
            </p>
          )}
        </>
      ) : (
        <p>Смените материал в параметрах печати.</p>
      )}
    </div>
  );
}
