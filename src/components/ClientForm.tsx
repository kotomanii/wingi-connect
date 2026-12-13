import React, { useState, useEffect, useRef } from 'react';
import { Client, CleaningFrequency, ServiceType, ContractStatus } from '../types';
import { Sparkles, Phone, MapPin, Calendar, Clock, FileText, User, X, Plus, Trash2, Upload, Check, ShieldAlert, ShieldCheck, PenTool, Users } from 'lucide-react';
import { useMapsLibrary, Map, Marker } from '@vis.gl/react-google-maps';
import GoogleMiniMap from './GoogleMiniMap';
import SignaturePad from './SignaturePad';
import ContactPickerModal from './ContactPickerModal';
import { db, collection, getDocs } from '../firebase';
import { useLanguage } from '../utils/LanguageContext';
import { DEFAULT_PAYMENT_PERIODS, getClientPaymentPeriodNumbers } from '../utils/paymentScheduleUtils';
import { showAppToast } from '../utils/appToast';
import { encodeCanvasOptimized } from '../utils/imageUtils';
import { AREA_COORDINATES } from '../utils/locationUtils';

const API_KEY =
  process.env.GOOGLE_MAPS_PLATFORM_KEY ||
  (import.meta as any).env?.VITE_GOOGLE_MAPS_PLATFORM_KEY ||
  (globalThis as any).GOOGLE_MAPS_PLATFORM_KEY ||
  (typeof window !== 'undefined' ? (window as any).GOOGLE_MAPS_PLATFORM_KEY : '') ||
  '';
const hasValidKey = true;

interface ClientFormProps {
  initialClient?: Client | null;
  clients?: Client[];
  onSubmit: (clientData: Omit<Client, 'id'>) => Promise<void>;
  onCancel?: () => void;
  isSubmitting: boolean;
}

const ZONE_PRESETS = [
  { name: 'Al Sanaiya (HQ Depot)', lat: 24.1705, lng: 55.7601 },
  { name: 'Al Jimi', lat: 24.2467, lng: 55.7369 },
  { name: 'Al Maqam', lat: 24.2255, lng: 55.6578 },
  { name: 'Al Khabisi', lat: 24.2325, lng: 55.7270 },
  { name: 'Al Mutaredh', lat: 24.2183, lng: 55.7431 },
  { name: 'Zakher', lat: 24.1350, lng: 55.7111 },
  { name: 'Al Muwaiji', lat: 24.2148, lng: 55.7140 },
  { name: 'Al Foah', lat: 24.3412, lng: 55.7895 },
  { name: 'Hili', lat: 24.2753, lng: 55.7781 },
  { name: 'Al Towayya', lat: 24.2628, lng: 55.7136 },
  { name: 'Falaj Hazzaa', lat: 24.1884, lng: 55.7161 },
  { name: 'Mezyad', lat: 24.0322, lng: 55.8398 },
];

export default function ClientForm({ initialClient, clients = [], onSubmit, onCancel, isSubmitting }: ClientFormProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  const FREQUENCY_OPTIONS: { value: CleaningFrequency; label: string }[] = [
    { value: '1', label: isAr ? '١ مرة / شهر (1 Time / Month)' : '1 Time / Month' },
    { value: '2', label: isAr ? '٢ مرة / شهر (2 Times / Month)' : '2 Times / Month' },
    { value: '3', label: isAr ? '٣ مرات / شهر (3 Times / Month)' : '3 Times / Month' },
    { value: '4', label: isAr ? '٤ مرات / شهر (4 Times / Month)' : '4 Times / Month' },
    { value: '5', label: isAr ? '٥ مرات / شهر (5 Times / Month)' : '5 Times / Month' },
    { value: '6', label: isAr ? '٦ مرات / شهر (6 Times / Month)' : '6 Times / Month' },
    { value: '7', label: isAr ? '٧ مرات / شهر (7 Times / Month)' : '7 Times / Month' },
    { value: '8', label: isAr ? '٨ مرات / شهر (8 Times / Month)' : '8 Times / Month' },
    { value: '9', label: isAr ? '٩ مرات / شهر (9 Times / Month)' : '9 Times / Month' },
    { value: '10', label: isAr ? '١٠ مرات / شهر (10 Times / Month)' : '10 Times / Month' },
  ];

  const SERVICE_OPTIONS: { value: ServiceType; label: string; defaultPrice: number }[] = [
    { value: 'GTC', label: isAr ? 'تصفية مصيدة الشحوم (GTC)' : 'GTC', defaultPrice: 150 },
    { value: 'GTC & MAINTENANCE', label: isAr ? 'GTC والصيانة العامة' : 'GTC & Maintenance', defaultPrice: 250 },
    { value: 'GTC & DRAINAIGE MAINTENANCE', label: isAr ? 'GTC وصيانة الصرف الصحي' : 'GTC & Drainage Maintenance', defaultPrice: 350 },
    { value: 'DRAINAIGE MAINTENANCE', label: isAr ? 'صيانة شبكات الصرف الصحي' : 'Drainage Maintenance', defaultPrice: 200 },
    { value: 'MAINTENANCE', label: isAr ? 'صيانة وقائية' : 'Maintenance', defaultPrice: 120 },
  ];

  const STATUS_OPTIONS: { value: ContractStatus; label: string }[] = [
    { value: 'active', label: isAr ? 'نشط' : 'Active' },
    { value: 'suspended', label: isAr ? 'معلق' : 'Suspended' },
    { value: 'expired', label: isAr ? 'منتهي' : 'Expired' },
    { value: 'completed', label: isAr ? 'مكتمل' : 'Completed' },
  ];

  const [name, setName] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [phone, setPhone] = useState('');
  const [showContactPicker, setShowContactPicker] = useState(false);
  const [phoneTitle, setPhoneTitle] = useState('Owner');
  const [additionalPhones, setAdditionalPhones] = useState<string[]>([]);
  const [additionalPhoneTitles, setAdditionalPhoneTitles] = useState<string[]>([]);
  const [location, setLocation] = useState('');
  const [frequency, setFrequency] = useState<CleaningFrequency>('1');
  const [serviceType, setServiceType] = useState<ServiceType>('GTC');
  const [numberOfTraps, setNumberOfTraps] = useState<number>(1);
  const [trapLabels, setTrapLabels] = useState<string[]>([]);
  const [duration, setDuration] = useState('3 Months');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [pricePerClean, setPricePerClean] = useState<number>(150);
  const [monthlyAmountExclTax, setMonthlyAmountExclTax] = useState<number>(150);
  const [monthlyAmountTyped, setMonthlyAmountTyped] = useState<number>(150);
  const [monthlyAmountTaxType, setMonthlyAmountTaxType] = useState<'tax_excluded' | 'tax_included'>('tax_excluded');
  const [status, setStatus] = useState<ContractStatus>('active');
  const [mostRecentVisit, setMostRecentVisit] = useState('');
  const [notes, setNotes] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState<'en' | 'ar'>('en');
  const [paymentTiming, setPaymentTiming] = useState<'prepaid' | 'postpaid'>('prepaid');
  const [paymentType, setPaymentType] = useState<'monthly' | 'every two months' | 'every three months' | 'every six months' | 'every year' | 'after each service'>('monthly');
  const [paymentDuePeriod, setPaymentDuePeriod] = useState<string>('1-5');
  const [paymentDueDayStart, setPaymentDueDayStart] = useState<number>(1);
  const [paymentDueDayEnd, setPaymentDueDayEnd] = useState<number>(5);
  const [isCustomDuePeriod, setIsCustomDuePeriod] = useState<boolean>(false);
  const [paymentNotes, setPaymentNotes] = useState<string>('');

  const [latitude, setLatitude] = useState<number | undefined>(undefined);
  const [longitude, setLongitude] = useState<number | undefined>(undefined);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Contract Terms & Analysis State
  const [contractTerms, setContractTerms] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [contractFile, setContractFile] = useState<string | undefined>(undefined);
  const [contractFileName, setContractFileName] = useState<string | undefined>(undefined);
  const [contractFileType, setContractFileType] = useState<string | undefined>(undefined);

  // E-Signature and Contract Status States
  const [contractIsAlreadySigned, setContractIsAlreadySigned] = useState<boolean | undefined>(undefined);
  const [contractOMSignature, setContractOMSignature] = useState<string | undefined>(undefined);
  const [contractClientSignature, setContractClientSignature] = useState<string | undefined>(undefined);
  const [contractOMSigneeName, setContractOMSigneeName] = useState<string>('');
  const [contractClientSigneeName, setContractClientSigneeName] = useState<string>('');
  const [contractSignedAt, setContractSignedAt] = useState<string>('');

  // Franchise State
  const [isFranchise, setIsFranchise] = useState(false);
  const [franchiseName, setFranchiseName] = useState('');
  const [branchName, setBranchName] = useState('');
  const [billingResponsible, setBillingResponsible] = useState<'franchise_level' | 'branch_level'>('branch_level');

  // VAT / Tax Status (Defaults to non-taxable unless TRN is provided)
  const [paysVat, setPaysVat] = useState<boolean>(false);
  const [vatNumber, setVatNumber] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [errorTargetId, setErrorTargetId] = useState<string | null>(null);

  // Handle manual/click or preset-based location selection
  const handleLocationSelected = (lat: number, lng: number, manualLabel?: string) => {
    setLatitude(lat);
    setLongitude(lng);

    if (manualLabel) {
      setLocation(manualLabel);
    } else {
      // Fallback: search closest preset to name the location
      let closestPreset = ZONE_PRESETS[0];
      let minDist = Infinity;
      for (const preset of ZONE_PRESETS) {
        const dist = Math.pow(preset.lat - lat, 2) + Math.pow(preset.lng - lng, 2);
        if (dist < minDist) {
          minDist = dist;
          closestPreset = preset;
        }
      }
      setLocation(`${closestPreset.name}, Al Ain, UAE`);
    }
  };

  // When initialClient changes (for editing) or on mount
  useEffect(() => {
    if (initialClient) {
      setName(initialClient.name || '');
      setNameAr(initialClient.nameAr || '');
      setPhone(initialClient.phone || '');
      setPhoneTitle(initialClient.phoneTitle || 'Owner');
      setAdditionalPhones(initialClient.additionalPhones || []);
      setAdditionalPhoneTitles(initialClient.additionalPhoneTitles || (initialClient.additionalPhones || []).map(() => ''));
      setLocation(initialClient.location || '');
      setFrequency(initialClient.frequency || '1');
      setServiceType(initialClient.serviceType || 'GTC');
      setNumberOfTraps(Math.max(1, Number(initialClient.numberOfTraps) || 1));
      setTrapLabels(initialClient.trapLabels || []);
      setDuration(initialClient.duration || '3 Months');
      setStartDate(initialClient.startDate || '');
      setEndDate(initialClient.endDate || '');
      const initialFreq = parseInt(String(initialClient.frequency || '1'), 10) || 1;
      const initialPrice = initialClient.pricePerClean ?? 150;
      setPricePerClean(initialPrice);
      const mBase = initialClient.monthlyAmountExclTax || Math.round(initialPrice * initialFreq * 100) / 100;
      setMonthlyAmountExclTax(mBase);
      setMonthlyAmountTaxType(initialClient.monthlyAmountTaxType || 'tax_excluded');
      setMonthlyAmountTyped(initialClient.monthlyAmountTyped ?? (initialClient.monthlyAmountTaxType === 'tax_included' ? (initialClient.monthlyAmountInclTax || Math.round(mBase * 1.05 * 100) / 100) : mBase));
      setStatus(initialClient.status || 'active');
      setMostRecentVisit(initialClient.mostRecentVisit || '');
      setNotes(initialClient.notes || '');
      setPreferredLanguage(initialClient.preferredLanguage === 'ar' ? 'ar' : 'en');
      setLatitude(initialClient.latitude);
      setLongitude(initialClient.longitude);
      setPaymentTiming(initialClient.paymentTiming || 'prepaid');
      setPaymentType(initialClient.paymentType || 'monthly');
      
      // Load payment due period
      const { start: pStart, end: pEnd } = getClientPaymentPeriodNumbers(initialClient);
      const isCustomPeriod = Boolean(initialClient.paymentDuePeriod && !DEFAULT_PAYMENT_PERIODS.some(p => p.id === initialClient.paymentDuePeriod));
      setPaymentDuePeriod(initialClient.paymentDuePeriod || (pStart < 99 ? `${pStart}-${pEnd}` : '1-5'));
      setPaymentDueDayStart(pStart < 99 ? pStart : 1);
      setPaymentDueDayEnd(pEnd < 99 ? pEnd : 5);
      setIsCustomDuePeriod(isCustomPeriod);
      setPaymentNotes(initialClient.paymentNotes || '');
      
      // Load contract terms and franchise fields for editing
      setContractTerms(initialClient.contractTerms || '');
      setContractFileName(initialClient.contractFileName || undefined);
      setContractFileType(initialClient.contractFileType || undefined);
      setContractIsAlreadySigned(initialClient.contractIsAlreadySigned);
      setContractOMSignature(initialClient.contractOMSignature);
      setContractClientSignature(initialClient.contractClientSignature);
      setContractOMSigneeName(initialClient.contractOMSigneeName || '');
      setContractClientSigneeName(initialClient.contractClientSigneeName || '');
      setContractSignedAt(initialClient.contractSignedAt || '');
      setIsFranchise(initialClient.isFranchise || false);
      setFranchiseName(initialClient.franchiseName || '');
      setBranchName(initialClient.branchName || '');
      setBillingResponsible(initialClient.billingResponsible || 'branch_level');
      const hasTrn = Boolean(initialClient.vatNumber && initialClient.vatNumber.trim());
      setVatNumber(initialClient.vatNumber || '');
      setPaysVat(hasTrn ? (initialClient.paysVat !== false) : false);

      if (initialClient.contractFile === 'chunked') {
        setContractFile('chunked');
      } else {
        setContractFile(initialClient.contractFile || undefined);
      }
    } else {
      // Set defaults for new client
      setName('');
      setNameAr('');
      setPhone('');
      setPhoneTitle('Owner');
      setAdditionalPhones([]);
      setAdditionalPhoneTitles([]);
      setLocation('');
      setFrequency('1');
      setServiceType('GTC');
      setNumberOfTraps(1);
      setTrapLabels([]);
      setDuration('3 Months');
      setLatitude(undefined);
      setLongitude(undefined);
      
      const today = new Date().toISOString().split('T')[0];
      setStartDate(today);
      setMostRecentVisit(today);
      
      // Calculate default end date (e.g. 3 months from now)
      const d = new Date();
      d.setMonth(d.getMonth() + 3);
      setEndDate(d.toISOString().split('T')[0]);
      
      setPricePerClean(150);
      setMonthlyAmountExclTax(150);
      setMonthlyAmountTyped(150);
      setMonthlyAmountTaxType('tax_excluded');
      setStatus('active');
      setNotes('');
      setPreferredLanguage('en');
      setPaymentTiming('prepaid');
      setPaymentType('monthly');
      setPaymentDuePeriod('1-5');
      setPaymentDueDayStart(1);
      setPaymentDueDayEnd(5);
      setIsCustomDuePeriod(false);
      setPaymentNotes('');
      setPaysVat(true);
      setVatNumber('');

      // Reset contract terms and franchise fields
      setContractTerms('');
      setContractFile(undefined);
      setContractFileName(undefined);
      setContractFileType(undefined);
      setContractIsAlreadySigned(undefined);
      setContractOMSignature(undefined);
      setContractClientSignature(undefined);
      setContractOMSigneeName('');
      setContractClientSigneeName('');
      setContractSignedAt('');
      setIsFranchise(false);
      setFranchiseName('');
      setBranchName('');
      setBillingResponsible('branch_level');
      setPaysVat(false);
      setVatNumber('');
      setFormError(null);
      setErrorTargetId(null);
    }
  }, [initialClient]);

  // Dynamically update default pricing when service changes if user has not manually modified it
  const handleServiceChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selected = e.target.value as ServiceType;
    setServiceType(selected);
    const serviceDetails = SERVICE_OPTIONS.find(s => s.value === selected);
    if (serviceDetails) {
      setPricePerClean(serviceDetails.defaultPrice);
    }
  };

  // Automatically update endDate if duration changes (smart defaults!)
  const handleDurationChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedDur = e.target.value;
    setDuration(selectedDur);
    
    if (!startDate) return;
    const start = new Date(startDate);
    
    if (selectedDur === '1 Month') {
      start.setMonth(start.getMonth() + 1);
    } else if (selectedDur === '3 Months') {
      start.setMonth(start.getMonth() + 3);
    } else if (selectedDur === '6 Months') {
      start.setMonth(start.getMonth() + 6);
    } else if (selectedDur === '12 Months') {
      start.setFullYear(start.getFullYear() + 1);
    } else if (selectedDur === 'One-time') {
      // Just make it the same day, or next day
      start.setDate(start.getDate() + 1);
    } else if (selectedDur === 'No Contract') {
      start.setFullYear(start.getFullYear() + 10);
    }
    
    setEndDate(start.toISOString().split('T')[0]);
  };

  // Keep end date logic sensible when start date is manually changed
  const handleStartDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newStart = e.target.value;
    setStartDate(newStart);
    
    if (!newStart) return;
    const start = new Date(newStart);
    
    if (duration === '1 Month') {
      start.setMonth(start.getMonth() + 1);
    } else if (duration === '3 Months') {
      start.setMonth(start.getMonth() + 3);
    } else if (duration === '6 Months') {
      start.setMonth(start.getMonth() + 6);
    } else if (duration === '12 Months') {
      start.setFullYear(start.getFullYear() + 1);
    } else if (duration === 'One-time') {
      start.setDate(start.getDate() + 1);
    } else if (duration === 'No Contract') {
      start.setFullYear(start.getFullYear() + 10);
    }
    setEndDate(start.toISOString().split('T')[0]);
  };

  const handleDurationSelect = (selectedDur: string) => {
    setDuration(selectedDur);
    
    if (!startDate) return;
    const start = new Date(startDate);
    
    if (selectedDur === '1 Month') {
      start.setMonth(start.getMonth() + 1);
    } else if (selectedDur === '3 Months') {
      start.setMonth(start.getMonth() + 3);
    } else if (selectedDur === '6 Months') {
      start.setMonth(start.getMonth() + 6);
    } else if (selectedDur === '12 Months') {
      start.setFullYear(start.getFullYear() + 1);
    } else if (selectedDur === 'One-time') {
      start.setDate(start.getDate() + 1);
    } else if (selectedDur === 'No Contract') {
      start.setFullYear(start.getFullYear() + 10);
    }
    
    setEndDate(start.toISOString().split('T')[0]);
  };

  const handleAdditionalPhoneChange = (index: number, val: string) => {
    const updated = [...additionalPhones];
    updated[index] = val;
    setAdditionalPhones(updated);
  };

  const handleAdditionalPhoneTitleChange = (index: number, val: string) => {
    const updated = [...additionalPhoneTitles];
    updated[index] = val;
    setAdditionalPhoneTitles(updated);
  };

  const removeAdditionalPhone = (index: number) => {
    setAdditionalPhones(additionalPhones.filter((_, i) => i !== index));
    setAdditionalPhoneTitles(additionalPhoneTitles.filter((_, i) => i !== index));
  };

  const addAdditionalPhoneField = () => {
    setAdditionalPhones([...additionalPhones, '']);
    setAdditionalPhoneTitles([...additionalPhoneTitles, 'WhatsApp']);
  };

  const compressImage = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = document.createElement('img');
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;
          
          const MAX_SIDE = 1200;
          if (width > MAX_SIDE || height > MAX_SIDE) {
            if (width > height) {
              height = Math.round((height * MAX_SIDE) / width);
              width = MAX_SIDE;
            } else {
              width = Math.round((width * MAX_SIDE) / height);
              height = MAX_SIDE;
            }
          }
          
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(e.target?.result as string);
            return;
          }
          
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = encodeCanvasOptimized(canvas, 0.72);
          resolve(dataUrl);
        };
        img.onerror = () => {
          resolve(e.target?.result as string);
        };
        img.src = e.target?.result as string;
      };
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(file);
    });
  };

  const handleContractFileUpload = async (file: File) => {
    if (!file) return;
    
    const isImage = file.type.startsWith('image/');
    
    // Non-image size limit check (3 MB)
    if (!isImage && file.size > 3 * 1024 * 1024) {
      showAppToast(`The file "${file.name}" is too large (${(file.size / 1024 / 1024).toFixed(2)} MB). PDF/document files must be under 3 MB, or upload a screenshot image.`, 'warning');
      return;
    }
    
    setIsAnalyzing(true);
    
    try {
      let resultDataUrl = '';
      let mimeType = file.type || 'application/pdf';
      let fileName = file.name;
      
      if (isImage) {
        // Compress images with WebP-first encoding for faster cloud transfer
        resultDataUrl = await compressImage(file);
        const isWebp = resultDataUrl.startsWith('data:image/webp');
        mimeType = isWebp ? 'image/webp' : 'image/jpeg';
        const targetExt = isWebp ? '.webp' : '.jpg';
        const dotIdx = fileName.lastIndexOf('.');
        fileName = (dotIdx > 0 ? fileName.substring(0, dotIdx) : fileName) + targetExt;
      } else {
        // Read file as base64 standard
        resultDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = (e) => resolve(e.target?.result as string);
          reader.onerror = (err) => reject(err);
          reader.readAsDataURL(file);
        });
      }
      
      // Save the uploaded contract document locally immediately
      setContractFile(resultDataUrl);
      setContractFileName(fileName);
      setContractFileType(mimeType);
      
      const base64Data = resultDataUrl.split(',')[1] || resultDataUrl;
      
      try {
        const response = await fetch('/api/analyze-contract', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            fileData: base64Data,
            mimeType: mimeType,
            fileName: fileName
          })
        });
        
        const data = await response.json();
        if (data.success) {
          setContractTerms(data.terms);
        } else {
          console.warn("AI analysis failed, fallback/existing terms will be used:", data.error);
        }
      } catch (err) {
        console.error("Contract analysis failed:", err);
      }
    } catch (err) {
      console.error("Error reading or compressing file:", err);
      showAppToast("Failed to process the contract document.", 'error');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const failValidation = (msg: string, targetElementId?: string) => {
    setFormError(msg);
    setErrorTargetId(targetElementId || null);
    showAppToast(msg, 'warning');
    if (targetElementId && typeof document !== 'undefined') {
      const el = document.getElementById(targetElementId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const focusTarget =
          el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.tagName === 'BUTTON'
            ? el
            : el.querySelector('input, select, textarea, button');
        if (focusTarget && typeof (focusTarget as any).focus === 'function') {
          try {
            (focusTarget as any).focus({ preventScroll: true });
          } catch (_) {}
        }
      }
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setErrorTargetId(null);
    if (!name.trim()) {
      return failValidation(isAr ? 'اسم العميل مطلوب' : 'Client Name is required', 'client-name-input');
    }
    if (!phone.trim()) {
      return failValidation(isAr ? 'رقم الهاتف مطلوب' : 'Phone number is required', 'client-phone-input');
    }
    if (!location.trim()) {
      return failValidation(isAr ? 'عنوان موقع الخدمة مطلوب' : 'Location address is required', 'client-location-input');
    }

    // Resolve coordinates automatically from typed Al Ain area name if user did not manually pin the map
    let resolvedLat: number | undefined =
      latitude !== undefined && Number.isFinite(Number(latitude)) ? Number(latitude) : undefined;
    let resolvedLng: number | undefined =
      longitude !== undefined && Number.isFinite(Number(longitude)) ? Number(longitude) : undefined;

    if (resolvedLat === undefined || resolvedLng === undefined) {
      const locLower = location.toLowerCase().trim();
      for (const [areaKey, coords] of Object.entries(AREA_COORDINATES)) {
        if (locLower.includes(areaKey)) {
          resolvedLat = coords.lat;
          resolvedLng = coords.lng;
          setLatitude(coords.lat);
          setLongitude(coords.lng);
          break;
        }
      }
    }

    if (duration !== 'No Contract') {
      if (!startDate) return failValidation(isAr ? 'تاريخ بداية العقد مطلوب' : 'Contract Start Date is required', 'client-startdate-input');
      if (!endDate) return failValidation(isAr ? 'تاريخ نهاية العقد مطلوب' : 'Contract End Date is required', 'client-enddate-input');
    }
    if (!mostRecentVisit) {
      return failValidation(isAr ? 'تاريخ أحدث زيارة مطلوب' : 'Most Recent Visit date is required', 'client-mostrecentvisit-input');
    }

    // CONDITIONAL MANDATORY CONTRACT DOCUMENT UPLOAD
    // Upload is mandatory if duration is '3 Months', '6 Months', '12 Months' (anything other than One-time trial / No Contract)
    if (duration !== 'One-time' && duration !== 'No Contract' && !contractFile) {
      return failValidation(
        isAr
          ? 'يرجى رفع ملف العقد لأن مدة العقد 3 أشهر أو أكثر (أو اختر تجربة واحدة / بدون عقد).'
          : 'Uploading a contract document is required when contract duration is 3 months or more (or select 1x Trial / No Contract).',
        'contract-analysis-section'
      );
    }

    if (contractFile && contractIsAlreadySigned === undefined) {
      return failValidation(
        isAr
          ? 'يرجى تحديد ما إذا كان العقد المرفوع موقعاً بالفعل أم يتطلب توقيعاً إلكترونياً.'
          : 'Please select "Yes, Already Signed" or "No, Needs E-Signatures" for the uploaded contract.',
        'contract-signature-requirement-box'
      );
    }

    // Keep client as active even when contract needs e-signature; portal access is gated until client signs.
    let finalStatus: ContractStatus = status === 'pending' ? 'active' : status;
    if (contractFile && contractIsAlreadySigned === true) {
      finalStatus = 'active';
    } else if (!initialClient && contractFile && contractIsAlreadySigned === false) {
      finalStatus = 'active';
    }

    // Franchise Linking & Passcode Unification Logic
    let finalFranchiseId: string | undefined = undefined;
    let finalPasscode: string | undefined = undefined;

    if (isFranchise) {
      if (!franchiseName.trim()) return failValidation(isAr ? 'اسم مجموعة الفرنشايز مطلوب' : 'Franchise Name is required for franchise clients.', 'franchise-registration-section');
      if (!branchName.trim()) return failValidation(isAr ? 'اسم الفرع مطلوب' : 'Branch Name is required for franchise clients.', 'franchise-registration-section');

      const normalizedFranchiseName = franchiseName.trim();
      const existingBranch = (clients || []).find(
        c => c.isFranchise && c.franchiseName?.toLowerCase() === normalizedFranchiseName.toLowerCase()
      );

      if (existingBranch) {
        finalFranchiseId = existingBranch.franchiseId;
        finalPasscode = existingBranch.passcode;
      } else {
        finalFranchiseId = `FR-${Math.floor(1000 + Math.random() * 9000)}`;
        finalPasscode = String(Math.floor(1000 + Math.random() * 9000));
      }
    }

    const cleanedAdditionalPhones: string[] = [];
    const cleanedAdditionalPhoneTitles: string[] = [];
    additionalPhones.forEach((p, idx) => {
      const trimmedPhone = p.trim();
      if (trimmedPhone) {
        cleanedAdditionalPhones.push(trimmedPhone);
        cleanedAdditionalPhoneTitles.push((additionalPhoneTitles[idx] || '').trim() || 'WhatsApp');
      }
    });

    const finalStartDate = duration === 'No Contract'
      ? (mostRecentVisit || new Date().toISOString().split('T')[0])
      : (startDate || new Date().toISOString().split('T')[0]);

    const finalEndDate = duration === 'No Contract'
      ? (() => {
          const start = new Date(finalStartDate);
          start.setFullYear(start.getFullYear() + 10);
          return start.toISOString().split('T')[0];
        })()
      : (endDate || (() => {
          const start = new Date(finalStartDate);
          start.setFullYear(start.getFullYear() + 10);
          return start.toISOString().split('T')[0];
        })());

    const isTaxIncluded = monthlyAmountTaxType === 'tax_included';
    const fTimes = parseInt(String(frequency), 10) || 1;
    const typedVal = Number(monthlyAmountTyped) || 0;

    let computedBase = 0;
    let computedTotal = 0;
    if (isTaxIncluded) {
      computedTotal = typedVal;
      computedBase = Math.round((typedVal / 1.05) * 100) / 100;
    } else {
      computedBase = typedVal;
      computedTotal = Math.round((typedVal * 1.05) * 100) / 100;
    }
    const computedCleanPrice = fTimes > 0 ? Math.round((computedBase / fTimes) * 100) / 100 : 0;

    try {
      await onSubmit({
        name: name.trim(),
        nameAr: nameAr.trim() || undefined,
        phone: phone.trim(),
        phoneTitle: phoneTitle.trim() || 'Owner',
        additionalPhones: cleanedAdditionalPhones,
        additionalPhoneTitles: cleanedAdditionalPhoneTitles,
        location: location.trim(),
        frequency,
        serviceType,
        numberOfTraps: Math.max(1, Number(numberOfTraps) || 1),
        trapLabels: trapLabels.slice(0, Math.max(1, Number(numberOfTraps) || 1)).map(l => l.trim()),
        duration,
        startDate: finalStartDate,
        endDate: finalEndDate,
        pricePerClean: computedCleanPrice,
        monthlyAmountTaxType,
        monthlyAmountTyped: typedVal,
        monthlyAmountExclTax: computedBase,
        monthlyAmountInclTax: computedTotal,
        status: finalStatus,
        mostRecentVisit,
        notes: notes.trim(),
        latitude: resolvedLat,
        longitude: resolvedLng,
        paymentTiming,
        paymentType,
        paymentDuePeriod: isCustomDuePeriod ? `${paymentDueDayStart}-${paymentDueDayEnd}` : paymentDuePeriod,
        paymentDueDayStart: Number(paymentDueDayStart) || 1,
        paymentDueDayEnd: Number(paymentDueDayEnd) || 5,
        paymentNotes: paymentNotes.trim() || undefined,
        paysVat: Boolean(vatNumber.trim() && paysVat),
        vatNumber: vatNumber.trim() || undefined,
        contractTerms: contractTerms.trim() || undefined,
        contractFile,
        contractFileName,
        contractFileType,
        contractIsAlreadySigned,
        contractOMSignature: contractIsAlreadySigned ? undefined : (contractOMSignature || undefined),
        contractClientSignature: contractIsAlreadySigned ? undefined : (contractClientSignature || undefined),
        contractOMSigneeName: contractIsAlreadySigned ? '' : contractOMSigneeName,
        contractClientSigneeName: contractIsAlreadySigned ? '' : contractClientSigneeName,
        contractSignedAt: (contractIsAlreadySigned === false && contractOMSignature && contractClientSignature) ? new Date().toISOString() : (initialClient?.contractSignedAt || ''),
        isFranchise,
        franchiseName: isFranchise ? franchiseName.trim() : undefined,
        franchiseId: isFranchise ? finalFranchiseId : undefined,
        branchName: isFranchise ? branchName.trim() : undefined,
        billingResponsible: isFranchise ? billingResponsible : undefined,
        preferredLanguage,
        ...(isFranchise && finalPasscode ? { passcode: finalPasscode } : {}),
      });
    } catch (err: any) {
      const errMsg =
        err?.message ||
        (isAr ? 'تعذر حفظ بيانات العميل في السحابة. يرجى التحقق من البيانات والمحاولة مرة أخرى.' : 'Failed to save client in Cloud. Please review details and try again.');
      setFormError(errMsg);
      setErrorTargetId(null);
    }
  };

  return (
    <div id="client-form-container" className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 md:p-8">
      <div className="flex justify-between items-center mb-6">
        <h2 id="form-title" className="text-sm font-bold uppercase tracking-widest text-indigo-600 flex items-center gap-2">
          <span className="p-1.5 bg-indigo-50 text-indigo-600 rounded">
            <Sparkles className="w-4 h-4" />
          </span>
          {initialClient ? (isAr ? 'تعديل بيانات العميل' : 'Edit Client Details') : (isAr ? 'تسجيل عميل جديد' : 'Register New Client')}
        </h2>
        <div className="flex items-center gap-3">
          <span className="text-[10px] bg-indigo-50 text-indigo-700 px-2.5 py-1 rounded-md font-semibold">
            {isAr ? 'الخطوة ٠١ / التسجيل' : 'Step 01 / Onboard'}
          </span>
          {onCancel && (
            <button
              id="close-form"
              type="button"
              onClick={onCancel}
              className="p-1 px-3 text-xs text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition font-bold flex items-center gap-1"
            >
              <X className="w-4 h-4" /> {isAr ? 'إغلاق' : 'Close'}
            </button>
          )}
        </div>
      </div>

      <form id="client-registration-form" noValidate onSubmit={handleFormSubmit} className="space-y-6">
        {/* Row 1: Client Metadata */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
              {isAr ? 'اسم العميل الرئيسي (بالإنجليزية / التجاري)' : 'Client Full Name (English / Main)'} <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                <User className="w-4 h-4" />
              </span>
              <input
                id="client-name-input"
                type="text"
                required
                className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 transition text-sm text-slate-800 placeholder:text-slate-400"
                placeholder={isAr ? 'مثال: مطعم النور' : 'e.g. Eleanor Vance Restaurant'}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-emerald-600 mb-2 flex items-center gap-1">
              <span>{isAr ? 'اسم العميل التجاري (بالعربية)' : 'اسم العميل التجاري (بالعربية - الفرعي)'}</span>
              <span className="text-[10px] text-slate-400 font-normal">{isAr ? '(مطلوب للمستندات والبلدية)' : '(Arabic Sub-Name)'}</span>
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-emerald-600 font-bold text-xs">
                ع
              </span>
              <input
                id="client-name-ar-input"
                type="text"
                dir="rtl"
                className="w-full pl-10 pr-4 py-3 bg-emerald-50/30 border border-emerald-200/80 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 transition text-sm font-semibold text-slate-800 placeholder:text-slate-400"
                placeholder="مثال: مطعم ومقهى السلطان"
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div>
          <div className="flex justify-between items-center mb-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">
              {isAr ? 'رقم الاتصال / الهاتف' : 'Contact Number'} <span className="text-rose-500">*</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowContactPicker(true)}
                className="text-xs text-indigo-600 hover:text-indigo-800 font-bold flex items-center gap-1 px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100/80 rounded-xl border border-indigo-100/60 transition-colors"
              >
                <Users className="w-3.5 h-3.5" /> {isAr ? 'اختر من الاتصالات' : 'Choose from Contacts'}
              </button>
              <button
                type="button"
                onClick={addAdditionalPhoneField}
                className="text-xs text-slate-600 hover:text-slate-800 font-bold flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200/80 rounded-xl border border-slate-200/60 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" /> {isAr ? 'إضافة رقم آخر' : 'Add Number'}
              </button>
            </div>
          </div>
          <div className="space-y-3">
            <div className="flex gap-2">
              <div className="relative flex-[2]">
                <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                  <Phone className="w-4 h-4" />
                </span>
                <input
                  id="client-phone-input"
                  type="tel"
                  required
                  className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 transition text-sm text-slate-800 placeholder:text-slate-400"
                  placeholder={isAr ? 'الهاتف الرئيسي مثال: 0501234567' : 'Primary phone e.g. +971 50 123 4567'}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
              <div className="relative flex-[1]">
                <input
                  id="client-phone-title-input"
                  type="text"
                  className="w-full px-3 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 transition text-sm text-slate-800 placeholder:text-slate-400"
                  placeholder={isAr ? 'الصفة (مالك، مدير)' : 'Title (e.g. Owner)'}
                  list="phone-title-suggestions"
                  value={phoneTitle}
                  onChange={(e) => setPhoneTitle(e.target.value)}
                />
              </div>
            </div>

            {additionalPhones.map((addPhone, idx) => (
              <div key={idx} className="flex gap-2 items-center animate-fade-in">
                <div className="relative flex-[2]">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                    <Phone className="w-4 h-4" />
                  </span>
                  <input
                    id={`client-additional-phone-${idx}`}
                    type="tel"
                    className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 transition text-sm text-slate-800 placeholder:text-slate-400"
                    placeholder={isAr ? `رقم إضافي #${idx + 1}` : `Additional phone #${idx + 1}`}
                    value={addPhone}
                    onChange={(e) => handleAdditionalPhoneChange(idx, e.target.value)}
                  />
                </div>
                <div className="relative flex-[1]">
                  <input
                    id={`client-additional-phone-title-${idx}`}
                    type="text"
                    className="w-full px-3 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 transition text-sm text-slate-800 placeholder:text-slate-400"
                    placeholder={isAr ? 'الصفة' : 'Title'}
                    list="phone-title-suggestions"
                    value={additionalPhoneTitles[idx] || ''}
                    onChange={(e) => handleAdditionalPhoneTitleChange(idx, e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => removeAdditionalPhone(idx)}
                  className="p-3 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl border border-slate-200 hover:border-rose-100 transition shrink-0"
                  title={isAr ? 'حذف هذا الرقم' : 'Remove this number'}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}

            <datalist id="phone-title-suggestions">
              <option value={isAr ? 'رقم واتساب' : 'WhatsApp Number'} />
              <option value={isAr ? 'المالك' : 'Owner'} />
              <option value={isAr ? 'المدير المسؤول' : 'Manager'} />
              <option value={isAr ? 'الشريك' : 'Partner'} />
              <option value={isAr ? 'قسم الحسابات' : 'Accounts'} />
              <option value={isAr ? 'العمليات' : 'Operations'} />
              <option value={isAr ? 'الاستقبال' : 'Reception'} />
            </datalist>
          </div>
        </div>

        {/* Row 2: Location & Address */}
        <div className="space-y-4">
          <div>
            <div className="flex justify-between items-center mb-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">
                {isAr ? 'عنوان موقع الخدمة' : 'Service Location Address'} <span className="text-rose-500">*</span>
              </label>
              <span className="text-[10px] bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-md font-bold inline-flex items-center gap-1 border border-emerald-100 whitespace-nowrap">
                {isAr ? 'الإكمال التلقائي لخرائط جوجل نشط' : 'Google Maps Autocomplete Active'}
              </span>
            </div>
            
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                <MapPin className="w-4 h-4" />
              </span>
              <input
                ref={inputRef}
                id="client-location-input"
                type="text"
                required
                className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 transition text-sm text-slate-800 placeholder:text-slate-400 font-medium"
                placeholder={isAr ? 'ابحث عن العنوان، اختر منطقة، أو انقر على الخريطة لتحديد الموقع تلقائياً...' : 'Search address, select preset below, or click on the map to automatically fill...'}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>

            {/* Coordinates status indicator & Al Ain Quick Zone Presets */}
            <div id="client-location-coordinates-box" className="mt-3 space-y-2.5">
              {latitude !== undefined && longitude !== undefined ? (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-emerald-800 uppercase tracking-wide">
                      {isAr ? 'تم تحديد الموقع بنجاح' : 'Location Selected Successfully'}
                    </span>
                  </div>
                  <div className="font-mono tabular-nums text-xs font-bold text-emerald-700 bg-white border border-emerald-200 px-2.5 py-1 rounded-lg whitespace-nowrap">
                    {latitude.toFixed(6)}, {longitude.toFixed(6)}
                  </div>
                </div>
              ) : (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-2.5">
                  <span className="text-xs font-bold text-amber-800">
                    {isAr ? 'موصى به: اختر منطقة من العين أدناه أو انقر على الخريطة لتثبيت الدبوس بدقة (أو سيتم التحديد تلقائياً من العنوان).' : 'Recommended for GPS routing: Tap an Al Ain Zone below or click the map to pin coordinates (or auto-matched from address).'}
                  </span>
                </div>
              )}

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  {isAr ? 'تحديد سريع لمناطق العين (انقر لاختيار الإحداثيات تلقائياً):' : 'Quick Al Ain Zone Coordinates (Tap to set pin & coordinates):'}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {ZONE_PRESETS.map((preset) => {
                    const isSelected =
                      latitude !== undefined &&
                      longitude !== undefined &&
                      Math.abs(latitude - preset.lat) < 0.002 &&
                      Math.abs(longitude - preset.lng) < 0.002;
                    return (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => {
                          setLatitude(preset.lat);
                          setLongitude(preset.lng);
                          if (!location.trim()) {
                            setLocation(`${preset.name}, Al Ain, UAE`);
                          }
                          setFormError(null);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                          isSelected
                            ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                            : 'bg-white hover:bg-indigo-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        {preset.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Real-time Interactive Geolocation Picker Map */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 bg-slate-50 rounded-2xl border border-slate-200/60 animate-fade-in">
            {/* Left detail panel */}
            <div className="md:col-span-1 space-y-3 flex flex-col justify-center">
              <div className="space-y-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{isAr ? 'الإحداثيات المحددة' : 'Geocoded Coordinates'}</span>
                {latitude !== undefined && longitude !== undefined ? (
                  <div className="font-mono text-xs font-semibold text-indigo-600 bg-indigo-50/50 p-2 rounded-lg border border-indigo-100/40 inline-block">
                    {latitude.toFixed(6)}, {longitude.toFixed(6)}
                  </div>
                ) : (
                  <div className="text-xs text-rose-500 font-semibold bg-rose-50 p-2 rounded-lg border border-rose-100 inline-block">
                    {isAr ? 'لم يتم وضع دبوس الموقع بعد' : 'No location pin placed yet'}
                  </div>
                )}
              </div>
              <div className="space-y-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{isAr ? 'مركز توجيه اللوجستيات' : 'Logistics Routing Hub'}</span>
                <p className="text-[11px] text-slate-500 leading-relaxed font-medium">
                  {isAr ? 'انقر في أي مكان على الخريطة لتحديد أو تعديل موقع العميل. سيستخدم النظام هذا الموقع الدقيق لتحسين مسارات صهاريج الخدمة وانطلاقها من مستودع العين الصناعية.' : 'Click anywhere on the map to place or adjust the pin. Our system will use this precise location to optimize fuel efficiency and calculate delivery/cleaning order routes starting from the Al Ain Sanaiya Depot.'}
                </p>
              </div>
            </div>

            {/* Right Map verification / picker */}
            <div className="md:col-span-2 h-[240px] rounded-xl border border-slate-200 overflow-hidden relative shadow-inner">
              <GoogleMiniMap
                latitude={latitude}
                longitude={longitude}
                onChange={(lat, lng, address) => {
                  setLatitude(lat);
                  setLongitude(lng);
                  setLocation(address);
                }}
              />
            </div>
          </div>
        </div>

        {/* Row 3: Service configuration */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
              {isAr ? 'نوع الخدمة' : 'Service Type'} <span className="text-rose-500">*</span>
            </label>
            <select
              id="client-servicetype-select"
              className="w-full px-3 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 transition text-sm text-slate-800"
              value={serviceType}
              onChange={handleServiceChange}
            >
              {SERVICE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Frequency in Times */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
              {isAr ? 'معدل التكرار (عدد المرات / شهر)' : 'Agreed Frequency (Times / Month)'} <span className="text-rose-500">*</span>
            </label>
            <select
              id="client-frequency-select"
              className="w-full px-3 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 transition text-sm text-slate-800 font-bold"
              value={frequency}
              onChange={(e) => {
                const newFreq = e.target.value as CleaningFrequency;
                setFrequency(newFreq);
                const fTimes = parseInt(String(newFreq), 10) || 1;
                if (monthlyAmountExclTax > 0) {
                  setPricePerClean(Math.round((monthlyAmountExclTax / fTimes) * 100) / 100);
                } else if (pricePerClean > 0) {
                  setMonthlyAmountExclTax(Math.round(pricePerClean * fTimes * 100) / 100);
                }
              }}
            >
              {FREQUENCY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Full Monthly Amount & Tax Included Toggle */}
          <div className="bg-indigo-50/50 p-3.5 rounded-2xl border border-indigo-100 space-y-2">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-indigo-950">
                {isAr ? 'المبلغ الشهري الإجمالي المكتوب' : 'Full Monthly Amount Typed'} <span className="text-rose-500">*</span>
              </label>
              <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-indigo-200 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setMonthlyAmountTaxType('tax_excluded')}
                  className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                    monthlyAmountTaxType !== 'tax_included'
                      ? 'bg-indigo-600 text-white font-black shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {isAr ? 'غير شامل الضريبة (Excl. Tax)' : 'Not Including Tax'}
                </button>
                <button
                  type="button"
                  onClick={() => setMonthlyAmountTaxType('tax_included')}
                  className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                    monthlyAmountTaxType === 'tax_included'
                      ? 'bg-amber-500 text-slate-950 font-black shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {isAr ? 'شامل الضريبة 5% (Incl. Tax)' : 'Including Tax 5%'}
                </button>
              </div>
            </div>

            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-indigo-600 font-black text-xs select-none">
                AED
              </span>
              <input
                id="client-monthly-amount-input"
                type="number"
                min="0"
                step="any"
                required
                className="w-full pl-12 pr-4 py-2.5 bg-white border border-indigo-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 transition text-base font-mono font-black text-indigo-950"
                value={monthlyAmountTyped}
                onChange={(e) => setMonthlyAmountTyped(Number(e.target.value) || 0)}
              />
            </div>
            <p className="text-[10.5px] text-slate-500 font-medium">
              {monthlyAmountTaxType === 'tax_included'
                ? (isAr ? 'المبلغ المكتوب يتضمن ضريبة القيمة المضافة 5%. سيقوم النظام بحساب الصافي والتقارير تلقائياً.' : 'The typed amount INCLUDES 5% VAT. Reports and tax filings will automatically compute base net.')
                : (isAr ? 'المبلغ المكتوب هو الصافي بدون ضريبة. سيتم إضافة 5% ضريبة فوق المبلغ في التقارير والفواتير.' : 'The typed amount EXCLUDES 5% VAT. 5% VAT will be calculated on top for reports and tax invoices.')}
            </p>
          </div>
        </div>

        {/* Live Tax & Price Breakdown Box */}
        {monthlyAmountTyped > 0 && (() => {
          const fTimes = parseInt(String(frequency), 10) || 1;
          const isTaxIncl = monthlyAmountTaxType === 'tax_included';
          let mBase = 0;
          let vat = 0;
          let total = 0;

          if (isTaxIncl) {
            total = monthlyAmountTyped;
            mBase = Math.round((monthlyAmountTyped / 1.05) * 100) / 100;
            vat = Math.round((total - mBase) * 100) / 100;
          } else {
            mBase = monthlyAmountTyped;
            vat = Math.round(mBase * 0.05 * 100) / 100;
            total = Math.round((mBase + vat) * 100) / 100;
          }
          const cleanPrice = fTimes > 0 ? Math.round((mBase / fTimes) * 100) / 100 : 0;

          return (
            <div className="p-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-2xl border border-indigo-500/30 shadow-md">
              <div className="flex items-center justify-between border-b border-white/10 pb-2.5 mb-3 flex-wrap gap-2">
                <span className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-indigo-300">
                  {isAr ? '⚡ احتساب ضريبة القيمة المضافة الإماراتية 5% (UAE FTA VAT)' : '⚡ Official UAE 5% VAT System Calculation'}
                </span>
                <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 px-2 py-0.5 rounded-full font-mono font-bold">
                  {fTimes}/month
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <span className="text-[10px] text-slate-400 block">{isAr ? 'المبلغ الشهري الأساسي' : 'Monthly Base (Excl. Tax)'}</span>
                  <span className="text-sm font-bold font-mono text-white">{mBase.toLocaleString()} AED</span>
                </div>
                <div>
                  <span className="text-[10px] text-amber-400 block">{isAr ? 'ضريبة القيمة المضافة (5%)' : 'UAE 5% VAT Amount'}</span>
                  <span className="text-sm font-bold font-mono text-amber-300">+{vat.toFixed(2)} AED</span>
                </div>
                <div>
                  <span className="text-[10px] text-emerald-400 block">{isAr ? 'إجمالي السعر الشهري' : 'Total Price (Incl. VAT)'}</span>
                  <span className="text-sm font-black font-mono text-emerald-400">{total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED</span>
                </div>
                <div>
                  <span className="text-[10px] text-indigo-300 block">{isAr ? 'سعر التنظيف الواحد' : 'Price Per Clean'}</span>
                  <span className="text-sm font-bold font-mono text-indigo-200">{cleanPrice.toLocaleString()} AED</span>
                </div>
              </div>
              <p className="text-[10px] text-slate-400 mt-2.5 pt-2 border-t border-white/10 font-mono">
                Tax Treatment: <strong className="text-amber-300">{isTaxIncl ? 'TAX INCLUDED (شامل الضريبة)' : 'TAX EXCLUDED (غير شامل الضريبة)'}</strong> • Formula: ({cleanPrice} AED × {fTimes}/month) + 5% VAT ({vat} AED) = <strong className="text-emerald-300">{total} AED / month</strong>
              </p>
            </div>
          );
        })()}

        {/* Grease Traps Identification & Multi-Trap Setup */}
        <div id="client-grease-traps-section" className="p-4 bg-amber-50/40 border border-amber-200/80 rounded-2xl space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-amber-950">
                {isAr ? 'عدد مصائد الدهون (Grease Traps)' : 'Number of Grease Traps'}
              </label>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {isAr
                  ? 'حدد عدد مصائد الدهون لدى العميل لتمييز وتصنيف صور قبل وبعد لكل مصيدة عند تسجيل الزيارة.'
                  : 'Identify how many grease traps this client has so visit photos can be tagged per trap (#1, #2, etc.).'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setNumberOfTraps(prev => Math.max(1, prev - 1))}
                className="w-9 h-9 rounded-xl bg-white border border-amber-200 text-amber-900 font-black text-base hover:bg-amber-100 transition cursor-pointer"
                aria-label="Decrease traps"
              >
                -
              </button>
              <input
                id="client-number-of-traps-input"
                type="number"
                min={1}
                max={30}
                value={numberOfTraps}
                onChange={(e) => {
                  const val = Math.max(1, Math.min(30, parseInt(e.target.value, 10) || 1));
                  setNumberOfTraps(val);
                }}
                className="w-16 py-2 text-center bg-white border border-amber-300 rounded-xl font-mono font-black text-sm text-amber-950 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
              />
              <button
                type="button"
                onClick={() => setNumberOfTraps(prev => Math.min(30, prev + 1))}
                className="w-9 h-9 rounded-xl bg-white border border-amber-200 text-amber-900 font-black text-base hover:bg-amber-100 transition cursor-pointer"
                aria-label="Increase traps"
              >
                +
              </button>
              <span className="px-2.5 py-1.5 rounded-xl bg-amber-100 text-amber-900 border border-amber-200 text-xs font-extrabold font-mono">
                {numberOfTraps} {isAr ? (numberOfTraps === 1 ? 'مصيدة' : 'مصائد') : (numberOfTraps === 1 ? 'Trap' : 'Traps')}
              </span>
            </div>
          </div>

          {numberOfTraps > 1 && (
            <div className="pt-2 border-t border-amber-200/60 space-y-2 animate-fade-in">
              <span className="block text-[10px] font-black uppercase tracking-wider text-amber-800">
                {isAr ? 'مسميات / مواقع المصائد (اختياري لسهولة التمييز عند رفع الصور):' : 'Optional Trap Names / Locations (Helps identify each trap when importing photos):'}
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {Array.from({ length: numberOfTraps }, (_, idx) => (
                  <div key={idx} className="flex items-center gap-2 bg-white border border-amber-200/80 rounded-xl px-2.5 py-1.5">
                    <span className="text-[10px] font-black font-mono bg-amber-600 text-white px-2 py-0.5 rounded-lg shrink-0">
                      #{idx + 1}
                    </span>
                    <input
                      type="text"
                      value={trapLabels[idx] || ''}
                      onChange={(e) => {
                        const updated = [...trapLabels];
                        while (updated.length < numberOfTraps) updated.push('');
                        updated[idx] = e.target.value;
                        setTrapLabels(updated);
                      }}
                      placeholder={isAr ? `مثال: المطبخ الرئيسي / الخارجي` : `e.g. Main Kitchen / Outdoor`}
                      className="w-full text-xs text-slate-800 bg-transparent focus:outline-none placeholder:text-slate-400 font-medium"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Row 4: Contract configuration */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className={duration === 'No Contract' ? 'md:col-span-4' : 'md:col-span-2'}>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
              {isAr ? 'مدة العقد' : 'Contract Duration'} <span className="text-rose-500">*</span>
            </label>
            <div className="flex gap-1.5 p-1 bg-slate-50 rounded-xl border border-slate-200">
              {[
                { value: 'One-time', label: isAr ? 'تجربة واحدة' : '1x Trial' },
                { value: 'No Contract', label: isAr ? 'بدون عقد' : 'No Contract' },
                { value: '3 Months', label: isAr ? '٣ أشهر' : '3 MO' },
                { value: '6 Months', label: isAr ? '٦ أشهر' : '6 MO' },
                { value: '12 Months', label: isAr ? '١٢ شهر' : '12 MO' },
              ].map((term) => (
                <button
                  key={term.value}
                  type="button"
                  onClick={() => handleDurationSelect(term.value)}
                  className={`flex-1 text-center py-2 rounded-lg text-xs font-bold transition ${
                    duration === term.value
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-500 hover:text-slate-800 hover:bg-slate-200/55'
                  }`}
                >
                  {term.label}
                </button>
              ))}
              {!['One-time', 'No Contract', '3 Months', '6 Months', '12 Months'].includes(duration) && (
                <span className="text-[10px] text-indigo-700 bg-indigo-50 px-2 rounded-lg py-2 font-bold whitespace-nowrap self-center">
                  {isAr ? 'مخصص' : 'Custom'}
                </span>
              )}
            </div>
          </div>

          {duration !== 'No Contract' && (
            <>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                  {isAr ? 'تاريخ البداية' : 'Start Date'} <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                    <Calendar className="w-4 h-4" />
                  </span>
                  <input
                    id="client-startdate-input"
                    type="date"
                    required={duration !== 'No Contract'}
                    className="w-full pl-10 pr-3 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 transition text-xs text-slate-800"
                    value={startDate}
                    onChange={handleStartDateChange}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                  {isAr ? 'تاريخ النهاية' : 'End Date'} <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                    <Calendar className="w-4 h-4" />
                  </span>
                  <input
                    id="client-enddate-input"
                    type="date"
                    required={duration !== 'No Contract'}
                    className="w-full pl-10 pr-3 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 transition text-xs text-slate-800"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </div>
              </div>
            </>
          )}
        </div>

        {/* Row 4.25: Payment timing & Payment type/cycle */}
        <div id="financial-billing-terms" className="grid grid-cols-1 md:grid-cols-2 gap-6 p-4 bg-slate-50/40 rounded-2xl border border-slate-200/70">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
              {isAr ? 'توقيت الدفع' : 'Payment Timing'} <span className="text-rose-500">*</span>
            </label>
            <div className="flex gap-1.5 p-1 bg-slate-50 rounded-xl border border-slate-200">
              {[
                { value: 'prepaid', label: isAr ? 'دفع مسبق' : 'Prepaid (Advance)' },
                { value: 'postpaid', label: isAr ? 'دفع آجل (فاتورة لاحقة)' : 'Postpaid (Invoice After)' },
              ].map((timing) => (
                <button
                  key={timing.value}
                  type="button"
                  onClick={() => setPaymentTiming(timing.value as 'prepaid' | 'postpaid')}
                  className={`flex-1 text-center py-2.5 rounded-lg text-xs font-bold transition ${
                    paymentTiming === timing.value
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-500 hover:text-slate-800 hover:bg-slate-200/55'
                  }`}
                >
                  {timing.label}
                </button>
              ))}
            </div>
            <p className="text-[10px] text-slate-400 mt-1.5 font-medium">
              {isAr ? 'حدد ما إذا كانت المبالغ تُحصل مقدماً أم تُصدر بها فواتير لاحقاً.' : 'Select if payments are collected in advance (prepaid) or billed later (postpaid).'}
            </p>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
              {isAr ? 'طريقة ونظام الدفع الدوري' : 'Payment Type & Cycle'} <span className="text-rose-500">*</span>
            </label>
            <select
              id="client-paymenttype-select"
              className="w-full px-3 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 transition text-sm text-slate-800 font-semibold"
              value={paymentType}
              onChange={(e) => setPaymentType(e.target.value as any)}
            >
              <option value="monthly">{isAr ? 'شهري (كل شهر)' : 'Monthly (كل شهر)'}</option>
              <option value="every two months">{isAr ? 'كل شهرين' : 'Every Two Months (كل شهرين)'}</option>
              <option value="every three months">{isAr ? 'كل 3 أشهر' : 'Every Three Months (كل 3 أشهر)'}</option>
              <option value="every six months">{isAr ? 'كل 6 أشهر' : 'Every Six Months (كل 6 أشهر)'}</option>
              <option value="every year">{isAr ? 'كل سنة' : 'Every Year (كل سنة)'}</option>
              <option value="after each service">{isAr ? 'بعد كل خدمة' : 'After Each Service (بعد كل خدمة)'}</option>
            </select>
            <p className="text-[10px] text-slate-400 mt-1.5 font-medium">
              {isAr ? 'تحديد فترة الفوترة الدورية لإصدار فواتير العميل.' : 'Define the recurring billing interval for generating client invoices.'}
            </p>
          </div>
        </div>

        {/* Row 4.35: Monthly Payment Due Period (Owner Rule) */}
        <div id="client-payment-due-period-section" className="p-4 sm:p-5 bg-gradient-to-br from-indigo-50/50 via-slate-50 to-indigo-50/30 rounded-2xl border border-indigo-100 dark:border-indigo-900/40 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                <span>{isAr ? 'فترة وموعد سداد الفاتورة الشهرية (خاص بالمالك)' : 'Monthly Payment Due Period (Owner Rules)'}</span>
                <span className="text-rose-500">*</span>
              </label>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'حدد الفترة التي يجب على العميل سداد الفاتورة خلالها من الشهر (يؤثر مباشرة في فرز مكتب الحسابات وتقسيم الدخل بحيث يُفرز من يدفع أولاً في أول الشهر).'
                  : 'Specify when client must settle monthly bill. Accounting Desk and Income Split sort clients paying on the 1st of the month first.'}
              </p>
            </div>
            <div className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-100/70 dark:bg-indigo-900/50 rounded-lg text-indigo-700 dark:text-indigo-300 font-mono text-xs font-bold shrink-0">
              <span>{isAr ? 'الفترة المعتمدة:' : 'Active Window:'}</span>
              <span>{isCustomDuePeriod ? `${paymentDueDayStart}-${paymentDueDayEnd}` : paymentDuePeriod}</span>
            </div>
          </div>

          {/* Quick Preset Buttons */}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-1">
            {DEFAULT_PAYMENT_PERIODS.map(preset => {
              const isActive = !isCustomDuePeriod && paymentDuePeriod === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setIsCustomDuePeriod(false);
                    setPaymentDuePeriod(preset.id);
                    setPaymentDueDayStart(preset.startDay);
                    setPaymentDueDayEnd(preset.endDay);
                  }}
                  className={`p-2.5 rounded-xl border text-center transition cursor-pointer font-mono text-xs ${
                    isActive
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm font-black ring-2 ring-indigo-400/40'
                      : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200 font-bold'
                  }`}
                >
                  <div className="font-extrabold">{preset.shortLabelEn}</div>
                  <div className="text-[9px] opacity-80 truncate">{isAr ? preset.shortLabelAr : `${preset.startDay}-${preset.endDay}`}</div>
                </button>
              );
            })}
          </div>

          {/* Custom Period Toggle & Inputs */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setIsCustomDuePeriod(!isCustomDuePeriod)}
              className={`text-xs font-bold flex items-center gap-1.5 px-3 py-1.5 rounded-lg border transition cursor-pointer ${
                isCustomDuePeriod
                  ? 'bg-violet-600 text-white border-violet-600 shadow-xs'
                  : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-200'
              }`}
            >
              <span>{isAr ? 'تخصيص فترة أخرى (مثال: 1 إلى 10 كحد أقصى)...' : 'Customize Range (e.g. 1st to 10th maximum)...'}</span>
            </button>

            {isCustomDuePeriod && (
              <div className="mt-3 p-3.5 bg-white rounded-xl border border-indigo-200 grid grid-cols-1 sm:grid-cols-2 gap-3 animate-in fade-in">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    {isAr ? 'بداية فترة السداد (يوم من الشهر)' : 'Start Day (Day of Month)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={paymentDueDayStart}
                    onChange={e => setPaymentDueDayStart(Math.max(1, Math.min(31, parseInt(e.target.value, 10) || 1)))}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    {isAr ? 'الحد الأقصى للسداد (يوم الاستحقاق الأخير)' : 'Cutoff Maximum Day (Day of Month)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={paymentDueDayEnd}
                    onChange={e => setPaymentDueDayEnd(Math.max(1, Math.min(31, parseInt(e.target.value, 10) || 1)))}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Payment Schedule Notes */}
          <div className="pt-1">
            <input
              type="text"
              value={paymentNotes}
              onChange={e => setPaymentNotes(e.target.value)}
              placeholder={isAr ? 'ملاحظات المالك حول آلية السداد (مثال: شيك مؤجل، إيداع بنكي أول الشهر)...' : 'Owner collection notes (e.g. PDC cheque on the 3rd, direct bank transfer)...'}
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
        </div>

        {/* VAT Tax Status Section (Default: Non-taxable if TRN is empty) */}
        <div className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <label 
                htmlFor="client-vat-taxable-checkbox"
                className="mt-0.5 relative flex items-center justify-center cursor-pointer select-none shrink-0"
              >
                <input
                  type="checkbox"
                  id="client-vat-taxable-checkbox"
                  checked={paysVat && Boolean(vatNumber.trim())}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setPaysVat(checked);
                    if (!checked) {
                      // user unchecked taxability
                    }
                  }}
                  className="w-5 h-5 rounded-lg border-2 border-slate-300 text-emerald-600 focus:ring-emerald-500 focus:ring-offset-0 transition cursor-pointer accent-emerald-600"
                />
              </label>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <label htmlFor="client-vat-taxable-checkbox" className="text-xs font-bold uppercase tracking-wider text-slate-800 cursor-pointer">
                    {isAr ? 'حالة ضريبة القيمة المضافة (VAT Status 5%)' : 'VAT Tax Status (5% FTA)'}
                  </label>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider ${
                    paysVat && vatNumber.trim() ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-slate-200 text-slate-700'
                  }`}>
                    {paysVat && vatNumber.trim() 
                      ? (isAr ? 'خاضع للضريبة (يوجد TRN)' : 'TAXABLE (TRN Active)') 
                      : (isAr ? 'غير خاضع للضريبة تلقائياً (بدون TRN)' : 'NON-TAXABLE (Default - No TRN)')}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {isAr 
                    ? 'القاعدة الافتراضية: إذا لم يتم إدخال الرقم الضريبي للعميل (TRN)، يُعتبر العميل غير خاضع للضريبة تلقائياً.' 
                    : 'Default Rule: If the client\'s TRN number is not entered, the client is automatically non-taxable.'}
                </p>
              </div>
            </div>

            {/* Quick Switch Toggle buttons */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                id="client-pays-vat-toggle-yes"
                onClick={() => {
                  setPaysVat(true);
                  if (!vatNumber) {
                    const el = document.getElementById('client-vat-number-input');
                    if (el) el.focus();
                  }
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 border ${
                  paysVat && vatNumber.trim()
                    ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs' 
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                <span>{isAr ? 'خاضع للضريبة' : 'VAT Taxable'}</span>
              </button>

              <button
                type="button"
                id="client-pays-vat-toggle-no"
                onClick={() => {
                  setPaysVat(false);
                  setVatNumber('');
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 border ${
                  !(paysVat && vatNumber.trim())
                    ? 'bg-slate-800 text-white border-slate-900 shadow-xs' 
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <X className="w-3.5 h-3.5" />
                <span>{isAr ? 'غير خاضع للضريبة' : 'Non-Taxable'}</span>
              </button>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200/60 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="client-vat-number-input" className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                {isAr ? 'الرقم الضريبي للعميل (TRN) - إدخاله يجعله خاضعاً للضريبة تلقائياً' : 'Client TRN / Tax No. (Entering TRN activates VAT automatically)'}
              </label>
              <input
                type="text"
                id="client-vat-number-input"
                placeholder={isAr ? 'اتركه فارغاً إذا كان غير خاضع، أو اكتب مثلاً: 100483928100003' : 'Leave empty if non-taxable, or enter: 100483928100003'}
                value={vatNumber}
                onChange={(e) => {
                  const val = e.target.value;
                  setVatNumber(val);
                  if (val.trim()) {
                    setPaysVat(true);
                  } else {
                    setPaysVat(false);
                  }
                }}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-600/15"
              />
            </div>
            <div className="flex items-center text-[10px] text-slate-600 bg-white/70 border border-slate-200/80 rounded-xl p-2.5">
              <ShieldCheck className="w-4 h-4 mr-1.5 shrink-0 text-emerald-600" />
              <span>
                {paysVat && vatNumber.trim()
                  ? (isAr ? 'العميل خاضع للضريبة: سيظهر الرقم الضريبي لشركة وينجي ورقم العميل على الفواتير مع احتساب 5% ضريبة.' : 'Client is VAT Taxable: Wingi\'s TRN and 5% VAT will be applied to invoices.')
                  : (isAr ? 'العميل غير خاضع للضريبة: الفواتير تصدر بصافي المبلغ وبدون إضافة 5% ضريبة.' : 'Client is Non-Taxable: Invoices are issued at net price without 5% VAT.')}
              </span>
            </div>
          </div>
        </div>

        {/* Row 4.5: Status & Most Recent Visit */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
          <div className="md:col-span-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
              {isAr ? 'حالة العقد' : 'Contract Status'} <span className="text-rose-500">*</span>
            </label>
            <div className="flex gap-1.5 p-1 bg-slate-50 rounded-xl border border-slate-200">
              {(['active', 'suspended', 'completed', 'expired'] as ContractStatus[]).map((st) => {
                const labelMap: Record<string, string> = {
                  active: isAr ? 'نشط' : 'active',
                  suspended: isAr ? 'معلق' : 'suspended',
                  completed: isAr ? 'مكتمل' : 'completed',
                  expired: isAr ? 'منتهي' : 'expired',
                };
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatus(st)}
                    className={`flex-1 text-center py-2 rounded-lg text-xs font-bold capitalize transition ${
                      status === st
                        ? st === 'active'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : st === 'suspended'
                          ? 'bg-amber-500 text-white shadow-sm'
                          : st === 'expired'
                          ? 'bg-rose-600 text-white shadow-sm'
                          : 'bg-slate-600 text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-800 hover:bg-slate-200/55'
                    }`}
                  >
                    {labelMap[st]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
              {isAr ? 'تاريخ أحدث زيارة' : 'Most Recent Visit Date'} <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                <Calendar className="w-4 h-4 text-slate-400" />
              </span>
              <input
                id="client-mostrecentvisit-input"
                type="date"
                required
                className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 transition text-sm text-slate-800"
                value={mostRecentVisit}
                onChange={(e) => setMostRecentVisit(e.target.value)}
              />
            </div>
            <p className="text-[10px] text-slate-400 mt-1.5 leading-relaxed">
              {isAr ? 'مطلوب. يتحدث تلقائياً مع مرور الزيارات المجدولة.' : 'Required. Initially filled when registering a client, and automatically updated as scheduled visits pass.'}
            </p>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
              {isAr ? 'لغة بوابة العميل المفضلة (الافتراضية عند تسجيل الدخول)' : 'Preferred Client Portal Language (Default on Sign-In)'}
            </label>
            <div className="grid grid-cols-2 gap-3 p-1 bg-slate-100 rounded-xl border border-slate-200 max-w-md">
              <button
                type="button"
                onClick={() => setPreferredLanguage('en')}
                className={`py-2.5 px-4 rounded-lg text-xs font-bold transition cursor-pointer ${
                  preferredLanguage === 'en'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                English (EN)
              </button>
              <button
                type="button"
                onClick={() => setPreferredLanguage('ar')}
                className={`py-2.5 px-4 rounded-lg text-xs font-bold transition cursor-pointer ${
                  preferredLanguage === 'ar'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                العربية (Arabic)
              </button>
            </div>
            <p className="text-[10px] text-slate-400 mt-1.5">
              {isAr
                ? 'سيتم فتح بوابة العميل بهذه اللغة تلقائياً عند تسجيل الدخول.'
                : 'Client Portal will automatically open in this language when this client signs in.'}
            </p>
          </div>
        </div>

        {/* Row 5: Notes */}
        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
            {isAr ? 'ملاحظات وتفضيلات العميل الخاصة' : 'Special Client Notes / Preferences'}
          </label>
          <div className="relative">
            <span className="absolute top-3.5 left-3.5 text-slate-400">
              <FileText className="w-4 h-4" />
            </span>
            <textarea
              id="client-notes-textarea"
              rows={3}
              className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 transition text-sm text-slate-800 placeholder:text-slate-400"
              placeholder={isAr ? 'مثال: رمز البوابة #4928، يفضل استخدام مواد صديقة للبيئة...' : 'e.g. Pets on premise (Friendly golden retriever), Gate code: #4928, prefers eco-safe cleaning supplies...'}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>

        {/* Franchise Registration */}
        <div id="franchise-registration-section" className="p-5 bg-cyan-50/20 border border-cyan-100 rounded-2xl space-y-4">
          <div className="flex justify-between items-center">
            <div className="flex items-center gap-2">
              <span className="p-1 bg-cyan-100 text-cyan-700 rounded-lg">
                <Plus className="w-4 h-4" />
              </span>
              <div>
                <h4 className="text-xs font-black uppercase tracking-widest text-cyan-800">{isAr ? 'الربط بمجموعة أو فرنشايز' : 'Franchise Association'}</h4>
                <p className="text-[10px] text-slate-400 mt-0.5">{isAr ? 'ربط هذا الفرع بحساب الفرنشايز الرئيسي' : 'Link this client branch to a parent franchise account.'}</p>
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer select-none">
              <input 
                type="checkbox" 
                checked={isFranchise} 
                onChange={(e) => setIsFranchise(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-cyan-600"></div>
              <span className="ml-2 text-xs font-bold text-slate-500 uppercase tracking-wider">{isAr ? 'هل العميل فرع فرنشايز؟' : 'Is Franchise Branch?'}</span>
            </label>
          </div>

          {isFranchise && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-cyan-100/50 animate-fade-in">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                  {isAr ? 'اسم مجموعة الفرنشايز / الشركة الأم (Sub Name)' : 'Franchise Group / Parent Name (Sub Name)'} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required={isFranchise}
                  className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-cyan-600/15 focus:border-cyan-600 transition text-sm text-slate-800 placeholder:text-slate-400 font-semibold"
                  placeholder={isAr ? 'مثال: سي شل للمرطبات (Seashell Refreshments)' : 'e.g. Seashell Refreshments / Seashell Cafeteria Group'}
                  value={franchiseName}
                  onChange={(e) => setFranchiseName(e.target.value)}
                  list="franchises-datalist"
                />
                <p className="text-[10px] text-slate-400 mt-1 font-medium">
                  {isAr ? 'يظهر كاسم فرعي تحت اسم الفرع في الملف التعريفي والشهادات' : 'Displays as the sub-name under the branch name on profiles & certificates.'}
                </p>
                <datalist id="franchises-datalist">
                  {Array.from(new Set((clients || []).filter(c => c.isFranchise && c.franchiseName).map(c => c.franchiseName!))).map(fn => (
                    <option key={fn} value={fn} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                  {isAr ? 'اسم الفرع المخصص (Branch Name)' : 'Specific Branch Name (Branch Name)'} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required={isFranchise}
                  className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-cyan-600/15 focus:border-cyan-600 transition text-sm text-slate-800 placeholder:text-slate-400 font-semibold"
                  placeholder={isAr ? 'مثال: هيلي (Hilli) أو كافتيريا سي شل - هيلي' : 'e.g. Hilli / Al Yahar / Seashell Cafeteria (Hilli)'}
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                />
                <p className="text-[10px] text-slate-400 mt-1 font-medium">
                  {isAr ? 'اسم الفرع المحدد المستقل' : 'The specific branch unit name for this location.'}
                </p>
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                  {isAr ? 'نموذج مسؤولية الدفع والفوترة' : 'Payment Responsibility Model'}
                </label>
                <div className="flex gap-2 p-1 bg-white rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setBillingResponsible('branch_level')}
                    className={`flex-1 text-center py-2 rounded-lg text-xs font-bold transition ${
                      billingResponsible === 'branch_level'
                        ? 'bg-cyan-600 text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    {isAr ? 'دفوعات منفصلة لكل فرع' : 'Separate Payments per Branch'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingResponsible('franchise_level')}
                    className={`flex-1 text-center py-2 rounded-lg text-xs font-bold transition ${
                      billingResponsible === 'franchise_level'
                        ? 'bg-cyan-600 text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    {isAr ? 'فاتورة موحدة مدفوعة من الإدارة الرئيسية' : 'Paid by One Person for All Franchises (Unified Billing)'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Contract Analysis Section */}
        <div id="contract-analysis-section" className={`p-5 rounded-2xl space-y-4 border transition ${
          contractFile ? 'bg-emerald-50/10 border-emerald-100' : 'bg-indigo-50/20 border-indigo-100'
        }`}>
          <div className="flex items-center gap-2">
            <span className={`p-1 rounded-lg ${contractFile ? 'bg-emerald-100 text-emerald-700' : 'bg-indigo-100 text-indigo-700'}`}>
              <FileText className="w-4 h-4" />
            </span>
            <div>
              <h4 className={`text-xs font-black uppercase tracking-widest ${contractFile ? 'text-emerald-800' : 'text-indigo-800'}`}>
                {isAr ? 'محلل وثائق العقود' : 'Contract Document Analyzer'} {duration !== 'One-time' && duration !== 'No Contract' && <span className="text-rose-500 font-extrabold">* ({isAr ? 'مطلوب' : 'Required'})</span>}
              </h4>
              <p className="text-[10px] text-slate-400 mt-0.5">
                {duration !== 'One-time' && duration !== 'No Contract' 
                  ? (isAr ? 'رفع العقد إجباري نظراً لكون العقد رسمياً (٣ أشهر فأكثر).' : "Contract upload is MANDATORY since standard terms (3 MO+) are active.")
                  : (isAr ? 'يمكنك رفع نسخة العقد لعرضها وتنزيلها من بوابة العميل.' : "Upload a contract copy (optional for 1x trial or no contract) to view/download from the client portal.")}
              </p>
            </div>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) handleContractFileUpload(file);
            }}
            onClick={() => {
              const fileInput = document.getElementById('contract-file-uploader') as HTMLInputElement;
              fileInput?.click();
            }}
            className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition ${
              dragOver 
                ? 'border-indigo-500 bg-indigo-50/50' 
                : contractFile
                  ? 'border-emerald-300 bg-emerald-50/20 hover:border-emerald-500 hover:bg-emerald-50/45'
                  : 'border-slate-200 hover:border-indigo-400 hover:bg-slate-50/30'
            }`}
          >
            <input
              id="contract-file-uploader"
              type="file"
              accept=".pdf,.doc,.docx,.txt,image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) {
                  setFormError(null);
                  setErrorTargetId(null);
                  handleContractFileUpload(file);
                }
              }}
            />
            <div className="space-y-2">
              {contractFileName ? (
                <div className="space-y-3">
                  <div className="bg-emerald-100 text-emerald-600 rounded-full p-2 w-10 h-10 flex items-center justify-center mx-auto">
                    <Check className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-emerald-800">{isAr ? 'تم إرفاق العقد بنجاح!' : 'Contract Attached Successfully!'}</p>
                    <p className="text-[10px] text-slate-500 mt-1 font-mono font-bold">{contractFileName}</p>
                    <p className="text-[9px] text-indigo-500 mt-1.5 uppercase tracking-wider font-extrabold">{isAr ? 'انقر أو اسحب ملفاً آخر للاستبدال' : 'Click or drag another to replace'}</p>
                  </div>
                  <div className="pt-2 flex justify-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setContractFile(undefined);
                        setContractFileName(undefined);
                        setContractFileType(undefined);
                        setContractTerms('');
                      }}
                      className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                      title={isAr ? 'حذف ملف العقد المرفوع' : 'Delete uploaded contract document'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {isAr ? 'حذف ملف العقد' : 'Delete Contract Document'}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="bg-indigo-100 text-indigo-600 rounded-full p-2 w-10 h-10 flex items-center justify-center mx-auto">
                    <Upload className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-700">{isAr ? 'اسحب وأفلت عقد PDF هنا، أو انقر للتصفح' : 'Drag and drop your contract PDF here, or click to browse'}</p>
                    <p className="text-[10px] text-slate-400 mt-1 font-medium">{isAr ? 'يدعم مستندات PDF و DOCX و TXT. سيقوم الذكاء الاصطناعي بتلخيص الشروط تلقائياً.' : 'Supports PDF, DOCX, and TXT documents. AI will summarize duration, frequency, and financial terms.'}</p>
                  </div>
                </>
              )}
            </div>
          </div>

          {isAnalyzing && (
            <div className="flex items-center justify-center gap-2 py-2 text-xs text-indigo-600 font-bold">
              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-indigo-600"></div>
              {isAr ? 'جاري تحليل العقد بواسطة الذكاء الاصطناعي... يرجى الانتظار...' : 'Analyzing contract with Gemini... Please hold on...'}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
              {isAr ? 'شروط العقد المستخرجة (قابلة للتعديل)' : 'Extracted Contract Terms (Editable)'}
            </label>
            <textarea
              id="extracted-contract-terms-textarea"
              rows={4}
              className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 transition text-xs font-medium text-slate-700 placeholder:text-slate-400 whitespace-pre-line leading-relaxed"
              placeholder={isAr ? 'لم يتم رفع عقد بعد. ستظهر الشروط المستخرجة هنا وستكون مرئية مباشرة في لوحة الموظف وبوابة العميل.' : 'No contract uploaded yet. Extracted terms will appear here and will be visible directly on the employee dashboard and the client\'s portal.'}
              value={contractTerms}
              onChange={(e) => setContractTerms(e.target.value)}
            />
          </div>

          {contractFile && (
            <div id="contract-signature-requirement-box" className="pt-4 border-t border-slate-200/60 space-y-4">
              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-slate-500 mb-2">
                  {isAr ? 'هل العقد موقع بالفعل؟' : 'Is the contract signed?'} <span className="text-rose-500 font-extrabold">*</span>
                </label>
                <div className="flex gap-4">
                  <button
                    type="button"
                    onClick={() => {
                      setContractIsAlreadySigned(true);
                      setFormError(null);
                    }}
                    className={`flex-1 py-3 px-4 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
                      contractIsAlreadySigned === true
                        ? 'bg-emerald-500 text-white border-emerald-600 shadow-sm'
                        : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    <Check className="w-4 h-4" /> {isAr ? 'نعم، موقع بالفعل' : 'Yes, Already Signed'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setContractIsAlreadySigned(false);
                      setFormError(null);
                    }}
                    className={`flex-1 py-3 px-4 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
                      contractIsAlreadySigned === false
                        ? 'bg-indigo-600 text-white border-indigo-700 shadow-sm'
                        : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    <PenTool className="w-4 h-4" /> {isAr ? 'لا، يتطلب توقيع إلكتروني' : 'No, Needs E-Signatures'}
                  </button>
                </div>
              </div>

              {contractIsAlreadySigned === false && (
                <div className="space-y-4 pt-2">
                  <div className="p-3 bg-indigo-50/50 border border-indigo-100 rounded-xl flex gap-3 items-start">
                    <ShieldAlert className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                    <div className="text-[11px] text-indigo-900 leading-normal">
                      <p className="font-bold">{isAr ? 'تفعيل متطلبات التوقيع الإلكتروني' : 'E-Signature Requirements Activated'}</p>
                      <p className="text-slate-600 mt-0.5 font-medium">
                        {isAr
                          ? 'سيتم حفظ العميل كعميل نشط، ولن يتم منحه الوصول إلى معلومات بوابة العميل إلا بعد قيامه بتوقيع العقد إلكترونياً عند تسجيل الدخول.'
                          : 'This client will be registered as an ACTIVE client, while access to Client Portal information remains locked with a mandatory signature popup until the client signs the contract.'}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Operations Manager Signature */}
                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500">
                        {isAr ? '١. توقيع مدير العمليات' : '1. Operations Manager E-Sign'}
                      </label>
                      <SignaturePad
                        placeholder={isAr ? 'توقيع مدير العمليات' : 'Operations Manager Signature'}
                        value={contractOMSignature}
                        onChange={setContractOMSignature}
                        signeeName={contractOMSigneeName}
                        onSigneeNameChange={setContractOMSigneeName}
                        signeePlaceholder={isAr ? 'اسم المدير الكامل' : "Manager's Full Name"}
                      />
                    </div>

                    {/* Client Signature */}
                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500">
                        {isAr ? '٢. توقيع ممثل العميل (مباشرة أو عبر البوابة)' : '2. Client Representative E-Sign (In-Person or Portal)'}
                      </label>
                      <SignaturePad
                        placeholder={isAr ? 'توقيع ممثل العميل' : 'Client Representative Signature'}
                        value={contractClientSignature}
                        onChange={setContractClientSignature}
                        signeeName={contractClientSigneeName}
                        onSigneeNameChange={setContractClientSigneeName}
                        signeePlaceholder={isAr ? 'اسم وصفة الموقع' : 'Client Signer Name & Title'}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Section-specific highlight reminder if contract/signature failed */}
        {formError && (errorTargetId === 'contract-analysis-section' || errorTargetId === 'contract-signature-requirement-box') && (
          <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs font-bold text-amber-900">
            {formError}
          </div>
        )}

        {/* Inline Validation / Cloud Save Error Banner */}
        {formError && (
          <div className="p-3.5 bg-rose-50 border border-rose-300 rounded-xl flex items-start gap-2.5 text-xs font-bold text-rose-800 animate-fade-in">
            <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="flex-1">{formError}</span>
            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setErrorTargetId(null);
              }}
              className="text-rose-500 hover:text-rose-700 cursor-pointer shrink-0"
              aria-label="Dismiss error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Actions */}
        <div className="flex justify-between items-center pt-4 border-t border-slate-100">
          <div className="text-[11px] text-slate-400 font-medium flex items-center gap-1">
            {isAr ? 'جميع الحقول تتحقق تلقائياً في الوقت الفعلي.' : 'All fields automatically validating real-time.'}
          </div>
          <div className="flex gap-3 items-center">
            {onCancel && (
              <button
                id="form-cancel-btn"
                type="button"
                onClick={onCancel}
                className="px-6 py-2.5 text-xs font-bold text-slate-500 hover:bg-slate-100 rounded-xl transition"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
            )}
            <button
              id="form-submit-btn"
              type="submit"
              disabled={isSubmitting}
              className={`px-8 py-2.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 rounded-xl shadow-md transition flex items-center justify-center gap-2 ${
                isSubmitting ? 'opacity-80 cursor-not-allowed' : ''
              }`}
            >
              {isSubmitting ? (
                <>
                  <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  {isAr ? 'جاري الحفظ...' : 'Saving details...'}
                </>
              ) : initialClient ? (
                isAr ? 'حفظ بيانات العميل' : 'Save client details'
              ) : (
                isAr ? 'تفعيل حساب العقد' : 'Activate Contract Account'
              )}
            </button>
          </div>
        </div>
        {hasValidKey && (
          <GoogleMapsConnector
            inputRef={inputRef}
            onLocationSelected={handleLocationSelected}
          />
        )}
      </form>

      <ContactPickerModal
        isOpen={showContactPicker}
        onClose={() => setShowContactPicker(false)}
        clients={clients}
        onSelect={(selected) => {
          setPhone(selected.phone);
          if (selected.title) {
            setPhoneTitle(selected.title);
          }
          if (selected.name) {
            // Only set name if current name is empty
            if (!name.trim()) {
              setName(selected.name);
            }
          }
        }}
      />
    </div>
  );
}

interface GoogleMapsConnectorProps {
  inputRef: React.RefObject<HTMLInputElement | null>;
  onLocationSelected: (lat: number, lng: number, address?: string) => void;
}

function GoogleMapsConnector({ inputRef, onLocationSelected }: GoogleMapsConnectorProps) {
  const placesLibrary = useMapsLibrary('places');
  const [autocomplete, setAutocomplete] = useState<any>(null);

  useEffect(() => {
    if (!placesLibrary || !inputRef.current) return;

    const options = {
      fields: ['formatted_address', 'geometry', 'name'],
      componentRestrictions: { country: ['ae'] }
    };

    try {
      if (typeof placesLibrary.Autocomplete === 'function') {
        const gAutocomplete = new placesLibrary.Autocomplete(inputRef.current, options);
        setAutocomplete(gAutocomplete);
      }
    } catch (e) {
      console.warn('Could not instantiate placesLibrary.Autocomplete:', e);
    }
  }, [placesLibrary, inputRef]);

  useEffect(() => {
    if (!autocomplete) return;

    const listener = autocomplete.addListener('place_changed', () => {
      const place = autocomplete.getPlace();
      let address = '';
      if (place.formatted_address) {
        address = place.formatted_address;
      } else if (place.name) {
        address = place.name;
      }

      if (place.geometry && place.geometry.location) {
        const lat = place.geometry.location.lat();
        const lng = place.geometry.location.lng();
        onLocationSelected(lat, lng, address);
      }
    });

    return () => {
      listener.remove();
    };
  }, [autocomplete, onLocationSelected]);

  return null;
}
