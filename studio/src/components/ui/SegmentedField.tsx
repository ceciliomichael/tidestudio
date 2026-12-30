import type { LucideIcon } from "lucide-react";
import { ToggleGroup } from "./components/toggle-group/ToggleGroup";

export type SegmentedFieldOption<T extends string> = {
  label: string;
  value: T;
  icon?: LucideIcon;
};

type Props<T extends string> = {
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  onChange: (value: T) => void;
  options: readonly SegmentedFieldOption<T>[];
  value: T;
};

export function SegmentedField<T extends string>({ ariaLabel, className = "", disabled, onChange, options, value }: Props<T>) {
  return (
    <ToggleGroup
      label={ariaLabel ?? "Choose option"}
      className={["ui-segmented-field", className].filter(Boolean).join(" ")}
      disabled={disabled}
      type="single"
      size="sm"
      variant="ghost"
      items={options.map(({ label, value, icon: Icon }) => ({ label, value, icon: Icon ? <Icon aria-hidden="true" /> : undefined }))}
      value={value}
      onValueChange={(next) => {
        const option = options.find(item => item.value === next);
        if (option) onChange(option.value);
      }}
    />
  );
}
