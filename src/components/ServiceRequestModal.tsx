import React, { useState } from 'react';
import { db, doc, setDoc } from '../firebase';
import { Client, ServiceRequest, ServiceRequestPriority, UserProfile } from '../types';
import { X, Wrench, Calendar, Clock, MapPin, User, Phone, Send, CheckCircle2, Building2 } from 'lucide-react';
import { showAppToast } from '../utils/appToast';
import { getLocalDateStr } from '../utils/locationUtils';
import SearchableClientSelect from './SearchableClientSelect';
import SaveActionButton from './SaveActionButton';

interface ServiceRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  clients: Client[];
  currentUser: UserProfile;
  onSuccess?: () => void;
}

export default function ServiceRequestModal({
  isOpen,
  onClose,
  clients,
  currentUser,
  onSuccess
}: ServiceRequestModalProps) {
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [isCustomClient, setIsCustomClient] = useState<boolean>(false);
  const [customClientName, setCustomClientName] = useState<string>('');
  const [branchName, setBranchName] = useState<string>('');
  const [location, setLocation] = useState<string>('Al Ain, UAE');
  const [serviceType, setServiceType] = useState<string>('GTC');
  const [customServiceType, setCustomServiceType] = useState<string>('');
  const [priority, setPriority] = useState<ServiceRequestPriority>('regular');
  const [preferredDate, setPreferredDate] = useState<string>(() => getLocalDateStr());
  const [preferredTimeSlot, setPreferredTimeSlot] = useState<string>('Morning (08:00 - 12:00)');
  const [contactPerson, setContactPerson] = useState<string>(currentUser.name || '');
  const [contactPhone, setContactPhone] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleClientSelect = (clientId: string) => {
    if (clientId === '__custom__') {
      setIsCustomClient(true);
      setSelectedClientId('');
      setCustomClientName('');
      setBranchName('');
      return;
    }
    setIsCustomClient(false);
    setSelectedClientId(clientId);
    if (clientId) {
      const found = clients.find(c => c.id === clientId);
      if (found) {
        setCustomClientName(found.name);
        setLocation(found.location || 'Al Ain, UAE');
        setContactPhone(found.phone || '');
        setBranchName(found.branchName || found.franchiseName || '');
      }
    } else {
      setCustomClientName('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const matchedClient = !isCustomClient && selectedClientId ? clients.find(c => c.id === selectedClientId) : undefined;
    const finalClientName = matchedClient ? matchedClient.name : customClientName;

    if (!finalClientName.trim()) {
      showAppToast('Please enter or select a client name.', 'warning');
      return;
    }

    const finalService = serviceType === 'Other' ? customServiceType : serviceType;
    if (!finalService.trim()) {
      showAppToast('Please specify the service type.', 'warning');
      return;
    }

    try {
      setIsSubmitting(true);
      const reqId = `REQ-${Date.now().toString().slice(-6)}`;

      const newRequest: ServiceRequest = {
        id: reqId,
        clientId: matchedClient?.id || 'employee_created',
        clientName: finalClientName.trim(),
        ...(branchName.trim() ? { branchName: branchName.trim() } : {}),
        location: location.trim() || 'Al Ain, UAE',
        serviceType: finalService.trim(),
        priority,
        preferredDate,
        preferredTimeSlot,
        contactPerson: contactPerson.trim() || currentUser.name,
        ...(contactPhone.trim() ? { contactPhone: contactPhone.trim() } : {}),
        notes: notes.trim() || `Submitted by staff user: ${currentUser.name}`,
        status: 'pending',
        createdAt: new Date().toISOString(),
      };

      const reqRef = doc(db, 'service_requests', reqId);
      await setDoc(reqRef, newRequest);

      setIsSubmitting(false);
      showAppToast(`Service request ${reqId} created successfully!`, 'success');
      setSuccessMessage(`Service request ${reqId} created successfully!`);
      if (onSuccess) onSuccess();

      setTimeout(() => {
        setSuccessMessage(null);
        onClose();
      }, 1100);
    } catch (err) {
      console.error('Error submitting service request:', err);
      showAppToast('Failed to submit service request. Please check your network connection.', 'error');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-5 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-500 text-slate-950 rounded-2xl font-bold shadow-xs">
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black uppercase tracking-tight font-sans text-white">
                Submit Service Request
              </h3>
              <p className="text-xs text-slate-300 font-medium">
                Create a client service or maintenance request on behalf of a client or site.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white hover:bg-white/10 rounded-xl transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <div className="p-6 overflow-y-auto space-y-5 text-left text-slate-800 dark:text-slate-100">
          {successMessage ? (
            <div className="py-12 text-center space-y-3 animate-fade-in">
              <CheckCircle2 className="w-16 h-16 text-emerald-500 mx-auto animate-bounce" />
              <h4 className="text-lg font-black text-slate-900 dark:text-white">Request Created!</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">{successMessage}</p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              
              {/* Client Selection */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>Select Client / Contract Account</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => handleClientSelect(isCustomClient ? '' : '__custom__')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 border ${
                      isCustomClient
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {isCustomClient ? 'Search Registered Clients' : '+ Unlisted Client'}
                  </button>
                </div>

                {!isCustomClient && (
                  <SearchableClientSelect
                    clients={clients}
                    value={selectedClientId}
                    onChange={handleClientSelect}
                    placeholder="Search client by name, Arabic name, ID, or location..."
                    customOptions={[{ id: '__custom__', name: '+ New / Custom Unlisted Client' }]}
                  />
                )}
              </div>

              {(isCustomClient || !selectedClientId) && (
                <div className="space-y-1.5 animate-fade-in">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Client / Company Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Al Ain Palace Hotel / Unlisted Facility"
                    value={customClientName}
                    onChange={(e) => setCustomClientName(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              {/* Branch / Location */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Branch / Facility Name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Main Kitchen / Branch #2"
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-slate-500" />
                    <span>Location / Area</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Al Jimi, Al Ain"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Service Type & Always-Visible Dispatch Priority */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Service Requested *
                  </label>
                  <select
                    value={serviceType}
                    onChange={(e) => setServiceType(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="GTC">GTC — Grease Trap Cleaning & Pumping</option>
                    <option value="GTC & MAINTENANCE">GTC & Maintenance</option>
                    <option value="GTC & DRAINAIGE MAINTENANCE">GTC & Drainage Maintenance</option>
                    <option value="DRAINAIGE MAINTENANCE">Drainage Line Jetting & Unblocking</option>
                    <option value="MAINTENANCE">Trap Lid / Pipe Repair & Maintenance</option>
                    <option value="Emergency Overflow / Grease Spill">Emergency Overflow / Grease Spill</option>
                    <option value="Municipal Compliance Inspection">Municipal Compliance Inspection</option>
                    <option value="Other">Custom / Special Request</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Dispatch Priority
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: 'regular', label: 'Regular', color: 'border-slate-300 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 dark:border-slate-700' },
                      { id: 'urgent', label: 'Urgent', color: 'border-amber-300 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 dark:border-amber-800' },
                      { id: 'emergency', label: 'Emergency', color: 'border-rose-300 bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 dark:border-rose-800' }
                    ].map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPriority(p.id as ServiceRequestPriority)}
                        className={`py-2 px-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider border cursor-pointer flex items-center justify-center transition whitespace-nowrap shrink-0 ${
                          priority === p.id
                            ? 'bg-slate-900 text-white dark:bg-indigo-600 border-slate-900 dark:border-indigo-500 shadow-xs'
                            : p.color
                        }`}
                      >
                        <span>{p.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {serviceType === 'Other' && (
                <div className="space-y-1.5 animate-fade-in">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Specify Custom Service *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Grease Interceptor Replacement / Sampling Pit Clean"
                    value={customServiceType}
                    onChange={(e) => setCustomServiceType(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              {/* Preferred Date & Time Slot */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Preferred Date</span>
                  </label>
                  <input
                    type="date"
                    value={preferredDate}
                    onChange={(e) => setPreferredDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Time Window</span>
                  </label>
                  <select
                    value={preferredTimeSlot}
                    onChange={(e) => setPreferredTimeSlot(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="Morning (08:00 - 12:00)">Morning (08:00 - 12:00)</option>
                    <option value="Afternoon (12:00 - 16:00)">Afternoon (12:00 - 16:00)</option>
                    <option value="Evening (16:00 - 20:00)">Evening (16:00 - 20:00)</option>
                    <option value="Night (20:00 - 00:00)">Night (20:00 - 00:00)</option>
                  </select>
                </div>
              </div>

              {/* Contact Info */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                    <User className="w-3.5 h-3.5 text-slate-500" />
                    <span>Contact Person</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Site Manager / Representative"
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 text-slate-500" />
                    <span>Contact Phone</span>
                  </label>
                  <input
                    type="tel"
                    placeholder="+971 50 123 4567"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Notes */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Detailed Notes & Special Requirements
                </label>
                <textarea
                  rows={3}
                  placeholder="Mention grease trap access details, gate permits, overflow urgency, or specific technician instructions..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full p-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 resize-none"
                />
              </div>

              {/* Submit Button */}
              <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
                <SaveActionButton
                  type="submit"
                  isLoading={isSubmitting}
                  savingText="Creating Request..."
                  savedText="Request Sent"
                  className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-2 shadow-md"
                >
                  <Send className="w-4 h-4 text-amber-300" />
                  <span>Submit Dispatch Request</span>
                </SaveActionButton>
              </div>

            </form>
          )}
        </div>

      </div>
    </div>
  );
}
