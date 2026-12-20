import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { collectCategoryOptions, getCategoryLabel } from '../types/inventory';

interface CategoryComboboxProps {
  value: string;
  onChange: (value: string) => void;
  existingItems?: Array<{ category: string }>;
  placeholder?: string;
  compact?: boolean;
  ariaLabel?: string;
}

export const CategoryCombobox: React.FC<CategoryComboboxProps> = ({
  value,
  onChange,
  existingItems = [],
  placeholder = 'Type or pick category…',
  compact = false,
  ariaLabel = 'Hardware category',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIndex, setHighlightIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const options = useMemo(() => collectCategoryOptions(existingItems), [existingItems]);
  const displayValue = open ? query : getCategoryLabel(value);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q)
    );
  }, [options, query]);

  const trimmedQuery = query.trim();
  const hasExactMatch = useMemo(() => {
    if (!trimmedQuery) return true;
    const q = trimmedQuery.toLowerCase();
    return options.some(
      (opt) => opt.value.toLowerCase() === q || opt.label.toLowerCase() === q
    );
  }, [options, trimmedQuery]);

  const showCustomOption = Boolean(trimmedQuery && !hasExactMatch);
  const totalSelectable = filtered.length + (showCustomOption ? 1 : 0);

  useEffect(() => {
    setHighlightIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  const commitValue = (next: string) => {
    const cleaned = next.trim().slice(0, 48);
    if (cleaned) {
      onChange(cleaned);
    }
    setOpen(false);
    setQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setOpen(true);
      return;
    }
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      setQuery('');
      inputRef.current?.blur();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (totalSelectable > 0) {
        setHighlightIndex((i) => (i + 1) % totalSelectable);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (totalSelectable > 0) {
        setHighlightIndex((i) => (i - 1 + totalSelectable) % totalSelectable);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightIndex < filtered.length && filtered[highlightIndex]) {
        commitValue(filtered[highlightIndex].value);
      } else if (showCustomOption) {
        commitValue(trimmedQuery);
      } else if (trimmedQuery) {
        commitValue(trimmedQuery);
      }
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          aria-autocomplete="list"
          value={displayValue}
          placeholder={placeholder}
          onFocus={() => {
            setOpen(true);
            setQuery('');
          }}
          onChange={(e) => {
            setOpen(true);
            setQuery(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          className={`w-full ${
            compact ? 'min-h-[42px]' : 'min-h-[44px]'
          } pl-3 pr-9 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600`}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="Toggle categories"
          onClick={() => {
            if (open) {
              setOpen(false);
              setQuery('');
            } else {
              setOpen(true);
              setQuery('');
              inputRef.current?.focus();
            }
          }}
          className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
        >
          <ChevronDown
            className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {open && (
        <div
          role="listbox"
          className="absolute z-40 mt-1.5 w-full max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl py-1"
        >
          {filtered.map((opt, idx) => {
            const isSelected = value.toLowerCase() === opt.value.toLowerCase();
            const isHighlighted = idx === highlightIndex;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setHighlightIndex(idx)}
                onClick={() => commitValue(opt.value)}
                className={`w-full px-3 py-2 text-left text-sm flex items-center justify-between gap-2 transition-colors ${
                  isHighlighted
                    ? 'bg-blue-50 text-blue-900'
                    : 'text-slate-800 hover:bg-slate-50'
                }`}
              >
                <span className="truncate">
                  {opt.label}
                  {opt.isCustom && (
                    <span className="ml-1.5 text-[11px] text-slate-400">custom</span>
                  )}
                </span>
                {isSelected && <Check className="w-4 h-4 text-blue-600 shrink-0" />}
              </button>
            );
          })}

          {showCustomOption && (
            <button
              type="button"
              role="option"
              aria-selected={false}
              onMouseEnter={() => setHighlightIndex(filtered.length)}
              onClick={() => commitValue(trimmedQuery)}
              className={`w-full px-3 py-2 text-left text-sm flex items-center gap-2 border-t border-slate-100 transition-colors ${
                highlightIndex === filtered.length
                  ? 'bg-blue-50 text-blue-800'
                  : 'text-blue-700 hover:bg-blue-50/70'
              }`}
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span className="truncate">
                Use &quot;<span className="font-semibold">{trimmedQuery}</span>&quot;
              </span>
            </button>
          )}

          {filtered.length === 0 && !showCustomOption && (
            <div className="px-3 py-2.5 text-xs text-slate-500">No matches</div>
          )}
        </div>
      )}
    </div>
  );
};
