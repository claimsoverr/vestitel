import { clsx } from "clsx";
import { Field } from "../Field";
import { formControlStyles } from "../FormControl";
import type { SelectProps } from "./Select.types";

export function Select({
  label,
  layout = "stack",
  options,
  groups,
  hint,
  error,
  id,
  required,
  className,
  ...rest
}: SelectProps) {
  return (
    <Field
      label={label}
      layout={layout}
      hint={hint}
      error={error}
      id={id}
      required={required}
      className={className}
    >
      {(controlProps) => (
        <select
          className={clsx(
            formControlStyles.control,
            layout === "inline" && formControlStyles.inline,
          )}
          {...controlProps}
          {...rest}
        >
          {groups
            ? groups.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.options.map((opt) => (
                    <option
                      key={opt.value}
                      value={opt.value}
                      disabled={opt.disabled}
                    >
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
              ))
            : options?.map((opt) => (
                <option
                  key={opt.value}
                  value={opt.value}
                  disabled={opt.disabled}
                >
                  {opt.label}
                </option>
              ))}
        </select>
      )}
    </Field>
  );
}
