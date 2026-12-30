import type { InputHTMLAttributes, ReactNode } from "react";
import { Input } from "./components/input/Input";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "className"> & {
  label: ReactNode;
  hint?: ReactNode;
  layout?: "stacked" | "inline";
  compact?: boolean;
};

export function InputField({ label, hint, layout = "stacked", compact = false, id, size, ...props }: Props) {
  return (
    <label className={["ui-input-field", layout === "inline" && "ui-input-field--inline"].filter(Boolean).join(" ")} htmlFor={id}>
      <span className="ui-input-field__label">{label}</span>
      <Input className="ui-input" size={compact ? "sm" : "md"} htmlSize={size} id={id} {...props} />
      {hint ? <span className="ui-input-field__hint">{hint}</span> : null}
    </label>
  );
}
