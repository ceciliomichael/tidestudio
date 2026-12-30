import { cx } from "../../utilities/classes";
import type { RootProps, ControlSize, Tone } from "../../utilities/types";
import s from "./Progress.module.css";
export interface ProgressProps extends RootProps<"div"> {
  value: number;
  max?: number;
  label: string;
  showValue?: boolean;
  variant?: "default" | "segmented";
  size?: ControlSize;
  tone?: Tone;
}
export function Progress({
  value,
  max = 100,
  label,
  showValue = true,
  variant = "default",
  size = "md",
  tone = "neutral",
  className,
  ...props
}: ProgressProps) {
  const limit = Math.max(1, max);
  const current = Math.max(0, Math.min(limit, value));
  return (
    <div
      {...props}
      className={cx(s.root, className)}
      data-variant={variant}
      data-size={size}
      data-tone={tone}
    >
      <div className={s.label}>
        <span>{label}</span>
        {showValue && <span>{Math.round((current / limit) * 100)}%</span>}
      </div>
      <progress aria-label={label} value={current} max={limit} />
    </div>
  );
}
