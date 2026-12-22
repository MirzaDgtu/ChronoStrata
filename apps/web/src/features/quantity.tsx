import { Minus, Plus } from "lucide-react";
export function Quantity({
  id,
  quantity,
  copies,
  disabled = false,
}: {
  id: string;
  quantity: number;
  copies: (value: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="quantity">
      <label htmlFor={id}>Количество</label>
      <div className="stepper">
        <button
          type="button"
          className="icon"
          aria-label="На одну меньше"
          disabled={disabled || quantity <= 1}
          onClick={() => copies(quantity - 1)}
        >
          <Minus />
        </button>
        <input
          type="number"
          id={id}
          required
          min={1}
          max={100}
          disabled={disabled}
          value={quantity || ""}
          onChange={(e) => copies(+e.target.value)}
        />
        <button
          type="button"
          className="icon"
          aria-label="На одну больше"
          disabled={disabled || quantity >= 100}
          onClick={() => copies(quantity + 1)}
        >
          <Plus />
        </button>
      </div>
    </div>
  );
}
