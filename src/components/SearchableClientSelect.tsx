import React, { useState, useEffect, useRef } from 'react';
import { Client } from '../types';
import { Search, ChevronDown, X } from 'lucide-react';
import { useLanguage } from '../utils/LanguageContext';

interface CustomOption {
  id: string;
  name: string;
}

interface SearchableClientSelectProps {
  id?: string;
  clients: Client[];
  value: string;
  onChange: (clientId: string) => void;
  placeholder?: string;
  customOptions?: CustomOption[]; // e.g. [{ id: '', name: 'Broadcast to All' }]
  required?: boolean;
  disabled?: boolean;
  displayPrice?: boolean; // If true, displays price per clean (for AccountingManager)
}

export default function SearchableClientSelect({
  id,
  clients,
  value,
  onChange,
  placeholder,
  customOptions = [],
  required = false,
  disabled = false,
  displayPrice = false,
}: SearchableClientSelectProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  const defaultPlaceholder = placeholder || (isAr ? 'اكتب للبحث عن عميل...' : 'Type to search client...');

  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  // Find currently selected item to display its name
  const selectedClient = clients.find(c => c.id === value);
  const selectedCustom = customOptions.find(o => o.id === value);
  
  const clientPrimaryName = selectedClient
    ? (isAr && selectedClient.nameAr ? selectedClient.nameAr : selectedClient.name)
    : '';

  const selectedClientName = selectedClient
    ? (selectedClient.isFranchise && selectedClient.franchiseName
        ? `${selectedClient.franchiseName} — ${isAr ? 'الفرع:' : 'Branch:'} ${selectedClient.branchName || (isAr ? 'الرئيسي' : 'Main')}`
        : (selectedClient.branchName ? `${clientPrimaryName} (${selectedClient.branchName})` : clientPrimaryName)) + (selectedClient.nameAr && !isAr ? ` / ${selectedClient.nameAr}` : '')
    : '';

  const displayValue = selectedClient 
    ? `${selectedClientName} (${selectedClient.id})${displayPrice ? ` - د.إ ${selectedClient.pricePerClean}/${isAr ? 'زيارة' : 'clean'}` : ''}`
    : (selectedCustom ? selectedCustom.name : '');

  // Synchronize search term when value or displayValue changes, but only if not actively typing/open
  useEffect(() => {
    if (!isOpen) {
      setSearchTerm(displayValue);
    }
  }, [value, displayValue, isOpen]);

  // Handle click outside to close dropdown
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setSearchTerm(displayValue); // Reset input to current selected value
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [displayValue]);

  // Filter clients and custom options based on typed text
  const getFilteredOptions = () => {
    // If not open or search matches selected, show all
    const normalizedSearch = searchTerm.toLowerCase().trim();
    
    // Custom options filtering
    const filteredCustom = customOptions.filter(opt => 
      opt.name.toLowerCase().includes(normalizedSearch) ||
      opt.id.toLowerCase().includes(normalizedSearch)
    );

    // Clients filtering
    const filteredClients = clients.filter(c => 
      c.name.toLowerCase().includes(normalizedSearch) ||
      (c.nameAr || '').toLowerCase().includes(normalizedSearch) ||
      (c.franchiseName || '').toLowerCase().includes(normalizedSearch) ||
      (c.id || '').toLowerCase().includes(normalizedSearch) ||
      (c.branchName || '').toLowerCase().includes(normalizedSearch) ||
      (c.location || '').toLowerCase().includes(normalizedSearch)
    );

    return {
      customs: filteredCustom,
      clients: filteredClients
    };
  };

  const { customs: filteredCustoms, clients: filteredClients } = getFilteredOptions();
  const hasOptions = filteredCustoms.length > 0 || filteredClients.length > 0;

  const handleSelect = (clientId: string) => {
    onChange(clientId);
    setIsOpen(false);
  };

  const handleClear = () => {
    onChange('');
    setSearchTerm('');
    setIsOpen(true);
  };

  return (
    <div ref={containerRef} className="relative w-full" id={id}>
      <div className="relative flex items-center">
        {/* Search Icon */}
        <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
          <Search className="w-3.5 h-3.5" />
        </span>

        {/* Text Input for filtering & selecting */}
        <input
          type="text"
          value={searchTerm}
          disabled={disabled}
          placeholder={defaultPlaceholder}
          onFocus={() => {
            setIsOpen(true);
            setSearchTerm(''); // Clear on focus to allow fresh search
          }}
          onChange={(e) => {
            setSearchTerm(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setIsOpen(false);
              setSearchTerm(displayValue);
              return;
            }
            if (e.key === 'Enter' && isOpen) {
              e.preventDefault();
              if (filteredClients.length > 0 && filteredClients[0].id) {
                handleSelect(filteredClients[0].id);
              } else if (filteredCustoms.length > 0) {
                handleSelect(filteredCustoms[0].id);
              }
            }
          }}
          className={`w-full pl-9 pr-16 py-2.5 bg-white border rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs font-semibold text-slate-800 transition placeholder:text-slate-400/80 ${
            required && !value ? 'border-amber-300' : 'border-slate-200'
          }`}
        />

        {/* Interactive Buttons Right */}
        <div className="absolute inset-y-0 right-0 flex items-center pr-2.5 gap-1">
          {value && (
            <button
              type="button"
              onClick={handleClear}
              className="p-1 hover:bg-slate-100 rounded text-slate-400 hover:text-slate-600 transition cursor-pointer"
              title="Clear selection"
            >
              <X className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            disabled={disabled}
            className="p-1 hover:bg-slate-100 rounded text-slate-400 hover:text-slate-600 transition cursor-pointer"
          >
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {/* Dropdown Menu Overlay */}
      {isOpen && !disabled && (
        <div className="absolute z-50 w-full mt-1.5 bg-white border border-slate-200/95 rounded-xl shadow-xl max-h-60 overflow-y-auto divide-y divide-slate-100 animate-fade-in">
          {/* Custom Options (e.g., "All clients", "Select...") */}
          {filteredCustoms.length > 0 && (
            <div className="py-1 bg-slate-50/50">
              {filteredCustoms.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelect(opt.id)}
                  className={`w-full text-left px-4 py-2 text-xs font-bold transition flex items-center justify-between cursor-pointer ${
                    value === opt.id
                      ? 'bg-indigo-50/75 text-indigo-700 font-extrabold'
                      : 'text-indigo-600 hover:bg-slate-100'
                  }`}
                >
                  <span>{opt.name}</span>
                  {value === opt.id && <span className="text-[10px] text-indigo-600">✓</span>}
                </button>
              ))}
            </div>
          )}

          {/* Client Options */}
          {filteredClients.length > 0 ? (
            <div className="py-1">
              {filteredClients.map((client) => {
                const isSelected = value === client.id;
                return (
                  <button
                    key={client.id}
                    type="button"
                    onClick={() => handleSelect(client.id || '')}
                    className={`w-full text-left px-4 py-2.5 text-xs transition flex flex-col gap-0.5 cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-50/80 text-indigo-900 border-l-2 border-indigo-600 font-extrabold'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex justify-between items-center w-full">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-extrabold block text-slate-800">
                          {client.isFranchise && client.franchiseName 
                            ? `${isAr ? 'الشركة الأم:' : 'Parent Company:'} ${client.franchiseName}` 
                            : (client.branchName ? `${isAr && client.nameAr ? client.nameAr : client.name} (${client.branchName})` : (isAr && client.nameAr ? client.nameAr : client.name))}
                        </span>
                        {client.nameAr && !isAr && (
                          <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/60 font-sans">
                            {client.nameAr}
                          </span>
                        )}
                        {client.name && isAr && client.nameAr && (
                          <span className="text-[10px] font-bold text-slate-500 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200 font-mono">
                            {client.name}
                          </span>
                        )}
                      </div>
                      <span className="text-[9px] font-mono bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded border border-indigo-200 ml-2 shrink-0 font-bold">
                        {client.id}
                      </span>
                    </div>
                    <div className="flex items-center justify-between w-full text-[10px] text-slate-400 font-medium">
                      <span>{client.isFranchise && client.franchiseName ? `${isAr ? 'الفرع:' : 'Branch:'} ${client.branchName || client.name}` : (client.location || 'Al Ain Commercial')}</span>
                      {displayPrice && (
                        <span className="text-emerald-600 font-bold">د.إ {client.pricePerClean}/{isAr ? 'زيارة' : 'visit'}</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            !filteredCustoms.length && (
              <div className="p-4.5 text-center text-slate-400 text-xs">
                {isAr ? 'لم يتم العثور على عملاء مطابقين' : 'No matching clients found'}
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
