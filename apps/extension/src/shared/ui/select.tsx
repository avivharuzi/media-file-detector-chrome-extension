import { KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

interface SelectOption<T extends string> {
  value: T;
  label: string;
}

interface SelectProps<T extends string> {
  label: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  /** Visually hide the label (still read by screen readers). */
  hideLabel?: boolean;
  size?: 'sm' | 'md';
}

/**
 * Dropdown drawn in the page. Native <select> menus are drawn by macOS as a
 * separate window, which shows up oversized and misplaced in extension popups.
 */
export const Select = <T extends string>({
  label,
  value,
  options,
  onChange,
  hideLabel,
  size = 'sm',
}: SelectProps<T>) => {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const current = options.find((option) => option.value === value);

  useEffect(() => {
    if (!open) {
      return;
    }

    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener('pointerdown', onPointerDown);

    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const openMenu = () => {
    setActive(
      Math.max(
        0,
        options.findIndex((option) => option.value === value)
      )
    );
    setOpen(true);
  };

  const choose = (index: number) => {
    const option = options[index];

    if (option) {
      onChange(option.value);
    }

    setOpen(false);
    buttonRef.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault();
        openMenu();
      }
      return;
    }

    if (event.key === 'Escape' || event.key === 'Tab') {
      setOpen(false);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => Math.min(options.length - 1, i + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      setActive(event.key === 'Home' ? 0 : options.length - 1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(active);
    }
  };

  const height = size === 'sm' ? 'h-8 text-sm' : 'h-9 text-sm';

  return (
    <div ref={ref} className="relative flex items-center gap-2">
      <span
        id={`${id}-label`}
        className={
          hideLabel
            ? 'sr-only'
            : 'text-xs font-medium text-zinc-500 dark:text-zinc-400'
        }
      >
        {label}
      </span>
      <button
        ref={buttonRef}
        type="button"
        role="combobox"
        aria-controls={`${id}-listbox`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={`${id}-label ${id}-value`}
        aria-activedescendant={open ? `${id}-option-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onKeyDown}
        className={`${height} inline-flex min-w-44 items-center justify-between gap-2 rounded-md border border-zinc-200 bg-white pr-2 pl-2.5 text-left shadow-xs transition outline-none hover:border-zinc-300 focus-visible:border-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:border-zinc-600 ${
          open ? 'border-indigo-500 ring-2 ring-indigo-500/20' : ''
        }`}
      >
        <span id={`${id}-value`} className="truncate">
          {current?.label}
        </span>
        <ChevronDown
          className={`size-4 shrink-0 text-zinc-400 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <ul
          id={`${id}-listbox`}
          role="listbox"
          aria-labelledby={`${id}-label`}
          className="absolute top-full right-0 z-30 mt-1.5 w-full min-w-52 overflow-hidden rounded-lg border border-zinc-200 bg-white p-1 shadow-lg shadow-zinc-900/10 dark:border-zinc-700 dark:bg-zinc-800"
        >
          {options.map((option, index) => {
            const selected = option.value === value;

            return (
              <li
                key={option.value}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={selected}
                onPointerEnter={() => setActive(index)}
                onClick={() => choose(index)}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-sm ${
                  index === active
                    ? 'bg-zinc-100 text-zinc-900 dark:bg-zinc-700 dark:text-white'
                    : 'text-zinc-700 dark:text-zinc-200'
                } ${selected ? 'font-medium' : ''}`}
              >
                {option.label}
                {selected && (
                  <Check className="size-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
