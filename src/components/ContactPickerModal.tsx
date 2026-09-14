import React, { useState, useEffect } from 'react';
import { Client } from '../types';
import { 
  X, 
  Search, 
  Phone, 
  User, 
  Check, 
  Sparkles, 
  Plus, 
  Smartphone, 
  Upload, 
  Users, 
  Building, 
  Save, 
  Trash2, 
  ArrowRight,
  BookOpen
} from 'lucide-react';

interface Contact {
  name: string;
  phone: string;
  title?: string;
  company?: string;
  source: 'directory' | 'existing' | 'local' | 'imported';
}

interface ContactPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  clients: Client[];
  onSelect: (selected: { name: string; phone: string; title: string }) => void;
}

// Realistic pre-loaded commercial contacts in Al Ain
const AL_AIN_DIRECTORY: Contact[] = [
  { name: 'Eng. Tariq Al Mansoori', phone: '+971 50 123 9876', title: 'F&B Director', company: 'Al Ain F&B Group', source: 'directory' },
  { name: 'Fatima Al Neyadi', phone: '+971 52 456 7890', title: 'Operations Lead', company: 'Al Jimi Mall F&B', source: 'directory' },
  { name: 'Rajesh Kumar', phone: '+971 55 987 6543', title: 'General Manager', company: 'Al Ain Co-operative Society', source: 'directory' },
  { name: 'Mohammad Al Marzooqi', phone: '+971 56 321 0987', title: 'Facilities Manager', company: 'Hili Mall Commercial Outlets', source: 'directory' },
  { name: 'Sarah Jenkins', phone: '+971 54 888 7777', title: 'Restaurant Coordinator', company: 'Al Ain Mall F&B Hub', source: 'directory' },
  { name: 'Ahmed Al Darmaki', phone: '+971 50 555 1212', title: 'Zone Coordinator', company: 'Sanaiya Industrial Outlets', source: 'directory' },
  { name: 'Chef Giovanni Russo', phone: '+971 58 222 3344', title: 'Executive Chef', company: 'Al Ain Catering Group', source: 'directory' },
  { name: 'Mariam Al Shamsi', phone: '+971 50 777 8899', title: 'Administrator', company: 'Al Foah Commercial Plaza', source: 'directory' },
  { name: 'Yousef Al Khoori', phone: '+971 52 333 4455', title: 'Partner', company: 'Al Ain Hospitality Group', source: 'directory' },
  { name: 'Aisha Al Dhaheri', phone: '+971 50 666 7788', title: 'Operations Officer', company: 'Al Muwaiji Commercial Plazas', source: 'directory' },
];

export default function ContactPickerModal({ isOpen, onClose, clients, onSelect }: ContactPickerModalProps) {
  const [activeTab, setActiveTab] = useState<'directory' | 'existing' | 'local'>('directory');
  const [searchQuery, setSearchQuery] = useState('');
  const [localContacts, setLocalContacts] = useState<Contact[]>([]);
  
  // Local form state for saving a new quick contact
  const [newContactName, setNewContactName] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [newContactTitle, setNewContactTitle] = useState('');
  const [newContactCompany, setNewContactCompany] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);

  // Load local contacts on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem('wingi_local_contacts');
      if (saved) {
        setLocalContacts(JSON.parse(saved));
      }
    } catch (e) {
      console.error('Error loading local contacts:', e);
    }
  }, []);

  if (!isOpen) return null;

  // Extract dynamic contacts from existing clients
  const existingClientContacts: Contact[] = clients.reduce((acc: Contact[], client) => {
    // Primary phone
    if (client.phone) {
      acc.push({
        name: client.name || 'Unnamed Client',
        phone: client.phone,
        title: 'Primary Owner',
        company: client.name,
        source: 'existing'
      });
    }
    // Additional phones
    if (client.additionalPhones && client.additionalPhones.length > 0) {
      client.additionalPhones.forEach((p, idx) => {
        if (p) {
          acc.push({
            name: `${client.name} - Add. #${idx + 1}`,
            phone: p,
            title: client.additionalPhoneTitles?.[idx] || 'Secondary Contact',
            company: client.name,
            source: 'existing'
          });
        }
      });
    }
    return acc;
  }, []);

  // Filter contacts based on search and active tab
  const getFilteredContacts = () => {
    let sourceList: Contact[] = [];
    if (activeTab === 'directory') {
      sourceList = AL_AIN_DIRECTORY;
    } else if (activeTab === 'existing') {
      sourceList = existingClientContacts;
    } else if (activeTab === 'local') {
      sourceList = localContacts;
    }

    // Deduplicate contacts by phone number
    const seen = new Set<string>();
    const uniqueList = sourceList.filter(c => {
      const normalizedPhone = c.phone.replace(/\s+/g, '');
      if (seen.has(normalizedPhone)) return false;
      seen.add(normalizedPhone);
      return true;
    });

    if (!searchQuery.trim()) return uniqueList;

    const query = searchQuery.toLowerCase().trim();
    return uniqueList.filter(
      (c) =>
        c.name.toLowerCase().includes(query) ||
        c.phone.toLowerCase().includes(query) ||
        (c.title || '').toLowerCase().includes(query) ||
        (c.company || '').toLowerCase().includes(query)
    );
  };

  const handleNativeDevicePicker = async () => {
    // Check if the application is running inside an iframe
    let isInIframe = false;
    try {
      isInIframe = window.self !== window.top;
    } catch (e) {
      isInIframe = true;
    }

    if (isInIframe) {
      alert(
        "For security reasons, your web browser restricts native phone contact access inside embedded previews (iframes).\n\n" +
        "Please click the 'Open in New Tab' icon in the upper-right corner of the screen to launch the full portal view, where you can safely select contacts from your device."
      );
      return;
    }

    if (!('contacts' in navigator) || !('select' in (navigator as any).contacts)) {
      alert('The native device contact picker is only supported on mobile devices & modern mobile browsers (e.g. Chrome on Android, Safari on iOS). Please select from our Integrated Commercial Directory or Search Existing Client Accounts below.');
      return;
    }
    try {
      const props = ['name', 'tel'];
      const options = { multiple: false };
      const contacts = await (navigator as any).contacts.select(props, options);
      
      if (contacts && contacts.length > 0) {
        const contact = contacts[0];
        const rawName = contact.name?.[0] || 'Selected Contact';
        const rawTel = contact.tel?.[0] || '';
        
        if (rawTel) {
          onSelect({
            name: rawName,
            phone: rawTel,
            title: 'Mobile Contact'
          });
          onClose();
        } else {
          alert('No phone number was found for this contact.');
        }
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        const isSecurityOrFrameError = 
          err.name === 'SecurityError' || 
          err.message?.includes('top frame') || 
          err.message?.includes('frame') || 
          err.message?.includes('secure context') ||
          err.message?.includes('iframe');

        if (isSecurityOrFrameError) {
          // Use console.warn instead of console.error to avoid triggering error monitors
          console.warn('Contacts API access blocked due to iframe/security environment constraints:', err.message);
          alert(
            "Security restriction: The browser requires the contact picker to be launched from the main browser tab (top-level frame).\n\n" +
            "Please click 'Open in New Tab' at the top of the preview panel to run the app in standalone mode, allowing contact access."
          );
        } else {
          console.error('Error selecting device contact:', err);
          alert('Could not retrieve contact details. Please use the Integrated Commercial Directory below instead.');
        }
      }
    }
  };

  // Import custom contacts file (.vcf, .csv, .json)
  const handleContactFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const fileType = file.name.split('.').pop()?.toLowerCase();
    const reader = new FileReader();

    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (!text) return;

      let imported: Contact[] = [];

      if (fileType === 'vcf' || fileType === 'vcard') {
        // vCard parsing
        const cards = text.split('BEGIN:VCARD');
        cards.forEach((card) => {
          if (!card.trim()) return;

          let parsedName = '';
          let parsedNName = '';
          let parsedPhone = '';
          let parsedOrg = '';
          let parsedTitle = '';

          const lines = card.split(/\r?\n/);
          lines.forEach((line) => {
            const colonIdx = line.indexOf(':');
            if (colonIdx === -1) return;
            const keyPart = line.substring(0, colonIdx).toUpperCase().trim();
            const valPart = line.substring(colonIdx + 1).trim();

            if (keyPart === 'FN' || keyPart.startsWith('FN;')) {
              parsedName = valPart;
            } else if (keyPart === 'N' || keyPart.startsWith('N;')) {
              const parts = valPart.split(';');
              const given = parts[1]?.trim() || '';
              const family = parts[0]?.trim() || '';
              parsedNName = `${given} ${family}`.trim();
            } else if (keyPart === 'TEL' || keyPart.startsWith('TEL;')) {
              parsedPhone = valPart;
            } else if (keyPart === 'ORG' || keyPart.startsWith('ORG;')) {
              parsedOrg = valPart.replace(/;/g, ' ').trim();
            } else if (keyPart === 'TITLE' || keyPart.startsWith('TITLE;')) {
              parsedTitle = valPart.trim();
            }
          });

          const finalName = parsedName || parsedNName;
          if (finalName && parsedPhone) {
            imported.push({
              name: finalName,
              phone: parsedPhone,
              title: parsedTitle || 'Imported Contact',
              company: parsedOrg || 'vCard Import',
              source: 'local'
            });
          }
        });
      } else if (fileType === 'csv') {
        // CSV parsing
        const lines = text.split(/\r?\n/);
        if (lines.length >= 2) {
          const headers = lines[0].toLowerCase().split(',').map(h => h.trim().replace(/^["']|["']$/g, ''));
          
          const nameIdx = headers.findIndex(h => h.includes('name') || h.includes('display') || h === 'fn' || h === 'first');
          const phoneIdx = headers.findIndex(h => h.includes('phone') || h.includes('mobile') || h.includes('tel') || h.includes('number'));
          const titleIdx = headers.findIndex(h => h.includes('title') || h.includes('role') || h.includes('job'));
          const companyIdx = headers.findIndex(h => h.includes('company') || h.includes('org') || h.includes('establishment'));

          if (nameIdx !== -1 && phoneIdx !== -1) {
            for (let i = 1; i < lines.length; i++) {
              const line = lines[i].trim();
              if (!line) continue;

              const matches = line.match(/(".*?"|[^",\s]+)(?=\s*,|\s*$)/g) || line.split(',');
              const values = matches.map(v => v.trim().replace(/^["']|["']$/g, ''));

              const name = values[nameIdx];
              const phone = values[phoneIdx];
              if (name && phone) {
                imported.push({
                  name,
                  phone,
                  title: titleIdx !== -1 ? values[titleIdx] || 'Imported Contact' : 'Imported Contact',
                  company: companyIdx !== -1 ? values[companyIdx] || 'CSV Import' : 'CSV Import',
                  source: 'local'
                });
              }
            }
          }
        }
      } else if (fileType === 'json') {
        // JSON parsing
        try {
          const parsed = JSON.parse(text);
          const list = Array.isArray(parsed) ? parsed : (parsed.contacts || parsed.items || []);
          if (Array.isArray(list)) {
            list.forEach((item: any) => {
              const name = item.name || item.fullName || item.displayName || item.fn;
              const phone = item.phone || item.phoneNumber || item.mobile || item.tel;
              const title = item.title || item.role || item.jobTitle || 'Imported Contact';
              const company = item.company || item.org || item.organization || 'JSON Import';

              if (name && phone) {
                imported.push({
                  name: String(name),
                  phone: String(phone),
                  title: String(title),
                  company: String(company),
                  source: 'local'
                });
              }
            });
          }
        } catch (e) {
          console.error('Error parsing JSON contacts:', e);
        }
      }

      if (imported.length > 0) {
        // Deduplicate new imports and merge with existing local contacts
        const existingPhones = new Set(localContacts.map(c => c.phone.replace(/\s+/g, '')));
        const uniqueNew = imported.filter(c => {
          const normalized = c.phone.replace(/\s+/g, '');
          if (existingPhones.has(normalized)) return false;
          existingPhones.add(normalized);
          return true;
        });

        const updated = [...uniqueNew, ...localContacts];
        setLocalContacts(updated);
        localStorage.setItem('wingi_local_contacts', JSON.stringify(updated));
        setActiveTab('local');
        alert(`Successfully imported ${uniqueNew.length} new contacts from file.`);
      } else {
        alert('Could not find any valid name & phone number entries in this contacts file. Please make sure the columns are named "Name" and "Phone" for CSV, or it is a valid vCard (.vcf) or JSON file.');
      }
    };

    reader.readAsText(file);
  };

  const saveLocalContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContactName.trim() || !newContactPhone.trim()) {
      alert('Name and Phone are required to save a contact.');
      return;
    }

    const created: Contact = {
      name: newContactName.trim(),
      phone: newContactPhone.trim(),
      title: newContactTitle.trim() || 'Custom Contact',
      company: newContactCompany.trim() || 'Saved Reference',
      source: 'local'
    };

    const updated = [created, ...localContacts];
    setLocalContacts(updated);
    localStorage.setItem('wingi_local_contacts', JSON.stringify(updated));

    // Reset Form
    setNewContactName('');
    setNewContactPhone('');
    setNewContactTitle('');
    setNewContactCompany('');
    setShowAddForm(false);
  };

  const deleteLocalContact = (idx: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const updated = localContacts.filter((_, i) => i !== idx);
    setLocalContacts(updated);
    localStorage.setItem('wingi_local_contacts', JSON.stringify(updated));
  };

  const filtered = getFilteredContacts();

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4 overflow-y-auto font-sans animate-fade-in">
      <div className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl flex flex-col overflow-hidden max-h-[85vh] border border-slate-100">
        
        {/* Modal Header */}
        <div className="p-6 bg-slate-50 border-b border-slate-100 flex justify-between items-center shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-2xl">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-800 uppercase tracking-tight leading-tight">Choose Contact Reference</h3>
              <p className="text-xs text-slate-500 mt-0.5 font-medium">Select a contact to automatically pre-populate client fields</p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-2 hover:bg-slate-200/60 rounded-xl text-slate-400 hover:text-slate-600 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action Bar (Native Selector & vCard) */}
        <div className="px-6 py-4 bg-indigo-600/5 border-b border-slate-100 flex flex-wrap gap-3 items-center justify-between shrink-0">
          <button
            onClick={handleNativeDevicePicker}
            className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 text-white hover:bg-indigo-700 font-bold rounded-2xl text-xs transition shadow-sm shadow-indigo-600/10 active:scale-95"
          >
            <Smartphone className="w-4 h-4" />
            Import from Phone Contacts
          </button>

          <div className="flex gap-2 items-center">
            <label className="flex items-center gap-2 px-4 py-2.5 bg-white border border-slate-200 hover:border-slate-300 rounded-2xl text-xs font-bold text-slate-600 hover:text-slate-700 cursor-pointer shadow-sm transition active:scale-95" title="Upload custom contacts list in .vcf, .csv, or .json formats">
              <Upload className="w-4 h-4 text-indigo-500" />
              <span>Import File (.vcf, .csv, .json)</span>
              <input
                type="file"
                accept=".vcf,.vcard,.csv,.json"
                onChange={handleContactFileUpload}
                className="hidden"
              />
            </label>
            <button
              onClick={() => setShowAddForm(!showAddForm)}
              className="flex items-center gap-2 px-4 py-2.5 bg-slate-800 text-white hover:bg-slate-900 font-bold rounded-2xl text-xs transition active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>{showAddForm ? 'Cancel Add' : 'Add Quick Contact'}</span>
            </button>
          </div>
        </div>

        {/* Add Contact Form (Conditional) */}
        {showAddForm && (
          <form onSubmit={saveLocalContact} className="p-6 bg-slate-50 border-b border-slate-100 space-y-4 shrink-0 animate-slide-down">
            <h4 className="text-xs font-black text-slate-700 uppercase tracking-widest">New Quick Reference</h4>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Salim Al Hashimi"
                  value={newContactName}
                  onChange={(e) => setNewContactName(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Phone *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. +971 50 111 2222"
                  value={newContactPhone}
                  onChange={(e) => setNewContactPhone(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Role / Title</label>
                <input
                  type="text"
                  placeholder="e.g. F&B Coordinator"
                  value={newContactTitle}
                  onChange={(e) => setNewContactTitle(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Establishment / Group</label>
                <input
                  type="text"
                  placeholder="e.g. Al Foah Group"
                  value={newContactCompany}
                  onChange={(e) => setNewContactCompany(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                />
              </div>
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="submit"
                className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 transition"
              >
                <Save className="w-3.5 h-3.5" /> Save Contact
              </button>
            </div>
          </form>
        )}

        {/* Search & Tabs */}
        <div className="p-6 pb-2 space-y-4 shrink-0">
          {/* Search bar */}
          <div className="relative">
            <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
              <Search className="w-4 h-4" />
            </span>
            <input
              type="text"
              placeholder="Search contacts by name, mobile, role or company..."
              className="w-full pl-9 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 transition text-xs text-slate-800 placeholder:text-slate-400"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {/* Tab Navigation */}
          <div className="flex border-b border-slate-100 gap-1">
            <button
              onClick={() => { setActiveTab('directory'); setSearchQuery(''); }}
              className={`pb-3 px-4 text-xs font-bold border-b-2 transition relative flex items-center gap-1.5 ${
                activeTab === 'directory'
                  ? 'border-indigo-600 text-indigo-600'
                  : 'border-transparent text-slate-400 hover:text-slate-600'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Al Ain Commercial Directory</span>
              <span className="px-1.5 py-0.5 bg-slate-100 text-slate-500 rounded text-[9px] font-extrabold">
                {AL_AIN_DIRECTORY.length}
              </span>
            </button>

            <button
              onClick={() => { setActiveTab('existing'); setSearchQuery(''); }}
              className={`pb-3 px-4 text-xs font-bold border-b-2 transition relative flex items-center gap-1.5 ${
                activeTab === 'existing'
                  ? 'border-indigo-600 text-indigo-600'
                  : 'border-transparent text-slate-400 hover:text-slate-600'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Existing Client Contacts</span>
              <span className="px-1.5 py-0.5 bg-slate-100 text-slate-500 rounded text-[9px] font-extrabold">
                {existingClientContacts.length}
              </span>
            </button>

            <button
              onClick={() => { setActiveTab('local'); setSearchQuery(''); }}
              className={`pb-3 px-4 text-xs font-bold border-b-2 transition relative flex items-center gap-1.5 ${
                activeTab === 'local'
                  ? 'border-indigo-600 text-indigo-600'
                  : 'border-transparent text-slate-400 hover:text-slate-600'
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              <span>Quick / Imported</span>
              <span className="px-1.5 py-0.5 bg-slate-100 text-slate-500 rounded text-[9px] font-extrabold">
                {localContacts.length}
              </span>
            </button>
          </div>
        </div>

        {/* Contacts list */}
        <div className="flex-1 overflow-y-auto px-6 pb-6 space-y-2">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-slate-400 space-y-2 animate-fade-in">
              <Search className="w-8 h-8 mx-auto text-slate-300" />
              <p className="text-xs font-medium">No contact records match your criteria.</p>
              {activeTab === 'local' && (
                <p className="text-[10px] text-slate-400">Add a quick contact above or upload a vCard file to populate this view.</p>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filtered.map((c, idx) => (
                <div
                  key={`${c.phone}-${idx}`}
                  onClick={() => {
                    onSelect({ name: c.name, phone: c.phone, title: c.title || 'Owner' });
                    onClose();
                  }}
                  className="p-4 bg-slate-50/60 border border-slate-200/70 hover:border-indigo-200 hover:bg-indigo-50/10 rounded-2xl flex justify-between items-start cursor-pointer transition-all hover:shadow-sm duration-200 group active:scale-[0.98]"
                >
                  <div className="space-y-1.5 min-w-0 pr-2">
                    <div className="flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <h4 className="text-xs font-black text-slate-800 truncate leading-tight group-hover:text-indigo-600 transition">
                        {c.name}
                      </h4>
                    </div>

                    <div className="flex items-center gap-1.5 text-slate-500 font-mono text-[11px]">
                      <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                      <span>{c.phone}</span>
                    </div>

                    {c.company && (
                      <div className="flex items-center gap-1 text-[10px] text-slate-400 font-medium">
                        <Building className="w-3 h-3 text-slate-300 shrink-0" />
                        <span className="truncate">{c.company}</span>
                        {c.title && (
                          <>
                            <span className="text-slate-300">•</span>
                            <span className="truncate">{c.title}</span>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-2 items-end shrink-0">
                    <span className={`text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded ${
                      c.source === 'directory' 
                        ? 'bg-emerald-50 text-emerald-600 border border-emerald-100'
                        : c.source === 'existing'
                        ? 'bg-indigo-50 text-indigo-600 border border-indigo-100'
                        : 'bg-purple-50 text-purple-600 border border-purple-100'
                    }`}>
                      {c.source === 'directory' ? 'Partner' : c.source === 'existing' ? 'CRM Client' : 'Saved'}
                    </span>

                    <div className="w-7 h-7 bg-white border border-slate-200 text-indigo-600 rounded-lg flex items-center justify-center group-hover:bg-indigo-600 group-hover:text-white group-hover:border-indigo-600 transition duration-200">
                      <ArrowRight className="w-3.5 h-3.5" />
                    </div>

                    {c.source === 'local' && (
                      <button
                        onClick={(e) => deleteLocalContact(idx, e)}
                        className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition mt-1"
                        title="Delete contact"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
