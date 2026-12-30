import { Switch as SurfaceSwitch } from "./components/switch/Switch";

interface SwitchProps {
  checked: boolean;
  className?: string;
  disabled?: boolean;
  label?: string;
  onChange: (checked: boolean) => void;
}

export function Switch({ checked, className, disabled = false, label, onChange }: SwitchProps) {
  return (
    <SurfaceSwitch
      checked={checked}
      onCheckedChange={onChange}
      label=""
      aria-label={label}
      disabled={disabled}
      size="sm"
      className={["studio-switch", className].filter(Boolean).join(" ")}
    />
  );
}
