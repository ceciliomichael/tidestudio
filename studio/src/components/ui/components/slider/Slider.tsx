"use client";
import "../../utilities/focusModality";
import { useRef, type CSSProperties } from "react";
import { useMergedRef } from "../../utilities/useMergedRef";
import { useFormReset } from "../../utilities/useFormReset";
import type { ElementProps, ValueState } from "../../utilities/types";
import { useControllableState } from "../../utilities/useControllableState";
import s from "./Slider.module.css";
export interface SliderProps
  extends ElementProps<"input", "type" | "value" | "defaultValue">,
    ValueState<number> {
  label: string;
}
export function Slider({
  label,
  value: controlled,
  defaultValue,
  onValueChange,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  style,
  ref,
  ...props
}: SliderProps) {
  const input = useRef<HTMLInputElement>(null);
  const mergedRef = useMergedRef(input, ref);
  const [value, setValue, reset] = useControllableState(
    controlled,
    defaultValue ?? Number(min),
    onValueChange,
  );
  useFormReset(input, reset, props.form);
  const range = Number(max) - Number(min);
  const percent =
    range > 0
      ? Math.max(0, Math.min(100, ((value - Number(min)) / range) * 100))
      : 0;
  return (
    <label className={s.group}>
      <span>
        {label}
        <output aria-hidden="true">{value}</output>
      </span>
      <input
        {...props}
        ref={mergedRef}
        aria-label={props["aria-label"] ?? label}
        type="range"
        style={
          { ...style, "--slider-progress": `${percent}%` } as CSSProperties
        }
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => {
          onChange?.(e);
          setValue(e.currentTarget.valueAsNumber);
        }}
      />
    </label>
  );
}
