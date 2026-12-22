import { useState } from "react";
import { postalError, postalRegion } from "@/shared/postal";

export function PostalInput({
  initial = "",
  onChange,
}: {
  initial?: string;
  onChange?: (value: string) => void;
}) {
  const [value, set] = useState(initial);
  const [touched, touch] = useState(false);
  const message = postalError(value);
  const error = (touched || value.length >= 6) && message;
  return (
    <label>
      Почтовый индекс
      <input
        name="Индекс"
        required
        inputMode="numeric"
        autoComplete="postal-code"
        placeholder="101000"
        value={value}
        onChange={(e) => {
          set(e.target.value);
          onChange?.(e.target.value);
        }}
        ref={(el) => {
          el?.setCustomValidity(message);
        }}
        onBlur={() => touch(true)}
        onInvalid={() => touch(true)}
        aria-invalid={!!error}
        aria-describedby="postal-hint"
      />
      <span
        id="postal-hint"
        aria-live="polite"
        className={error ? "error" : "muted"}
      >
        {error ||
          (message
            ? "6 цифр без пробелов"
            : "✓ Индекс найден · " + postalRegion(value))}
      </span>
    </label>
  );
}
