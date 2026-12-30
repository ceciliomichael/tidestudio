import { ChevronDown } from "lucide-react";
import type { CSSProperties } from "react";
import { Dropdown as SurfaceDropdown } from "./components/dropdown/Dropdown";
import { DropdownMenu } from "./components/dropdown-menu/DropdownMenu";

export type DropdownOption<T extends string> = {
  label: string;
  value: T;
  badge?: string;
};

export function optionLabel(option: DropdownOption<string>) {
  return option.badge ? option.label + " · " + option.badge : option.label;
}

type Props<T extends string> = {
  value: T;
  options: DropdownOption<T>[];
  ariaLabel: string;
  onChange: (value: T) => void;
  menuClassName?: string;
  maxMenuHeight?: number;
  mode?: "select" | "action";
  disabled?: boolean;
};

export function Dropdown<T extends string>({ value, options, ariaLabel, onChange, menuClassName = "", maxMenuHeight = 320, mode = "select", disabled = false }: Props<T>) {
  const style = { "--studio-menu-height": maxMenuHeight + "px" } as CSSProperties;
  if (mode === "action") {
    return (
      <DropdownMenu
        label={ariaLabel}
        className={["studio-action-dropdown", "ui-dropdown", "ui-dropdown--action", menuClassName].filter(Boolean).join(" ")}
        style={style}
        align="end"
        iconOnly
        triggerContent={<ChevronDown aria-hidden="true" />}
        triggerProps={{ size: "sm", variant: "ghost", className: "ui-dropdown__trigger" }}
        disabled={disabled}
        items={options.map(option => ({ id: option.value, label: optionLabel(option), onSelect: () => onChange(option.value) }))}
      />
    );
  }
  return (
    <div className={["studio-select-dropdown", "ui-dropdown", menuClassName].filter(Boolean).join(" ")} style={style}>
      <SurfaceDropdown
        value={value}
        label={ariaLabel}
        placeholder={options[0] ? optionLabel(options[0]) : value}
        options={options.map(option => ({ value: option.value, label: optionLabel(option) }))}
        className="ui-dropdown__trigger"
        disabled={disabled}
        onValueChange={next => {
          const option = options.find(item => item.value === next);
          if (option) onChange(option.value);
        }}
      />
    </div>
  );
}
