import { useRef, useState, useEffect } from "react";
import { reduction } from "./stl";
import { download } from "./download";

type Request = {
  file: File;
  count: number;
  target: number;
  resolve: (file: File | null) => void;
  reject: (error: Error) => void;
};
const mib = (bytes: number) =>
  (bytes / 1048576).toLocaleString("ru", { maximumFractionDigits: 2 }) + " МиБ";

export function useReduction() {
  const [request, setRequest] = useState<Request | null>(null);
  async function prepare(file: File, limit: number) {
    const plan = await reduction(file, limit);
    if (!plan) return file;
    if (file.size > 128 * 1048576)
      throw Error(
        "Для упрощения в браузере выберите STL до 128 МиБ. Уменьшите сетку в редакторе.",
      );
    return new Promise<File | null>((resolve, reject) =>
      setRequest({ file, ...plan, resolve, reject }),
    );
  }
  return {
    prepare,
    reductionDialog: request && (
      <ReduceDialog request={request} clear={() => setRequest(null)} />
    ),
  };
}

function ReduceDialog({
  request,
  clear,
}: {
  request: Request;
  clear: () => void;
}) {
  const { file, count, target, resolve, reject } = request;
  const dialog = useRef<HTMLDialogElement>(null);
  const worker = useRef<Worker | null>(null);
  const [running, setRunning] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    return () => worker.current?.terminate();
  }, []);
  function cancel() {
    worker.current?.terminate();
    clear();
    resolve(null);
  }
  function fail() {
    clear();
    reject(
      Error(
        "Не удалось упростить STL. Уменьшите сетку в редакторе и попробуйте снова.",
      ),
    );
  }
  function start(action: "upload" | "save") {
    setRunning(true);
    try {
      const w = new Worker(new URL("./stl.worker.ts", import.meta.url));
      worker.current = w;
      w.onerror = fail;
      w.onmessage = ({ data }: MessageEvent<ArrayBuffer | null>) => {
        if (!data) return fail();
        const copy = new File(
          [data],
          file.name.replace(/\.stl$/i, "-simplified.stl"),
          {
            type: "model/stl",
          },
        );
        if (action === "save") download(copy);
        clear();
        resolve(action === "upload" ? copy : null);
      };
      w.postMessage({ file, target });
    } catch {
      fail();
    }
  }
  return (
    <dialog
      className="size-dialog"
      ref={dialog}
      aria-labelledby="reduce-title"
      onCancel={cancel}
    >
      <h2 id="reduce-title">Упростить модель?</h2>
      <p>
        {file.name} · {mib(file.size)} · {count.toLocaleString("ru")}{" "}
        треугольников
      </p>
      <p>
        Уменьшим сетку до {target.toLocaleString("ru")} треугольников или
        меньше. Размер копии составит до {mib(84 + 50 * target)}.
      </p>
      <p>
        Оригинал останется без изменений. Мелкие детали могут исчезнуть, а
        размеры измениться. Копию можно скачать без отправки модели на сервер.
      </p>
      {running ? (
        <p role="status">Упрощаем сетку…</p>
      ) : (
        <>
          <button className="primary" onClick={() => start("upload")}>
            Упростить и загрузить
          </button>
          <button className="outlined" onClick={() => start("save")}>
            Упростить и скачать STL
          </button>
        </>
      )}
      <button className="outlined" onClick={cancel}>
        Отмена
      </button>
    </dialog>
  );
}
