"use client";
import "../../utilities/focusModality";
import { useId, useRef } from "react";
import { cx } from "../../utilities/classes";
import type {
  CheckedState,
  ControlSize,
  ElementProps,
} from "../../utilities/types";
import { useControllableState } from "../../utilities/useControllableState";
import { useMergedRef } from "../../utilities/useMergedRef";
import { useFormReset } from "../../utilities/useFormReset";
import s from "./Switch.module.css";

export interface SwitchProps
  extends ElementProps<
      "button",
      "children" | "type" | "value" | "defaultValue" | "onChange"
    >,
    CheckedState {
  label: string;
  value?: string;
  size?: ControlSize;
}
export function Switch({
  checked: controlled,
  defaultChecked = false,
  onCheckedChange,
  label,
  name,
  value = "on",
  size = "md",
  disabled = false,
  className,
  id: providedId,
  onClick,
  ref,
  ...props
}: SwitchProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const button = useRef<HTMLButtonElement>(null);
  const mergedRef = useMergedRef(button, ref);
  const [checked, setChecked, reset] = useControllableState(
    controlled,
    defaultChecked,
    onCheckedChange,
  );
  useFormReset(button, reset, props.form);
  return (
    <span className={s.label} data-disabled={disabled}>
      <button
        {...props}
        ref={mergedRef}
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={props["aria-label"] ?? label}
        disabled={disabled}
        onClick={(event) => {
          onClick?.(event);
          if (!event.defaultPrevented) setChecked(!checked);
        }}
        className={cx(s.track, className)}
        data-size={size}
      >
        <svg
          className={s.graphic}
          viewBox="0 0 44 24"
          aria-hidden="true"
          focusable="false"
        >
          <rect className={s.surface} width="44" height="24" rx="12" />
          <circle className={s.thumb} cx="12" cy="12" r="10" />
        </svg>
      </button>
      {name && checked && (
        <input
          type="hidden"
          name={name}
          value={value}
          form={props.form}
          disabled={disabled}
        />
      )}
      <label className={s.text} htmlFor={id}>
        {label}
      </label>
    </span>
  );
}
