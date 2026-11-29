import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, MapPin, Search, X } from 'lucide-react';
import { Client } from '../types';

export interface ClientLookupInputProps {
  clients: Client[];
  value: string;
  onChange: (clientId: string) => void;
  language: 'en' | 'ar';
  variant?: 'light' | 'dark';
  placeholder?: string;
  required?: boolean;
  emptyValue?: string;
  emptyOptionLabel?: string;
  inputClassName?: string;
}

const MAX_VISIBLE_RESULTS = 60;

const ClientLookupInput: React.FC<ClientLookupInputProps> = ({
  clients,
  value,
  onChange,
  language,
  variant = 'light',
  placeholder,
  required = false,
  emptyValue = '',
  emptyOptionLabel,
  inputClassName,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightIndex, setHighlightIndex] = useState(0);

  const selectedClient = useMemo(() => {
    if (!value || value === emptyValue) return undefined;
    return clients.find((c) => c.id === value);
  }, [clients, value, emptyValue]);

  const formatClientLabel = (c: Client) => {
    const branchPart = c.branchName ? ` (${c.branchName})` : '';
    const idPart = c.id ? ` - ${c.id}` : '';
    return `${c.name}${branchPart}${idPart}`;
  };

  // Rank & filter clients by multi-token search across name, Arabic name, branch, franchise, ID, code, location, phone
  const filteredClients = useMemo(() => {
    const raw = searchQuery.trim().toLowerCase();
    if (!raw) {
      return clients;
    }

    const tokens = raw.split(/\s+/).filter(Boolean);

    const scored: { client: Client; score: number }[] = [];

    for (const c of clients) {
      const idLower = (c.id || '').toLowerCase();
      const codeLower = (c.clientUniqueCode || '').toLowerCase();
      const nameLower = (c.name || '').toLowerCase();
      const nameArLower = (c.nameAr || '').toLowerCase();
      const branchLower = (c.branchName || '').toLowerCase();
      const franchiseLower = (c.franchiseName || '').toLowerCase();
      const locationLower = (c.location || '').toLowerCase();
      const phoneLower = (c.phone || '').toLowerCase();

      const combined = `${nameLower} ${nameArLower} ${branchLower} ${franchiseLower} ${idLower} ${codeLower} ${locationLower} ${phoneLower}`;

      const matchesAll = tokens.every((tok) => combined.includes(tok));
      if (!matchesAll) continue;

      let score = 0;
      if (idLower === raw || codeLower === raw) score += 100;
      else if (idLower.startsWith(raw) || codeLower.startsWith(raw)) score += 60;

      if (nameLower.startsWith(raw) || nameArLower.startsWith(raw)) score += 50;
      else if (nameLower.includes(raw) || nameArLower.includes(raw)) score += 30;

      if (branchLower.startsWith(raw)) score += 25;
      else if (branchLower.includes(raw)) score += 15;

      if ((c.status || '').toLowerCase() === 'active') score += 5;

      scored.push({ client: c, score });
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return (a.client.name || '').localeCompare(b.client.name || '');
    });

    return scored.map((item) => item.client);
  }, [clients, searchQuery]);

  const visibleClients = useMemo(
    () => filteredClients.slice(0, MAX_VISIBLE_RESULTS),
    [filteredClients]
  );

  // If emptyOptionLabel is provided (e.g., "All Clients"), index 0 represents emptyValue
  const hasEmptyOption = Boolean(emptyOptionLabel);
  const totalSelectableCount = visibleClients.length + (hasEmptyOption ? 1 : 0);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setSearchQuery('');
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  // Clamp highlight index whenever results change
  useEffect(() => {
    if (totalSelectableCount === 0) {
      setHighlightIndex(-1);
    } else {
      setHighlightIndex(0);
    }
  }, [searchQuery, totalSelectableCount, isOpen]);

  // Keep highlighted option visible when navigating via keyboard
  useEffect(() => {
    if (!isOpen || highlightIndex < 0 || !listRef.current) return;
    const itemEl = listRef.current.querySelector(`[data-lookup-idx="${highlightIndex}"]`) as HTMLElement | null;
    if (itemEl) {
      itemEl.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightIndex, isOpen]);

  const handleSelectClient = (clientId: string) => {
    onChange(clientId);
    setSearchQuery('');
    setIsOpen(false);
    inputRef.current?.blur();
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange(emptyValue);
    setSearchQuery('');
    setIsOpen(true);
    setTimeout(() => {
      inputRef.current?.focus();
    }, 0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setIsOpen(true);
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      setSearchQuery('');
      return;
    }

    if (!isOpen) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (totalSelectableCount > 0) {
        setHighlightIndex((prev) => (prev + 1) % totalSelectableCount);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (totalSelectableCount > 0) {
        setHighlightIndex((prev) => (prev <= 0 ? totalSelectableCount - 1 : prev - 1));
      }
    } else if (e.key === 'Enter') {
      if (highlightIndex >= 0 && highlightIndex < totalSelectableCount) {
        e.preventDefault();
        if (hasEmptyOption && highlightIndex === 0) {
          handleSelectClient(emptyValue);
        } else {
          const clientIdx = hasEmptyOption ? highlightIndex - 1 : highlightIndex;
          const target = visibleClients[clientIdx];
          if (target?.id) {
            handleSelectClient(target.id);
          }
        }
      }
    }
  };

  const isDark = variant === 'dark';

  const displayedInputValue = isOpen
    ? searchQuery
    : selectedClient
    ? formatClientLabel(selectedClient)
    : emptyOptionLabel && value === emptyValue
    ? emptyOptionLabel
    : '';

  const defaultPlaceholder = selectedClient && isOpen
    ? formatClientLabel(selectedClient)
    : placeholder ||
      (language === 'ar'
        ? 'ابحث باسم العميل، الفرع، المعرف، أو الهاتف...'
        : 'Search client name, branch, ID, phone...');

  const baseInputClasses = isDark
    ? 'w-full pl-9 pr-14 py-2 bg-slate-900 border border-indigo-700/80 rounded-xl text-xs font-bold text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500'
    : 'w-full pl-9 pr-14 py-2 bg-white border border-indigo-200 rounded-xl text-xs font-bold text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500';

  const showClearButton = Boolean(searchQuery || (selectedClient && value !== emptyValue));

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search
          className={`w-3.5 h-3.5 absolute left-3 pointer-events-none ${
            isDark ? 'text-indigo-400' : 'text-indigo-500'
          }`}
        />

        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          required={required && !selectedClient}
          value={displayedInputValue}
          placeholder={defaultPlaceholder}
          onFocus={() => {
            setIsOpen(true);
            setSearchQuery('');
          }}
          onClick={() => {
            if (!isOpen) {
              setIsOpen(true);
              setSearchQuery('');
            }
          }}
          onChange={(e) => {
            if (!isOpen) setIsOpen(true);
            setSearchQuery(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          className={inputClassName || baseInputClasses}
        />

        <div className="absolute right-2 flex items-center gap-0.5">
          {showClearButton && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleClear}
              title={language === 'ar' ? 'مسح الاختيار' : 'Clear selection'}
              className={`p-1 rounded-lg transition cursor-pointer ${
                isDark
                  ? 'text-slate-400 hover:text-white hover:bg-slate-800'
                  : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
              }`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (isOpen) {
                setIsOpen(false);
                setSearchQuery('');
              } else {
                setIsOpen(true);
                setSearchQuery('');
                inputRef.current?.focus();
              }
            }}
            className={`p-1 rounded-lg transition cursor-pointer ${
              isDark
                ? 'text-slate-400 hover:text-white'
                : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {isOpen && (
        <div
          ref={listRef}
          role="listbox"
          className={`absolute left-0 right-0 mt-1.5 z-[70] rounded-xl border shadow-2xl max-h-64 overflow-y-auto ${
            isDark
              ? 'bg-slate-900 border-indigo-600/70 text-white'
              : 'bg-white border-indigo-200 text-slate-800'
          }`}
        >
          {/* Result count header */}
          <div
            className={`sticky top-0 z-10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider border-b flex items-center justify-between ${
              isDark
                ? 'bg-slate-950/95 border-slate-800 text-indigo-300'
                : 'bg-indigo-50/95 border-indigo-100 text-indigo-700'
            }`}
          >
            <span>
              {searchQuery.trim()
                ? language === 'ar'
                  ? `النتائج: ${filteredClients.length}`
                  : `${filteredClients.length} matching ${filteredClients.length === 1 ? 'client' : 'clients'}`
                : language === 'ar'
                ? `جميع العملاء (${clients.length})`
                : `All Clients (${clients.length})`}
            </span>
            {selectedClient && (
              <span className={`truncate max-w-[55%] text-[9px] font-mono ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>
                {language === 'ar' ? `المحدد: ${selectedClient.name}` : `Selected: ${selectedClient.name}`}
              </span>
            )}
          </div>

          {hasEmptyOption && (
            <button
              type="button"
              data-lookup-idx={0}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleSelectClient(emptyValue)}
              onMouseEnter={() => setHighlightIndex(0)}
              className={`w-full text-left px-3 py-2 text-xs font-bold border-b flex items-center justify-between transition cursor-pointer ${
                isDark
                  ? `border-slate-800 ${highlightIndex === 0 ? 'bg-indigo-700/60 text-white' : 'text-slate-200 hover:bg-slate-800'}`
                  : `border-slate-100 ${highlightIndex === 0 ? 'bg-indigo-50 text-indigo-900' : 'text-slate-700 hover:bg-slate-50'}`
              }`}
            >
              <span>{emptyOptionLabel}</span>
              {value === emptyValue && <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
            </button>
          )}

          {visibleClients.length === 0 ? (
            <div className={`px-3 py-5 text-center text-xs font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              {language === 'ar' ? 'لا يوجد عملاء مطابقون للبحث.' : 'No matching clients found.'}
            </div>
          ) : (
            visibleClients.map((c, idx) => {
              const lookupIdx = hasEmptyOption ? idx + 1 : idx;
              const isHighlighted = highlightIndex === lookupIdx;
              const isSelected = c.id === value;

              return (
                <button
                  key={c.id || `${c.name}-${idx}`}
                  type="button"
                  data-lookup-idx={lookupIdx}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHighlightIndex(lookupIdx)}
                  onClick={() => {
                    if (c.id) handleSelectClient(c.id);
                  }}
                  className={`w-full text-left px-3 py-2 border-b last:border-b-0 flex items-start justify-between gap-2 transition cursor-pointer ${
                    isDark
                      ? `border-slate-800/80 ${
                          isHighlighted
                            ? 'bg-indigo-600/40'
                            : isSelected
                            ? 'bg-emerald-950/50'
                            : 'hover:bg-slate-800/80'
                        }`
                      : `border-slate-100 ${
                          isHighlighted
                            ? 'bg-indigo-50'
                            : isSelected
                            ? 'bg-emerald-50/70'
                            : 'hover:bg-slate-50'
                        }`
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={`text-xs font-extrabold truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>
                        {c.name}
                      </span>
                      {c.nameAr && (
                        <span className={`text-[11px] font-bold truncate ${isDark ? 'text-indigo-200' : 'text-indigo-700'}`}>
                          {c.nameAr}
                        </span>
                      )}
                      {c.branchName && (
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                            isDark ? 'bg-indigo-500/25 text-indigo-200' : 'bg-indigo-100 text-indigo-800'
                          }`}
                        >
                          {c.branchName}
                        </span>
                      )}
                    </div>

                    <div
                      className={`flex items-center gap-2 flex-wrap mt-0.5 text-[10px] font-medium ${
                        isDark ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    >
                      <span className="font-mono font-bold">
                        {c.id}
                        {c.clientUniqueCode ? ` (#${c.clientUniqueCode})` : ''}
                      </span>
                      {c.location && (
                        <span className="flex items-center gap-0.5 truncate max-w-[180px]">
                          <MapPin className="w-2.5 h-2.5 shrink-0" />
                          <span className="truncate">{c.location}</span>
                        </span>
                      )}
                      {c.serviceType && (
                        <span
                          className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase ${
                            isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {c.serviceType}
                        </span>
                      )}
                    </div>
                  </div>

                  {isSelected && <Check className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />}
                </button>
              );
            })
          )}

          {filteredClients.length > MAX_VISIBLE_RESULTS && (
            <div
              className={`px-3 py-1.5 text-[10px] text-center font-semibold border-t ${
                isDark
                  ? 'bg-slate-950 border-slate-800 text-slate-400'
                  : 'bg-slate-50 border-slate-100 text-slate-500'
              }`}
            >
              {language === 'ar'
                ? `عرض أول ${MAX_VISIBLE_RESULTS} من ${filteredClients.length} عميل — اكتب المزيد لتضييق البحث`
                : `Showing first ${MAX_VISIBLE_RESULTS} of ${filteredClients.length} clients — type to narrow down`}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ClientLookupInput;
