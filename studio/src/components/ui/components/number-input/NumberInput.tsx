"use client";
import { useRef } from "react";
import { useMergedRef } from "../../utilities/useMergedRef";
import { useFormReset } from "../../utilities/useFormReset";
import { Input, type InputProps } from "../input/Input";
import { IconButton } from "../button/Button";
import type { ValueState } from "../../utilities/types";
import { useControllableState } from "../../utilities/useControllableState";
import s from "./NumberInput.module.css";
export interface NumberInputProps
  extends Omit<
      InputProps,
      | "type"
      | "value"
      | "defaultValue"
      | "onValueChange"
      | "min"
      | "max"
      | "step"
    >,
    ValueState<number | null> {
  min?: number;
  max?: number;
  step?: number;
}
export function NumberInput({
  value: controlled,
  defaultValue = null,
  onValueChange,
  onChange,
  min,
  max,
  step = 1,
  size = "md",
  disabled,
  readOnly,
  ref,
  ...props
}: NumberInputProps) {
  const input = useRef<HTMLInputElement>(null);
  const mergedRef = useMergedRef(input, ref);
  const [value, setValue, reset] = useControllableState(
    controlled,
    defaultValue,
    onValueChange,
  );
  useFormReset(input, reset, props.form);
  function adjust(direction: number) {
    const next = (value ?? 0) + direction * step;
    setValue(
      Math.max(
        min ?? -Infinity,
        Math.min(max ?? Infinity, Number(next.toPrecision(12))),
      ),
    );
  }
  return (
    <div className={s.group}>
      <IconButton
        label="Decrease value"
        size={size}
        disabled={
          disabled ||
          readOnly ||
          (min !== undefined && value !== null && value <= min)
        }
        onClick={() => adjust(-1)}
      >
        −
      </IconButton>
      <Input
        {...props}
        ref={mergedRef}
        type="number"
        size={size}
        value={value ?? ""}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        readOnly={readOnly}
        onChange={(e) => {
          onChange?.(e);
          setValue(
            Number.isNaN(e.currentTarget.valueAsNumber)
              ? null
              : e.currentTarget.valueAsNumber,
          );
        }}
      />
      <IconButton
        label="Increase value"
        size={size}
        disabled={
          disabled ||
          readOnly ||
          (max !== undefined && value !== null && value >= max)
        }
        onClick={() => adjust(1)}
      >
        +
      </IconButton>
    </div>
  );
}
