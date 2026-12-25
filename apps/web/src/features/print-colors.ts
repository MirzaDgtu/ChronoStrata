import { useRef, useState } from "react";
import type { Part } from "@/shared/core";
import { savePrintColors } from "@/shared/api";

// Coalesce brush strokes while a write is running, keeping the latest design.
export function usePrintColors(version?: string) {
  const [state, set] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const pending = useRef<Part[] | undefined>(undefined);
  const saving = useRef(false);
  async function persist(parts: Part[]) {
    if (!version || !parts.length || parts.some((p) => !p.spoolId)) return;
    pending.current = parts;
    if (saving.current) return;
    saving.current = true;
    set("saving");
    try {
      while (pending.current) {
        const current = pending.current;
        pending.current = undefined;
        await savePrintColors(version, {
          parts: current.map(({ partId, spoolId, paint }) => ({
            partId,
            spoolId,
            paint,
          })),
        });
      }
      set("saved");
    } catch {
      set("failed");
    } finally {
      saving.current = false;
    }
  }
  return { state, persist };
}
