"use client";
import "../../utilities/focusModality";
import { useRef, type CSSProperties, type PointerEvent } from "react";
import { cx } from "../../utilities/classes";
import type { RootProps, ValueState } from "../../utilities/types";
import { useControllableState } from "../../utilities/useControllableState";
import { useFormReset } from "../../utilities/useFormReset";
import s from "./RangeSlider.module.css";

export type RangeSliderValue = [number, number];
export interface RangeSliderProps
  extends RootProps<"div", "onChange">,
    ValueState<RangeSliderValue> {
  label: string;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  name?: string;
  form?: string;
  lowerLabel?: string;
  upperLabel?: string;
}
export function RangeSlider({
  label,
  value: controlled,
  defaultValue,
  onValueChange,
  min = 0,
  max = 100,
  step = 1,
  disabled = false,
  name,
  form,
  lowerLabel = "Minimum",
  upperLabel = "Maximum",
  className,
  style,
  ...props
}: RangeSliderProps) {
  const lowerInput = useRef<HTMLInputElement>(null);
  const upperInput = useRef<HTMLInputElement>(null);
  const upperBound = Math.max(min, max);
  const increment = Number.isFinite(step) && step > 0 ? step : 1;
  const maxSteps = Math.floor((upperBound - min) / increment + 1e-9);
  const [value, setValue, reset] = useControllableState(
    controlled,
    defaultValue ?? [min, upperBound],
    onValueChange,
  );
  useFormReset(lowerInput, reset, form);
  const span = upperBound - min;
  function normalize(number: number) {
    const steps = Math.max(
      0,
      Math.min(maxSteps, Math.round((number - min) / increment)),
    );
    return Number((min + steps * increment).toPrecision(12));
  }
  const lower = normalize(Math.min(...value));
  const upper = normalize(Math.max(...value));
  function change(which: 0 | 1, next: number) {
    const n = normalize(next);
    const pair: RangeSliderValue =
      which === 0 ? [Math.min(n, upper), upper] : [lower, Math.max(n, lower)];
    if (pair[0] !== lower || pair[1] !== upper) setValue(pair);
  }
  function choose(event: PointerEvent<HTMLDivElement>) {
    if (
      disabled ||
      event.target !== event.currentTarget ||
      event.button !== 0 ||
      span === 0
    )
      return;
    const rect = event.currentTarget.getBoundingClientRect();
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const ratio =
      (event.clientX - rect.left - 6) / Math.max(1, rect.width - 12);
    const target = normalize(min + span * (rtl ? 1 - ratio : ratio));
    const which = Math.abs(target - lower) < Math.abs(target - upper) ? 0 : 1;
    change(which, target);
    (which === 0 ? lowerInput : upperInput).current?.focus();
  }
  return (
    <div
      {...props}
      role="group"
      aria-label={props["aria-label"] ?? label}
      className={cx(s.root, className)}
      data-disabled={disabled}
      style={
        {
          ...style,
          "--ss-range-start": (span ? ((lower - min) / span) * 100 : 0) + "%",
          "--ss-range-end": (span ? ((upper - min) / span) * 100 : 100) + "%",
        } as CSSProperties
      }
    >
      <div className={s.label}>
        <span>{label}</span>
        <output aria-hidden="true">
          {lower} - {upper}
        </output>
      </div>
      <div className={s.track} onPointerDown={choose}>
        <div className={s.fill} aria-hidden="true" />
        <input
          ref={lowerInput}
          type="range"
          aria-label={label + " " + lowerLabel}
          aria-valuemax={upper}
          min={min}
          max={upperBound}
          step={increment}
          value={lower}
          disabled={disabled}
          name={name ? name + "Min" : undefined}
          form={form}
          onChange={(e) => change(0, e.currentTarget.valueAsNumber)}
          data-thumb="lower"
          data-at-end={lower === upperBound}
        />
        <input
          ref={upperInput}
          type="range"
          aria-label={label + " " + upperLabel}
          aria-valuemin={lower}
          min={min}
          max={upperBound}
          step={increment}
          value={upper}
          disabled={disabled}
          name={name ? name + "Max" : undefined}
          form={form}
          onChange={(e) => change(1, e.currentTarget.valueAsNumber)}
          data-thumb="upper"
        />
      </div>
    </div>
  );
}
