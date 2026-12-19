import { useId } from 'react';

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}

/** Accessible toggle: a real checkbox (role="switch") styled as a pill. */
export const Switch = ({
  checked,
  onChange,
  label,
  description,
  disabled,
}: SwitchProps) => {
  const id = useId();

  return (
    <label
      htmlFor={id}
      className={`group flex cursor-pointer items-center gap-2.5 select-none ${
        disabled ? 'cursor-not-allowed opacity-50' : ''
      }`}
    >
      <span className="relative inline-flex shrink-0">
        <input
          id={id}
          type="checkbox"
          role="switch"
          className="peer sr-only"
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="h-5 w-9 rounded-full bg-zinc-300 transition-colors peer-checked:bg-indigo-600 peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-500 peer-focus-visible:ring-offset-2 dark:bg-zinc-700 dark:peer-checked:bg-indigo-500 dark:peer-focus-visible:ring-offset-zinc-900" />
        <span className="absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4" />
      </span>
      <span className="flex flex-col">
        <span className="text-sm font-medium text-zinc-700 dark:text-zinc-200">
          {label}
        </span>
        {description && (
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            {description}
          </span>
        )}
      </span>
    </label>
  );
};
