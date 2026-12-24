'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

import { IconMapPin, IconX } from '@/components/design-system/icons';
import { encodeQuery, getJson } from '@/lib/api';
import type { CitySuggestion } from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

const MIN_CHARS_FOR_SUGGESTIONS = 2;

export function CityAutocomplete({
  id,
  value,
  onChange,
  onSelect,
  placeholder,
  ariaLabel,
  disabled = false,
  variant = 'search',
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  onSelect?: (city: CitySuggestion) => void;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  variant?: 'search' | 'hero';
}) {
  const { tr } = useLocale();
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);

  const [focused, setFocused] = useState(false);
  const [suggestions, setSuggestions] = useState<CitySuggestion[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [loading, setLoading] = useState(false);

  const trimmed = value.trim();
  const canQuery = !disabled && trimmed.length >= MIN_CHARS_FOR_SUGGESTIONS;

  useEffect(() => {
    if (!canQuery) {
      setSuggestions([]);
      setActiveIndex(-1);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      const url = `/api/v1/cities?${encodeQuery([
        ['q', trimmed],
        ['limit', '8'],
      ])}`;
      getJson<CitySuggestion[]>(url, { signal: controller.signal })
        .then((items) => {
          setSuggestions(items);
          setActiveIndex(-1);
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setSuggestions([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 140);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [canQuery, trimmed]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setFocused(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const showDropdown = focused && canQuery && (suggestions.length > 0 || loading);

  const pickCity = (city: CitySuggestion) => {
    onChange(city.name);
    setFocused(false);
    setActiveIndex(-1);
    onSelect?.(city);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!showDropdown || suggestions.length === 0) {
      if (event.key === 'Escape') {
        setFocused(false);
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (event.key === 'Enter' && activeIndex >= 0 && suggestions[activeIndex]) {
      event.preventDefault();
      pickCity(suggestions[activeIndex]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setFocused(false);
      setActiveIndex(-1);
    }
  };

  const inputClass =
    variant === 'hero'
      ? 'h-12 w-full rounded-[var(--radius-control)] bg-transparent pl-9 pr-8 text-sm text-ink placeholder:text-ink-muted focus:bg-surface-subtle/60 focus-ring disabled:opacity-50'
      : 'h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface pl-9 pr-8 text-sm text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring disabled:cursor-not-allowed disabled:opacity-55';

  return (
    <div ref={containerRef} className="relative flex w-full items-center">
      <span className="pointer-events-none absolute left-3 flex items-center text-ink-muted">
        <IconMapPin className="h-4 w-4" />
      </span>
      <label htmlFor={id} className="sr-only">
        {ariaLabel ?? tr('Miasto', 'City')}
      </label>
      <input
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showDropdown}
        aria-controls={showDropdown ? listboxId : undefined}
        aria-activedescendant={
          showDropdown && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined
        }
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        placeholder={placeholder ?? tr('Miasto', 'City')}
        value={value}
        onFocus={() => setFocused(true)}
        onChange={(event) => {
          onChange(event.target.value);
          setFocused(true);
        }}
        onKeyDown={onKeyDown}
        className={inputClass}
      />

      {value && !disabled ? (
        <button
          type="button"
          onClick={() => {
            onChange('');
            setSuggestions([]);
            setActiveIndex(-1);
          }}
          aria-label={tr('Wyczyść miasto', 'Clear city')}
          className="absolute right-2 inline-flex h-6 w-6 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink cursor-pointer"
        >
          <IconX className="h-3.5 w-3.5" />
        </button>
      ) : null}

      {showDropdown ? (
        <ul
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+0.375rem)] z-40 max-h-64 overflow-y-auto rounded-[var(--radius-control)] border border-line-strong bg-surface p-1 shadow-popover"
        >
          {loading && suggestions.length === 0 ? (
            <li className="px-3 py-2 text-xs text-ink-muted">
              {tr('Szukam miast...', 'Searching cities...')}
            </li>
          ) : (
            suggestions.map((item, index) => {
              const active = index === activeIndex;
              return (
                <li
                  key={`${item.name}-${item.voivodeship ?? ''}`}
                  id={`${listboxId}-opt-${index}`}
                  role="option"
                  aria-selected={active}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    pickCity(item);
                  }}
                  onMouseEnter={() => setActiveIndex(index)}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                    active
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/20 dark:text-brand-200'
                      : 'text-ink hover:bg-surface-subtle'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{item.name}</p>
                    {item.voivodeship ? (
                      <p className="truncate text-[11px] text-ink-muted">
                        {item.voivodeship}
                      </p>
                    ) : null}
                  </div>
                  {item.activity_count > 0 ? (
                    <span className="shrink-0 rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] font-semibold text-ink-secondary tabular-nums">
                      {item.activity_count}
                    </span>
                  ) : null}
                </li>
              );
            })
          )}
        </ul>
      ) : null}
    </div>
  );
}
