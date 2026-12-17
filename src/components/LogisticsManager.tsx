import React, { useState, useEffect } from 'react';
import { db, collection, addDoc, deleteDoc, doc, updateDoc, onSnapshot } from '../firebase';
import { Client, FleetVehicle, OffDay, ServiceLog, UserProfile } from '../types';
import {
  Calendar,
  Trash2,
  Edit2,
  Plus,
  CalendarOff,
  Truck,
  User,
  Phone,
  CheckCircle2,
  Wrench,
  XCircle,
} from 'lucide-react';
import { requestPasswordDeletion } from '../utils/passwordConfirmService';
import { showAppToast, markSaveActionFailure } from '../utils/appToast';
import { getClientCoordinates } from '../utils/locationUtils';
import { formatDateDDMMYYYY } from '../utils/dateFormat';
import SaveActionButton from './SaveActionButton';

export { getClientCoordinates };

interface LogisticsManagerProps {
  offDays: OffDay[];
  serviceLogs: ServiceLog[];
  clients: Client[];
  userRole?: string;
  currentUser?: UserProfile;
  onSendWhatsApp?: (
    client: Client,
    template:
      | 'service_completed'
      | 'service_scheduled'
      | 'onboarding'
      | 'payment_reminder'
      | 'portal_instructions'
      | 'feedback_request'
      | 'compliance_alert'
      | 'custom'
  ) => void;
}

export default function LogisticsManager({
  offDays,
  userRole,
  currentUser,
}: LogisticsManagerProps) {
  const [activeSubTab, setActiveSubTab] = useState<'off-days' | 'fleet'>('off-days');

  // --- OFF-DAYS STATE ---
  const [newOffDate, setNewOffDate] = useState('');
  const [newReason, setNewReason] = useState('');
  const [isSubmittingOff, setIsSubmittingOff] = useState(false);
  const [editingOffDay, setEditingOffDay] = useState<OffDay | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // --- FLEET VEHICLES & DRIVERS STATE ---
  const [vehicles, setVehicles] = useState<FleetVehicle[]>([]);
  const [staffProfiles, setStaffProfiles] = useState<UserProfile[]>([]);
  const [editingVehicle, setEditingVehicle] = useState<FleetVehicle | null>(null);
  const [plateNumber, setPlateNumber] = useState('');
  const [vehicleName, setVehicleName] = useState('');
  const [vehicleType, setVehicleType] = useState('Vacuum Tanker');
  const [capacityLiters, setCapacityLiters] = useState<string>('2000');
  const [assignedDriverId, setAssignedDriverId] = useState('');
  const [assignedDriverName, setAssignedDriverName] = useState('');
  const [assignedDriverPhone, setAssignedDriverPhone] = useState('');
  const [vehicleStatus, setVehicleStatus] = useState<'active' | 'maintenance' | 'retired'>('active');
  const [vehicleNotes, setVehicleNotes] = useState('');
  const [isSubmittingVehicle, setIsSubmittingVehicle] = useState(false);
  const [deleteVehicleConfirmId, setDeleteVehicleConfirmId] = useState<string | null>(null);

  useEffect(() => {
    const unsubVehicles = onSnapshot(
      collection(db, 'fleet_vehicles'),
      (snap) => {
        const list: FleetVehicle[] = [];
        snap.forEach((d) => list.push({ id: d.id, ...(d.data() as any) } as FleetVehicle));
        list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        setVehicles(list);
      },
      (err) => console.warn('fleet_vehicles listener warning:', err)
    );

    const unsubUsers = onSnapshot(
      collection(db, 'user_profiles'),
      (snap) => {
        const users: UserProfile[] = [];
        snap.forEach((d) => users.push({ id: d.id, ...(d.data() as any) } as UserProfile));
        users.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        setStaffProfiles(users);
      },
      (err) => console.warn('user_profiles listener warning:', err)
    );

    return () => {
      unsubVehicles();
      unsubUsers();
    };
  }, []);

  // --- OFF-DAYS HANDLERS ---
  const handleEditOffClick = (day: OffDay) => {
    setEditingOffDay(day);
    setNewOffDate(day.date);
    setNewReason(day.reason);
  };

  const handleCancelOffEdit = () => {
    setEditingOffDay(null);
    setNewOffDate('');
    setNewReason('');
  };

  const handleSaveOffDay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOffDate || !newReason.trim()) return;

    setIsSubmittingOff(true);
    try {
      if (editingOffDay && editingOffDay.id) {
        await updateDoc(doc(db, 'off_days', editingOffDay.id), {
          date: newOffDate,
          reason: newReason.trim(),
          updatedAt: new Date().toISOString(),
        });
        setEditingOffDay(null);
        showAppToast('Off-day updated.', 'success');
      } else {
        await addDoc(collection(db, 'off_days'), {
          date: newOffDate,
          reason: newReason.trim(),
          createdAt: new Date().toISOString(),
        });
        showAppToast('Company off-day registered.', 'success');
      }
      setNewOffDate('');
      setNewReason('');
    } catch (err) {
      console.error('Error saving off-day:', err);
      showAppToast('Failed to save off-day change.', 'error');
    } finally {
      setIsSubmittingOff(false);
    }
  };

  const handleDeleteOffDay = async (id: string) => {
    const offDay = offDays.find((o) => o.id === id);
    const actor: UserProfile = currentUser || {
      id: 'logistics_usr',
      name: 'Logistics Operations',
      email: '',
      role: (userRole as any) || 'owner',
      avatarColor: 'bg-indigo-600',
    };

    const confirmed = await requestPasswordDeletion({
      currentUser: actor,
      actionType: 'OFF_DAY_DELETE',
      entityType: 'off_day',
      entityId: id,
      entityLabel: offDay ? `${offDay.date}${offDay.reason ? ` — ${offDay.reason}` : ''}` : id,
      changeSummary: `Deleted scheduled off-day / exemption (${offDay?.date || id}: ${offDay?.reason || 'Off day'})`,
      beforeSnapshot: offDay || { id },
    });
    if (!confirmed) {
      markSaveActionFailure();
      return false;
    }

    try {
      await deleteDoc(doc(db, 'off_days', id));
      if (editingOffDay?.id === id) handleCancelOffEdit();
      showAppToast('Off-day removed.', 'success');
      await new Promise((resolve) => setTimeout(resolve, 600));
      if (deleteConfirmId === id) setDeleteConfirmId(null);
      return true;
    } catch (err) {
      console.error('Error deleting off-day:', err);
      showAppToast('Failed to remove off-day.', 'error');
      markSaveActionFailure();
      return false;
    }
  };

  // --- FLEET VEHICLES HANDLERS ---
  const resetVehicleForm = () => {
    setEditingVehicle(null);
    setPlateNumber('');
    setVehicleName('');
    setVehicleType('Vacuum Tanker');
    setCapacityLiters('2000');
    setAssignedDriverId('');
    setAssignedDriverName('');
    setAssignedDriverPhone('');
    setVehicleStatus('active');
    setVehicleNotes('');
  };

  const handleEditVehicleClick = (v: FleetVehicle) => {
    setEditingVehicle(v);
    setPlateNumber(v.plateNumber || '');
    setVehicleName(v.name || '');
    setVehicleType(v.type || 'Vacuum Tanker');
    setCapacityLiters(v.capacityLiters ? String(v.capacityLiters) : '');
    setAssignedDriverId(v.assignedDriverId || '');
    setAssignedDriverName(v.assignedDriverName || '');
    setAssignedDriverPhone(v.assignedDriverPhone || '');
    setVehicleStatus(v.status || 'active');
    setVehicleNotes(v.notes || '');
  };

  const handleSelectDriverProfile = (profileId: string) => {
    setAssignedDriverId(profileId);
    const matched = staffProfiles.find((u) => u.id === profileId);
    if (matched) {
      setAssignedDriverName(matched.name);
      setAssignedDriverPhone(matched.phone || '');
    } else if (!profileId) {
      setAssignedDriverName('');
      setAssignedDriverPhone('');
    }
  };

  const handleSaveVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plateNumber.trim() || !vehicleName.trim()) {
      showAppToast('Vehicle name and plate number are required.', 'warning');
      return;
    }

    setIsSubmittingVehicle(true);
    try {
      const nowIso = new Date().toISOString();
      const parsedCapacity = capacityLiters ? parseFloat(capacityLiters) : undefined;
      const payload: Record<string, any> = {
        plateNumber: plateNumber.trim().toUpperCase(),
        name: vehicleName.trim(),
        type: vehicleType.trim() || 'Vacuum Tanker',
        status: vehicleStatus,
        updatedAt: nowIso,
      };
      if (parsedCapacity && !isNaN(parsedCapacity) && parsedCapacity > 0) {
        payload.capacityLiters = parsedCapacity;
      }
      if (assignedDriverId) payload.assignedDriverId = assignedDriverId;
      if (assignedDriverName.trim()) payload.assignedDriverName = assignedDriverName.trim();
      if (assignedDriverPhone.trim()) payload.assignedDriverPhone = assignedDriverPhone.trim();
      if (vehicleNotes.trim()) payload.notes = vehicleNotes.trim();

      if (editingVehicle?.id) {
        await updateDoc(doc(db, 'fleet_vehicles', editingVehicle.id), payload);
        showAppToast('Fleet vehicle updated.', 'success');
      } else {
        payload.createdAt = nowIso;
        await addDoc(collection(db, 'fleet_vehicles'), payload);
        showAppToast('Fleet vehicle registered.', 'success');
      }
      resetVehicleForm();
    } catch (err) {
      console.error('Error saving fleet vehicle:', err);
      showAppToast('Failed to save fleet vehicle.', 'error');
    } finally {
      setIsSubmittingVehicle(false);
    }
  };

  const handleDeleteVehicle = async (id: string) => {
    const vehicle = vehicles.find((v) => v.id === id);
    const actor: UserProfile = currentUser || {
      id: 'logistics_usr',
      name: 'Logistics Operations',
      email: '',
      role: (userRole as any) || 'owner',
      avatarColor: 'bg-indigo-600',
    };

    const confirmed = await requestPasswordDeletion({
      currentUser: actor,
      actionType: 'VEHICLE_DELETE',
      entityType: 'fleet_vehicle',
      entityId: id,
      entityLabel: vehicle ? `${vehicle.name} (${vehicle.plateNumber})` : id,
      changeSummary: `Deleted fleet vehicle ${vehicle?.name || id} (${vehicle?.plateNumber || ''})`,
      beforeSnapshot: vehicle || { id },
    });
    if (!confirmed) {
      markSaveActionFailure();
      return false;
    }

    try {
      await deleteDoc(doc(db, 'fleet_vehicles', id));
      if (editingVehicle?.id === id) resetVehicleForm();
      showAppToast('Fleet vehicle removed.', 'success');
      await new Promise((resolve) => setTimeout(resolve, 600));
      if (deleteVehicleConfirmId === id) setDeleteVehicleConfirmId(null);
      return true;
    } catch (err) {
      console.error('Error deleting fleet vehicle:', err);
      showAppToast('Failed to delete fleet vehicle.', 'error');
      markSaveActionFailure();
      return false;
    }
  };

  const driverCandidates = staffProfiles.filter((u) =>
    ['technician', 'operator', 'manager', 'owner', 'admin'].includes((u.role || '').toLowerCase())
  );

  const offDayPresets = [
    'Public Holiday',
    'Eid Break',
    'Fleet Maintenance',
    'Municipality Inspection',
  ];

  return (
    <div id="logistics-manager-container" className="space-y-5">
      {/* Segmented Sub-Navigation */}
      <div className="inline-flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200/70 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setActiveSubTab('off-days')}
          className={`min-h-[42px] px-4 py-2 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 ${
            activeSubTab === 'off-days'
              ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <CalendarOff className="w-4 h-4" />
          <span>Company Off-Days</span>
          <span className="font-mono tabular-nums text-xs opacity-75">({offDays.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('fleet')}
          className={`min-h-[42px] px-4 py-2 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 ${
            activeSubTab === 'fleet'
              ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Truck className="w-4 h-4" />
          <span>Fleet Vehicles & Drivers</span>
          <span className="font-mono tabular-nums text-xs opacity-75">({vehicles.length})</span>
        </button>
      </div>

      {/* TAB 1: COMPANY OFF-DAYS */}
      {activeSubTab === 'off-days' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 rounded-2xl shadow-xs space-y-4">
            <div>
              <h4 className="text-base font-bold text-slate-900 dark:text-white">
                {editingOffDay ? 'Edit Off-Day' : 'Add Company Off-Day'}
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {editingOffDay
                  ? 'Update the holiday date or reason below.'
                  : 'Scheduled visits on an off-day automatically skip to the next working day.'}
              </p>
            </div>

            <form onSubmit={handleSaveOffDay} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Off-Day Date
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400 pointer-events-none">
                    <Calendar className="w-4 h-4" />
                  </span>
                  <input
                    type="date"
                    required
                    value={newOffDate}
                    onChange={(e) => setNewOffDate(e.target.value)}
                    className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Reason
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {offDayPresets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setNewReason(preset)}
                      className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-xs font-medium transition cursor-pointer ${
                        newReason === preset
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  required
                  placeholder="Or type custom reason..."
                  value={newReason}
                  onChange={(e) => setNewReason(e.target.value)}
                  className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex gap-2 pt-1">
                {editingOffDay && (
                  <button
                    type="button"
                    onClick={handleCancelOffEdit}
                    className="flex-1 min-h-[44px] border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-semibold py-2.5 transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                )}
                <SaveActionButton
                  type="submit"
                  isLoading={isSubmittingOff}
                  savingText={editingOffDay ? 'Saving...' : 'Adding...'}
                  savedText="Saved"
                  className={`flex-1 min-h-[44px] text-white text-xs font-bold py-2.5 px-4 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                    editingOffDay
                      ? 'bg-indigo-600 hover:bg-indigo-500'
                      : 'bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500'
                  }`}
                >
                  {editingOffDay ? (
                    <>
                      <Edit2 className="w-4 h-4" />
                      <span>Save Changes</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4" />
                      <span>Add Off-Day</span>
                    </>
                  )}
                </SaveActionButton>
              </div>
            </form>
          </div>

          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 rounded-2xl shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-base font-bold text-slate-900 dark:text-white">
                Scheduled Non-Service Dates
              </h4>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-medium tabular-nums">
                {offDays.length} total
              </span>
            </div>

            {offDays.length === 0 ? (
              <div className="text-center py-12 text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                <Calendar className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">No Company Off-Days Added</p>
                <p className="text-xs mt-1 text-slate-400">Regular contract schedules will run on all days.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[460px] overflow-y-auto pr-1">
                {offDays
                  .slice()
                  .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
                  .map((day) => (
                    <div
                      key={day.id}
                      className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl flex items-center justify-between gap-3 hover:border-slate-300 dark:hover:border-slate-600 transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="p-2.5 bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 rounded-xl shrink-0">
                          <CalendarOff className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <h5 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {day.reason}
                          </h5>
                          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                            {formatDateDDMMYYYY(day.date)}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleEditOffClick(day)}
                          className={`p-2 rounded-lg transition cursor-pointer ${
                            editingOffDay?.id === day.id
                              ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400'
                              : 'text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-slate-700'
                          }`}
                          title="Edit Holiday"
                          disabled={deleteConfirmId === day.id}
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>

                        {deleteConfirmId === day.id ? (
                          <div className="flex items-center gap-1">
                            <SaveActionButton
                              onClick={() => day.id && handleDeleteOffDay(day.id)}
                              className="min-h-[34px] px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                            >
                              Confirm
                            </SaveActionButton>
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(null)}
                              className="min-h-[34px] px-2.5 py-1 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => day.id && setDeleteConfirmId(day.id)}
                            className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-lg transition cursor-pointer"
                            title="Remove Holiday"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: FLEET VEHICLES & DRIVERS */}
      {activeSubTab === 'fleet' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Add / Edit Vehicle Form */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 rounded-2xl shadow-xs space-y-4">
            <div>
              <h4 className="text-base font-bold text-slate-900 dark:text-white">
                {editingVehicle ? 'Edit Fleet Vehicle' : 'Add Service Vehicle'}
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Add trucks and assign their default driver so daily GPS routes select them in one click.
              </p>
            </div>

            <form onSubmit={handleSaveVehicle} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Vehicle Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Tanker 1"
                    value={vehicleName}
                    onChange={(e) => setVehicleName(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Plate Number *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. AUH-54821"
                    value={plateNumber}
                    onChange={(e) => setPlateNumber(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-mono uppercase text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Vehicle Type
                  </label>
                  <select
                    value={vehicleType}
                    onChange={(e) => setVehicleType(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="Vacuum Tanker">Vacuum Tanker</option>
                    <option value="Service Van">Service Van</option>
                    <option value="High-Pressure Jetter">High-Pressure Jetter</option>
                    <option value="Pickup Utility">Pickup Utility</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Capacity (Liters)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    placeholder="2000"
                    value={capacityLiters}
                    onChange={(e) => setCapacityLiters(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Default Driver
                </label>
                <select
                  value={assignedDriverId}
                  onChange={(e) => handleSelectDriverProfile(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">-- Unassigned / Custom Name --</option>
                  {driverCandidates.map((staff) => (
                    <option key={staff.id} value={staff.id}>
                      {staff.name} ({staff.role})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Driver Name
                  </label>
                  <input
                    type="text"
                    placeholder="Driver full name"
                    value={assignedDriverName}
                    onChange={(e) => setAssignedDriverName(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Driver Phone
                  </label>
                  <input
                    type="tel"
                    placeholder="+971 50..."
                    value={assignedDriverPhone}
                    onChange={(e) => setAssignedDriverPhone(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Vehicle Status
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {([
                    { id: 'active', label: 'Active' },
                    { id: 'maintenance', label: 'Maintenance' },
                    { id: 'retired', label: 'Retired' },
                  ] as const).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setVehicleStatus(st.id)}
                      className={`min-h-[40px] py-2 px-2 rounded-xl text-xs font-semibold border transition cursor-pointer whitespace-nowrap shrink-0 ${
                        vehicleStatus === st.id
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  placeholder="Optional inspection notes or permit info"
                  value={vehicleNotes}
                  onChange={(e) => setVehicleNotes(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex gap-2 pt-1">
                {editingVehicle && (
                  <button
                    type="button"
                    onClick={resetVehicleForm}
                    className="flex-1 min-h-[44px] border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-semibold py-2.5 transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                )}
                <SaveActionButton
                  type="submit"
                  isLoading={isSubmittingVehicle}
                  savingText="Saving..."
                  savedText="Saved"
                  className="flex-1 min-h-[44px] bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold py-2.5 px-4 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {editingVehicle ? <Edit2 className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  <span>{editingVehicle ? 'Save Vehicle' : 'Add Vehicle'}</span>
                </SaveActionButton>
              </div>
            </form>
          </div>

          {/* Registered Fleet Roster */}
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 rounded-2xl shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-base font-bold text-slate-900 dark:text-white">
                Service Fleet ({vehicles.length})
              </h4>
              <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {vehicles.filter((v) => v.status === 'active').length} active ready
              </span>
            </div>

            {vehicles.length === 0 ? (
              <div className="text-center py-12 text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                <Truck className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">No Fleet Vehicles Added</p>
                <p className="text-xs mt-1 text-slate-400">
                  Add your service trucks on the left to assign them to daily routes.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 max-h-[540px] overflow-y-auto pr-1">
                {vehicles.map((v) => (
                  <div
                    key={v.id}
                    className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-sm font-bold text-slate-900 dark:text-white block truncate">
                          {v.name}
                        </span>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          <span className="font-mono font-bold text-slate-700 dark:text-slate-200">{v.plateNumber}</span>
                          {v.type && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{v.type}</span>
                            </>
                          )}
                          {v.capacityLiters ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">{v.capacityLiters} L</span>
                            </>
                          ) : null}
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold capitalize shrink-0 ${
                          v.status === 'active'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : v.status === 'maintenance'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {v.status === 'active' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : v.status === 'maintenance' ? (
                          <Wrench className="w-3.5 h-3.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        <span>{v.status}</span>
                      </span>
                    </div>

                    <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 border-t border-slate-200/80 dark:border-slate-700/80 pt-2.5">
                      <div className="flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        <span className="font-semibold">
                          {v.assignedDriverName || 'No default driver assigned'}
                        </span>
                      </div>
                      {v.assignedDriverPhone && (
                        <a
                          href={`tel:${v.assignedDriverPhone}`}
                          className="inline-flex items-center gap-1.5 font-mono text-xs text-indigo-600 dark:text-indigo-400 hover:underline"
                        >
                          <Phone className="w-3.5 h-3.5 shrink-0" />
                          <span>{v.assignedDriverPhone}</span>
                        </a>
                      )}
                      {v.notes && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {v.notes}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => handleEditVehicleClick(v)}
                        className="min-h-[36px] px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>

                      {deleteVehicleConfirmId === v.id ? (
                        <div className="flex items-center gap-1">
                          <SaveActionButton
                            onClick={() => v.id && handleDeleteVehicle(v.id)}
                            className="min-h-[36px] px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Confirm
                          </SaveActionButton>
                          <button
                            type="button"
                            onClick={() => setDeleteVehicleConfirmId(null)}
                            className="min-h-[36px] px-2.5 py-1.5 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => v.id && setDeleteVehicleConfirmId(v.id)}
                          className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-lg transition cursor-pointer"
                          title="Delete Vehicle"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
