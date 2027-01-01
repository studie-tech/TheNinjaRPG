import { Minus, Plus } from "lucide-react";
import type { UseFormRegister, UseFormSetValue } from "react-hook-form";
import { useDebouncedCallback } from "@/hooks/useDebouncedCallback";
import { clamp, round } from "@/utils/math";

interface SliderFieldProps {
  id: string;
  label?: string;
  default: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  error?: string;
  watchedValue: number;
  watchedTotal?: number;
  formatWatchedValue?: (value: number) => string;
  setValue: UseFormSetValue<any>;
  register: UseFormRegister<any>;
  preventDebounce?: boolean;
  disabled?: boolean;
}

const SliderField: React.FC<SliderFieldProps> = (props) => {
  // Debounced setValue
  const debouncedSetValue = useDebouncedCallback(
    (id: string, value: number) => props.setValue(id, value),
    250,
  );

  // Debounced setValue for slider changes
  const handleChange = (id: string, value: number) => {
    if (props.disabled) return;

    if (props.preventDebounce) {
      props.setValue(id, value);
    } else {
      debouncedSetValue(id, value);
    }
  };

  // The selection is always shown, including zero, without forced decimals.
  const selectedLabel = props.formatWatchedValue
    ? props.formatWatchedValue(props.watchedValue)
    : [
        `Selected: ${formatSliderNumber(props.watchedValue)}`,
        props.watchedTotal !== undefined
          ? `/ ${formatSliderNumber(props.watchedTotal)}`
          : "",
        props.unit ?? "",
      ]
        .filter(Boolean)
        .join(" ");

  return (
    <div className="m-1 min-w-0">
      <label htmlFor={props.id} className="block font-medium">
        {props.label ? `${props.label}.` : ""}
        {selectedLabel ? ` ${selectedLabel}` : ""}
      </label>
      <SliderStepper
        value={props.watchedValue}
        disabled={props.disabled}
        onDecrement={() => {
          if (!props.disabled && props.watchedValue > props.min) {
            props.setValue(
              props.id,
              Math.max(props.min, round(props.watchedValue - (props.step ?? 1), 6)),
            );
          }
        }}
        onIncrement={() => {
          if (!props.disabled && props.watchedValue < props.max) {
            props.setValue(
              props.id,
              Math.min(props.max, round(props.watchedValue + (props.step ?? 1), 6)),
            );
          }
        }}
        inputProps={{
          ...props?.register?.(props.id, { valueAsNumber: true }),
          id: props.id,
          min: props.min,
          max: props.max,
          step: props.step ?? 1,
          disabled: props.disabled,
          defaultValue: props.default,
          onChange: (e) => handleChange(props.id, Number(e.target.value)),
        }}
      />
      {props.error && <p className="text-red-500 text-xs italic"> {props.error}</p>}
    </div>
  );
};

export default SliderField;

interface UncontrolledSliderFieldProps {
  id: string;
  label?: string;
  value: number;
  min: number;
  max: number;
  setValue: (value: number) => void;
}
export const UncontrolledSliderField: React.FC<UncontrolledSliderFieldProps> = (
  props,
) => {
  return (
    <div className="min-w-0">
      {props.label && (
        <label htmlFor={props.id} className="block font-medium">
          {props.label}
        </label>
      )}
      <SliderStepper
        value={props.value}
        onDecrement={() => props.setValue(Math.max(props.min, props.value - 1))}
        onIncrement={() => props.setValue(Math.min(props.max, props.value + 1))}
        inputProps={{
          id: props.id,
          value: props.value,
          min: props.min,
          max: props.max,
          onChange: (e) => props.setValue(parseInt(e.target.value, 10)),
        }}
      />
    </div>
  );
};

const STEPPER_BUTTON_CLASS =
  "inline-flex size-10 shrink-0 items-center justify-center rounded-full text-primary hover:bg-primary/10 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed";

/** Keep native drag and keyboard behavior, including fractional steps and dynamic caps. */
const SliderStepper: React.FC<{
  value: number;
  disabled?: boolean;
  onDecrement: () => void;
  onIncrement: () => void;
  inputProps: React.ComponentProps<"input"> & { min: number; max: number };
}> = ({ value, disabled, onDecrement, onIncrement, inputProps }) => {
  const { min, max } = inputProps;
  const progress = (current: number) =>
    max > min ? `${clamp((current - min) / (max - min), 0, 1) * 100}%` : "0%";
  return (
    <div className={`flex items-center gap-1 ${disabled ? "opacity-50" : ""}`}>
      <button
        type="button"
        aria-label="Decrease"
        aria-controls={inputProps.id}
        disabled={disabled}
        className={STEPPER_BUTTON_CLASS}
        onClick={onDecrement}
      >
        <Minus className="size-5" />
      </button>
      <input
        type="range"
        {...inputProps}
        className="game-slider text-primary focus-visible:ring-ring h-10 min-w-0 flex-1 cursor-pointer appearance-none rounded-full bg-transparent focus-visible:ring-2 focus-visible:outline-hidden disabled:cursor-not-allowed"
        style={{ "--progress": progress(value) } as React.CSSProperties}
        // Form updates can be debounced. Keep the fill with the thumb while dragging.
        onInput={(event) => {
          const input = event.currentTarget;
          input.style.setProperty("--progress", progress(input.valueAsNumber));
        }}
      />
      <button
        type="button"
        aria-label="Increase"
        aria-controls={inputProps.id}
        disabled={disabled}
        className={STEPPER_BUTTON_CLASS}
        onClick={onIncrement}
      >
        <Plus className="size-5" />
      </button>
    </div>
  );
};

/** Thousands separators and at most two decimals, so whole values print as "500". */
export const formatSliderNumber = (value: number) =>
  value.toLocaleString(undefined, { maximumFractionDigits: 2 });
