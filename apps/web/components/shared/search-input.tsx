'use client';

import { Search, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Input } from '@/components/ui/input';

/** Debounced search box — submits on Enter or after typing pauses. */
export function SearchInput({
  value,
  onChange,
  placeholder = 'Search…',
  label = 'Search',
  debounceMs = 350,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
  debounceMs?: number;
}) {
  const [local, setLocal] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstRender = useRef(true);
  // Latest-callback ref: parents pass inline arrows (new identity per
  // render); depending on `onChange` directly re-fires this effect on
  // every parent render and loops router pushes indefinitely.
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    // Already in sync with the parent (e.g. parent cleared/reset the
    // value, or echoed our own change back) — never echo it back out.
    if (local === value) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => onChangeRef.current(local), debounceMs);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [local, value, debounceMs]);

  // Keep in sync when the value is reset externally (e.g. filters cleared).
  useEffect(() => {
    setLocal(value);
  }, [value]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (timer.current) clearTimeout(timer.current);
    onChange(local);
  };

  return (
    <form onSubmit={submit} role="search" className="relative w-full sm:max-w-xs">
      <label htmlFor="list-search" className="sr-only">
        {label}
      </label>
      <Search
        className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        id="list-search"
        type="search"
        value={local}
        onChange={(event) => setLocal(event.target.value)}
        placeholder={placeholder}
        className="pl-8 pr-8"
      />
      {local && (
        <button
          type="button"
          onClick={() => {
            setLocal('');
            onChange('');
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground focus-ring rounded"
          aria-label="Clear search"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </form>
  );
}
