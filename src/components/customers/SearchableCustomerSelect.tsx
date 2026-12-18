import React, { useState, useEffect, useRef, useCallback } from 'react';
import type { Customer } from '../../types/database.types';
import { getCustomerById, searchCustomersForSale, isCustomerActive } from '../../lib/db';
import { Search, X, Loader2, ChevronDown, User, Building2, Phone, MapPin, Check } from 'lucide-react';

interface SearchableCustomerSelectProps {
  value: string;
  onChange: (customerId: string, customer: Customer | null) => void;
  placeholder?: string;
  required?: boolean;
  includeInactive?: boolean;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
}

const PAGE_SIZE = 20;

export const SearchableCustomerSelect: React.FC<SearchableCustomerSelectProps> = ({
  value,
  onChange,
  placeholder = 'Search customer by name, SSG ID, mobile, business or address...',
  required = false,
  includeInactive = false,
  disabled = false,
  id = 'searchable-customer-select',
  ariaLabel = 'Select Customer',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [results, setResults] = useState<Customer[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const requestSeqRef = useRef(0);

  // Debounce search query (250ms)
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  // Hydrate selected customer when value changes externally
  useEffect(() => {
    let cancelled = false;
    if (!value) {
      setSelectedCustomer(null);
      return;
    }
    if (selectedCustomer?.id === value) return;

    const matchInResults = results.find((r) => r.id === value);
    if (matchInResults) {
      setSelectedCustomer(matchInResults);
      return;
    }

    getCustomerById(value)
      .then((c) => {
        if (!cancelled && c) {
          setSelectedCustomer(c);
        }
      })
      .catch(() => {
        // Non-blocking
      });

    return () => {
      cancelled = true;
    };
  }, [value, selectedCustomer?.id, results]);

  const fetchCustomers = useCallback(
    async (searchText: string, offset: number, append: boolean) => {
      const seq = ++requestSeqRef.current;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setErrorMsg('');

      try {
        const res = await searchCustomersForSale({
          query: searchText,
          includeInactive,
          limit: PAGE_SIZE,
          offset,
        });
        if (seq !== requestSeqRef.current) return;

        setResults((prev) => {
          if (!append) return res.customers;
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...res.customers.filter((c) => !seen.has(c.id))];
        });
        setTotalCount(res.totalCount);
        setHasMore(res.hasMore);
        if (!append) {
          setHighlightedIndex(res.customers.length > 0 ? 0 : -1);
        }
      } catch (err: any) {
        if (seq !== requestSeqRef.current) return;
        setErrorMsg(err?.message || 'Failed to search customers.');
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [includeInactive]
  );

  // Trigger server-side search whenever dropdown opens or debouncedQuery changes
  useEffect(() => {
    if (!isOpen) return;
    fetchCustomers(debouncedQuery, 0, false);
  }, [isOpen, debouncedQuery, fetchCustomers]);

  // Close on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Scroll highlighted option into view
  useEffect(() => {
    if (!isOpen || highlightedIndex < 0 || !listRef.current) return;
    const el = listRef.current.querySelector(`[data-option-index="${highlightedIndex}"]`);
    if (el && typeof (el as HTMLElement).scrollIntoView === 'function') {
      (el as HTMLElement).scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex, isOpen]);

  const handleSelect = (customer: Customer) => {
    if (!includeInactive && !isCustomerActive(customer)) return;
    setSelectedCustomer(customer);
    onChange(customer.id, customer);
    setIsOpen(false);
    setQuery('');
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedCustomer(null);
    setQuery('');
    onChange('', null);
    if (isOpen) {
      inputRef.current?.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setIsOpen(true);
        setTimeout(() => inputRef.current?.focus(), 0);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (results.length === 0 ? -1 : (prev + 1) % results.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        results.length === 0 ? -1 : prev <= 0 ? results.length - 1 : prev - 1
      );
    } else if (e.key === 'Home') {
      e.preventDefault();
      if (results.length > 0) setHighlightedIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      if (results.length > 0) setHighlightedIndex(results.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightedIndex >= 0 && results[highlightedIndex]) {
        handleSelect(results[highlightedIndex]);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
    }
  };

  const formatAddressSnippet = (c: Customer) => {
    return [c.street, c.area1, c.area2, c.city].filter(Boolean).join(', ');
  };

  return (
    <div ref={containerRef} className="relative w-full" onKeyDown={handleKeyDown}>
      {/* Hidden input for native HTML required validation support */}
      {required && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value}
          onChange={() => {}}
          className="sr-only"
        />
      )}

      {/* Trigger / Display Box */}
      {!isOpen ? (
        <div
          role="combobox"
          id={id}
          tabIndex={disabled ? -1 : 0}
          aria-label={ariaLabel}
          aria-expanded={false}
          aria-haspopup="listbox"
          onClick={() => {
            if (!disabled) {
              setIsOpen(true);
              setTimeout(() => inputRef.current?.focus(), 10);
            }
          }}
          className={`w-full min-h-[44px] px-3.5 py-2 bg-white dark:bg-[#1F1F1F] border ${
            disabled
              ? 'opacity-60 cursor-not-allowed border-[#E5E5E5] dark:border-[#2A2A2A]'
              : 'cursor-pointer border-[#E5E5E5] dark:border-[#2A2A2A] hover:border-[#E31B23]/60 focus:border-[#E31B23] focus:outline-none focus:ring-2 focus:ring-[#E31B23]/15'
          } rounded-xl flex items-center justify-between gap-2 transition-all`}
        >
          {selectedCustomer ? (
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-black text-[#171717] dark:text-white truncate">
                  {selectedCustomer.name}
                </span>
                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-[#F1F5F9] dark:bg-[#2A2A2A] text-[#525252] dark:text-[#D4D4D4]">
                  {selectedCustomer.customer_code}
                </span>
                {selectedCustomer.company_name && (
                  <span className="text-[10px] font-semibold text-[#737373] truncate max-w-[160px]">
                    · {selectedCustomer.company_name}
                  </span>
                )}
              </div>
              <p className="text-[10px] text-[#737373] truncate mt-0.5">
                +91 {selectedCustomer.phone}
                {formatAddressSnippet(selectedCustomer)
                  ? ` · ${formatAddressSnippet(selectedCustomer)}`
                  : ''}
              </p>
            </div>
          ) : (
            <span className="text-xs font-semibold text-[#737373] truncate flex items-center gap-2">
              <Search className="w-3.5 h-3.5 text-[#737373] shrink-0" />
              <span className="truncate">{placeholder}</span>
            </span>
          )}

          <div className="flex items-center gap-1 shrink-0">
            {selectedCustomer && !disabled && (
              <button
                type="button"
                onClick={handleClear}
                aria-label="Clear selected customer"
                title="Clear selection"
                className="p-1.5 rounded-lg text-[#737373] hover:text-[#DC2626] hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <ChevronDown className="w-4 h-4 text-[#737373]" />
          </div>
        </div>
      ) : (
        <div className="w-full min-h-[44px] px-3 py-1.5 bg-white dark:bg-[#1F1F1F] border-2 border-[#E31B23] rounded-xl flex items-center gap-2 shadow-sm">
          <Search className="w-4 h-4 text-[#E31B23] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label={ariaLabel}
            aria-expanded={true}
            aria-controls={`${id}-listbox`}
            aria-activedescendant={
              highlightedIndex >= 0 && results[highlightedIndex]
                ? `${id}-option-${results[highlightedIndex].id}`
                : undefined
            }
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={placeholder}
            className="w-full bg-transparent text-xs font-bold text-[#171717] dark:text-white placeholder-[#737373] focus:outline-none py-1"
            autoComplete="off"
          />
          {loading && <Loader2 className="w-4 h-4 animate-spin text-[#E31B23] shrink-0" />}
          {(query || selectedCustomer) && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear search and selection"
              className="p-1 rounded-lg text-[#737373] hover:text-[#DC2626] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Dropdown Popover */}
      {isOpen && (
        <div
          id={`${id}-listbox`}
          role="listbox"
          aria-label="Matching active customers"
          ref={listRef}
          className="absolute left-0 right-0 mt-1.5 z-50 bg-white dark:bg-[#1A1A1A] border border-[#E5E7EB] dark:border-[#2E2E2E] rounded-xl shadow-2xl max-h-72 overflow-y-auto divide-y divide-[#F1F5F9] dark:divide-[#262626]"
        >
          {errorMsg ? (
            <div className="p-4 text-xs text-[#DC2626] font-bold text-center">{errorMsg}</div>
          ) : loading && results.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#737373] flex items-center justify-center gap-2 font-semibold">
              <Loader2 className="w-4 h-4 animate-spin text-[#E31B23]" />
              <span>Searching active customers...</span>
            </div>
          ) : results.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#737373] font-semibold">
              No matching active customers found for &quot;{query}&quot;.
            </div>
          ) : (
            <>
              <div className="px-3 py-1.5 bg-[#FAFAFA] dark:bg-[#141414] text-[10px] font-extrabold uppercase tracking-wider text-[#737373] flex items-center justify-between sticky top-0 z-10">
                <span>
                  {totalCount} active match{totalCount === 1 ? '' : 'es'}
                </span>
                <span>Use ↑↓ & Enter</span>
              </div>

              {results.map((c, idx) => {
                const isSelected = c.id === value;
                const isHighlighted = idx === highlightedIndex;
                const address = formatAddressSnippet(c);

                return (
                  <div
                    key={c.id}
                    id={`${id}-option-${c.id}`}
                    data-option-index={idx}
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => handleSelect(c)}
                    className={`px-3.5 py-2.5 cursor-pointer transition-colors flex items-start justify-between gap-2 min-h-[44px] ${
                      isHighlighted
                        ? 'bg-[#FFF1F2] dark:bg-red-950/30'
                        : isSelected
                        ? 'bg-[#FAFAFA] dark:bg-[#222]'
                        : 'hover:bg-[#FAFAFA] dark:hover:bg-[#202020]'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {c.customer_type === 'company' ? (
                          <Building2 className="w-3.5 h-3.5 text-[#E31B23] shrink-0" />
                        ) : (
                          <User className="w-3.5 h-3.5 text-[#525252] dark:text-[#A3A3A3] shrink-0" />
                        )}
                        <span className="text-xs font-black text-[#171717] dark:text-white truncate">
                          {c.name}
                        </span>
                        <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-[#F1F5F9] dark:bg-[#2A2A2A] text-[#525252] dark:text-[#D4D4D4]">
                          {c.customer_code}
                        </span>
                        {c.company_name && (
                          <span className="text-[10px] font-bold text-[#E31B23] truncate">
                            {c.company_name}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-[#737373] font-semibold">
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-2.5 h-2.5" /> +91 {c.phone}
                          {c.alternate_phone ? ` / ${c.alternate_phone}` : ''}
                        </span>
                        {address && (
                          <span className="inline-flex items-center gap-1 truncate max-w-[260px]">
                            <MapPin className="w-2.5 h-2.5 shrink-0" /> {address}
                          </span>
                        )}
                      </div>
                    </div>

                    {isSelected && <Check className="w-4 h-4 text-[#E31B23] shrink-0 mt-0.5" />}
                  </div>
                );
              })}

              {hasMore && (
                <div className="p-2 bg-[#FAFAFA] dark:bg-[#141414]">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={(e) => {
                      e.stopPropagation();
                      fetchCustomers(debouncedQuery, results.length, true);
                    }}
                    className="w-full py-2 text-xs font-black text-[#E31B23] hover:bg-[#FFF1F2] dark:hover:bg-red-950/30 rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {loadingMore ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Loading more customers...</span>
                      </>
                    ) : (
                      <span>Load more ({totalCount - results.length} remaining)</span>
                    )}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
