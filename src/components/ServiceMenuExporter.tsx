import React, { useState, useEffect, useRef } from 'react';
import {
  Printer,
  Globe,
  Edit3,
  CheckCircle2,
  Phone,
  Mail,
  MapPin,
  ShieldCheck,
  Building2,
  Sparkles,
  Download,
  X,
  Languages,
  FileText,
  Save,
  Send,
  Plus,
  Trash2,
  Eye,
  Check,
  AlertCircle,
  Loader2
} from 'lucide-react';

import companyLogo from '../assets/images/company_logo_1783144270097.jpg';
import {
  ServiceMenuItem,
  ServiceMenuBrochureData,
  DEFAULT_BROCHURE_DATA,
  getLocalPublishedBrochure,
  publishServiceMenuBrochure,
  subscribeToPublishedBrochure
} from '../utils/serviceMenuStore';

interface ServiceMenuExporterProps {
  mode?: 'view_only' | 'editor';
  onClose?: () => void;
  currentUserRole?: string;
  onPublishedSuccess?: (msg: string) => void;
}

export const ServiceMenuExporter: React.FC<ServiceMenuExporterProps> = ({
  mode = 'view_only',
  onClose,
  currentUserRole = 'employee',
  onPublishedSuccess
}) => {
  const isEmployeeEditor = mode === 'editor';
  const [langVersion, setLangVersion] = useState<'bilingual' | 'en' | 'ar'>('bilingual');
  const [isEditMode, setIsEditMode] = useState(isEmployeeEditor);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishFeedback, setPublishFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Brochure Data State
  const [brochureData, setBrochureData] = useState<ServiceMenuBrochureData>(() => getLocalPublishedBrochure());

  // Subscribe to real-time updates
  useEffect(() => {
    const unsub = subscribeToPublishedBrochure((updated) => {
      setBrochureData(updated);
    });
    return () => unsub();
  }, []);

  const printRef = useRef<HTMLDivElement>(null);

  const handlePrint = () => {
    window.print();
  };

  const handlePublish = async () => {
    setIsPublishing(true);
    setPublishFeedback(null);
    try {
      const res = await publishServiceMenuBrochure(brochureData, currentUserRole);
      setPublishFeedback({ type: 'success', text: res.message });
      if (onPublishedSuccess) {
        onPublishedSuccess(res.message);
      }
      setTimeout(() => setPublishFeedback(null), 5000);
    } catch (err: any) {
      setPublishFeedback({
        type: 'error',
        text: err?.message || 'Failed to publish brochure.'
      });
    } finally {
      setIsPublishing(false);
    }
  };

  // Helper to update specific service item
  const handleUpdateServiceItem = (index: number, field: keyof ServiceMenuItem, value: any) => {
    const updated = [...brochureData.services];
    updated[index] = { ...updated[index], [field]: value };
    setBrochureData({ ...brochureData, services: updated });
  };

  // Helper to remove service item
  const handleRemoveServiceItem = (index: number) => {
    const updated = brochureData.services.filter((_, idx) => idx !== index);
    setBrochureData({ ...brochureData, services: updated });
  };

  // Helper to add new service item
  const handleAddServiceItem = () => {
    const newItem: ServiceMenuItem = {
      id: `srv-${Date.now()}`,
      code: `SRV-0${brochureData.services.length + 1}`,
      titleEn: 'New Environmental Sanitation Service',
      titleAr: 'خدمة بيئية وصحية جديدة',
      descEn: 'Professional maintenance, rapid clearing, and certified safety compliance.',
      descAr: 'خدمات تنظيف وصيانة دورية معتمدة وفق المعايير البلدية والبيئية.',
      featuresEn: ['Certified professional service', 'Eco-safe approved materials', 'Rapid response dispatch'],
      featuresAr: ['خدمة فنية معتمدة', 'مواد آمنة ومطابقة بيئياً', 'استجابة سريعة'],
      priceEn: 'Custom Price',
      priceAr: 'سعر حسب المعاينة',
      sketchUrl: brochureData.services[0]?.sketchUrl || '',
      badgeEn: 'Specialized',
      badgeAr: 'خدمة متخصصة'
    };
    setBrochureData({ ...brochureData, services: [...brochureData.services, newItem] });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex flex-col items-center justify-start overflow-y-auto p-3 sm:p-6 print:p-0 print:static print:bg-white print:overflow-visible font-sans animate-fade-in">
      {/* Top Floating Control Bar (Hidden on Print) */}
      <div className="sticky top-2 z-50 w-full max-w-5xl bg-slate-900/95 text-white rounded-2xl p-3 sm:p-4 border border-slate-700 shadow-2xl flex flex-wrap items-center justify-between gap-3 mb-6 print:hidden">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-indigo-600 rounded-xl shadow-inner">
            <FileText className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-extrabold flex items-center gap-2">
                <span>{isEmployeeEditor ? 'Service Menu & Brochure Generator (Employee Editor)' : 'Official Service Menu & Brochure'}</span>
              </h2>
              {isEmployeeEditor ? (
                <span className="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded-full font-mono font-bold">
                  Editor Mode
                </span>
              ) : (
                <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-full font-mono font-bold">
                  Client & Viewer Mode
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              {isEmployeeEditor
                ? 'Edit service items, pricing, and company info, then publish to Home Page & Client Portal.'
                : 'Official certified services catalog with technical specifications and pricing.'}
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Version Switcher */}
          <div className="bg-slate-800 p-1 rounded-xl flex items-center border border-slate-700">
            <button
              type="button"
              onClick={() => setLangVersion('bilingual')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                langVersion === 'bilingual'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Bilingual / ثنائي
            </button>
            <button
              type="button"
              onClick={() => setLangVersion('en')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                langVersion === 'en'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLangVersion('ar')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                langVersion === 'ar'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              عربي
            </button>
          </div>

          {/* Employee Edit Toggle & Publish Controls */}
          {isEmployeeEditor && (
            <>
              <button
                type="button"
                onClick={() => setIsEditMode(!isEditMode)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 cursor-pointer ${
                  isEditMode
                    ? 'bg-amber-500 text-slate-950 border-amber-400 font-extrabold'
                    : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {isEditMode ? <Eye className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
                <span>{isEditMode ? 'Preview Client View' : 'Edit Text'}</span>
              </button>

              <button
                type="button"
                onClick={handlePublish}
                disabled={isPublishing}
                className="px-3.5 py-1.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 shadow-lg shadow-emerald-950/40 cursor-pointer disabled:opacity-50"
                title="Publish changes so they appear instantly on the Home Page and Client Portal"
              >
                {isPublishing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Publishing...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Publish to Home & Portal</span>
                  </>
                )}
              </button>
            </>
          )}

          {/* Print / Save PDF Button */}
          <button
            type="button"
            onClick={handlePrint}
            className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 shadow-lg shadow-indigo-950/30 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print / PDF</span>
          </button>

          {/* Close Modal */}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 bg-slate-800 hover:bg-rose-600 text-slate-300 hover:text-white rounded-xl transition cursor-pointer"
              title="Close"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Publishing Feedback Notification Toast */}
      {publishFeedback && (
        <div className={`w-full max-w-4xl p-3.5 mb-4 rounded-2xl border text-xs font-bold flex items-center justify-between gap-3 animate-fade-in shadow-xl ${
          publishFeedback.type === 'success'
            ? 'bg-emerald-950/90 border-emerald-500 text-emerald-200'
            : 'bg-rose-950/90 border-rose-500 text-rose-200'
        }`}>
          <div className="flex items-center gap-2">
            {publishFeedback.type === 'success' ? (
              <Check className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{publishFeedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setPublishFeedback(null)}
            className="text-xs hover:opacity-75 cursor-pointer underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Printable Menu Page Canvas */}
      <div
        ref={printRef}
        className={`w-full max-w-4xl bg-white text-slate-900 rounded-3xl p-6 sm:p-10 border border-slate-200 shadow-2xl space-y-8 print:shadow-none print:border-none print:p-0 print:w-full print:max-w-none print:rounded-none ${
          langVersion === 'ar' ? 'font-sans' : ''
        }`}
        dir={langVersion === 'ar' ? 'rtl' : 'ltr'}
      >
        {/* Printable Menu Header */}
        <div className="border-b-2 border-indigo-600/20 pb-6 space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            {/* Logo + Company Name */}
            <div className="space-y-1 w-full sm:w-auto">
              <div className="flex items-center gap-3 text-indigo-600 font-black text-xl tracking-tight">
                <img
                  src={companyLogo}
                  alt="Wingi Logo"
                  className="w-12 h-12 rounded-xl object-cover border border-slate-200 shadow-xs shrink-0"
                />
                {isEmployeeEditor && isEditMode ? (
                  <div className="space-y-1 w-full">
                    <input
                      type="text"
                      value={brochureData.companyNameEn}
                      onChange={(e) => setBrochureData({ ...brochureData, companyNameEn: e.target.value })}
                      placeholder="Company Name EN"
                      className="text-sm font-bold border border-amber-400 p-1.5 rounded-lg w-full bg-amber-50/50"
                    />
                    <input
                      type="text"
                      value={brochureData.companyNameAr}
                      onChange={(e) => setBrochureData({ ...brochureData, companyNameAr: e.target.value })}
                      placeholder="اسم الشركة بالعربي"
                      className="text-sm font-bold border border-amber-400 p-1.5 rounded-lg w-full bg-amber-50/50"
                      dir="rtl"
                    />
                  </div>
                ) : (
                  <div>
                    {(langVersion === 'en' || langVersion === 'bilingual') && (
                      <span className="block text-slate-900 font-extrabold text-base leading-tight">
                        {brochureData.companyNameEn}
                      </span>
                    )}
                    {(langVersion === 'ar' || langVersion === 'bilingual') && (
                      <span className="block text-slate-800 text-base font-bold font-sans mt-0.5" dir="rtl">
                        {brochureData.companyNameAr}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Tagline */}
              {isEmployeeEditor && isEditMode ? (
                <div className="space-y-1 pt-1">
                  <input
                    type="text"
                    value={brochureData.taglineEn}
                    onChange={(e) => setBrochureData({ ...brochureData, taglineEn: e.target.value })}
                    placeholder="Tagline EN"
                    className="text-xs border border-amber-400 p-1 rounded-lg w-full bg-amber-50/50"
                  />
                  <input
                    type="text"
                    value={brochureData.taglineAr}
                    onChange={(e) => setBrochureData({ ...brochureData, taglineAr: e.target.value })}
                    placeholder="الشعار بالعربي"
                    className="text-xs border border-amber-400 p-1 rounded-lg w-full bg-amber-50/50"
                    dir="rtl"
                  />
                </div>
              ) : (
                <p className="text-xs font-semibold text-slate-500 max-w-xl">
                  {(langVersion === 'en' || langVersion === 'bilingual') && brochureData.taglineEn}
                  {langVersion === 'bilingual' && ' | '}
                  {(langVersion === 'ar' || langVersion === 'bilingual') && brochureData.taglineAr}
                </p>
              )}
            </div>

            {/* Official Badge */}
            <div className="bg-indigo-50 border border-indigo-200/80 rounded-2xl p-3 text-right text-xs font-mono space-y-1 shrink-0">
              <div className="flex items-center gap-1.5 text-indigo-700 font-extrabold">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>OFFICIAL SERVICE MENU</span>
              </div>
              {isEmployeeEditor && isEditMode ? (
                <input
                  type="text"
                  value={brochureData.licenseNo}
                  onChange={(e) => setBrochureData({ ...brochureData, licenseNo: e.target.value })}
                  placeholder="License No / Authority"
                  className="text-[11px] font-mono border border-amber-400 p-1 rounded bg-white text-right"
                />
              ) : (
                <p className="text-slate-600 text-[11px] font-semibold">{brochureData.licenseNo}</p>
              )}
            </div>
          </div>

          {/* Contact Strip */}
          <div className="bg-slate-50 rounded-2xl p-3 flex flex-wrap items-center justify-between text-xs font-medium text-slate-700 gap-2 border border-slate-200/60">
            <div className="flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-indigo-600" />
              {isEmployeeEditor && isEditMode ? (
                <input
                  type="text"
                  value={brochureData.phone}
                  onChange={(e) => setBrochureData({ ...brochureData, phone: e.target.value })}
                  placeholder="Phone"
                  className="border border-amber-400 px-1 py-0.5 rounded text-xs bg-white"
                />
              ) : (
                <span className="font-bold">{brochureData.phone}</span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-indigo-600" />
              {isEmployeeEditor && isEditMode ? (
                <input
                  type="text"
                  value={brochureData.email}
                  onChange={(e) => setBrochureData({ ...brochureData, email: e.target.value })}
                  placeholder="Email"
                  className="border border-amber-400 px-1 py-0.5 rounded text-xs bg-white"
                />
              ) : (
                <span>{brochureData.email || 'info@wingico.com'}</span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-indigo-600" />
              <span className="font-bold">{brochureData.website || 'wingico.com'}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-indigo-600" />
              {isEmployeeEditor && isEditMode ? (
                <input
                  type="text"
                  value={brochureData.location}
                  onChange={(e) => setBrochureData({ ...brochureData, location: e.target.value })}
                  placeholder="Location"
                  className="border border-amber-400 px-1 py-0.5 rounded text-xs bg-white"
                />
              ) : (
                <span>{brochureData.location}</span>
              )}
            </div>
          </div>
        </div>

        {/* Menu Title Banner */}
        <div className="bg-indigo-950 text-white rounded-2xl p-5 text-center space-y-1 shadow-md">
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
            {langVersion === 'en' && 'COMMERCIAL SANITATION & GREASE TRAP SERVICES MENU'}
            {langVersion === 'ar' && 'قائمة خدمات تنظيف مصايد الدهون والسلامة البيئية'}
            {langVersion === 'bilingual' && (
              <>
                <span>COMMERCIAL SANITATION & GREASE TRAP SERVICES</span>
                <span className="block text-lg font-bold text-indigo-200 mt-1 font-sans">
                  قائمة خدمات تنظيف مصايد الدهون والسلامة البيئية
                </span>
              </>
            )}
          </h1>
          <p className="text-xs text-indigo-200 font-mono">
            Professional Equipment • Municipality Compliance • Certified Technicians • Direct Hotline: {brochureData.phone}
          </p>
        </div>

        {/* Service Menu Items Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {brochureData.services.map((item, index) => (
            <div
              key={item.id || index}
              className="bg-slate-50/80 border border-slate-200 rounded-2xl p-4 flex flex-col justify-between space-y-4 hover:border-indigo-300 transition shadow-xs relative group"
            >
              {/* Delete Button in Edit Mode */}
              {isEmployeeEditor && isEditMode && (
                <button
                  type="button"
                  onClick={() => handleRemoveServiceItem(index)}
                  className="absolute top-2 right-2 z-10 p-1.5 bg-rose-600 text-white rounded-lg opacity-80 hover:opacity-100 transition shadow-md cursor-pointer"
                  title="Remove this service item"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}

              {/* Item Header + Sketch Image */}
              <div className="space-y-3">
                {/* Sketch Image */}
                <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-white aspect-4/3 max-h-48">
                  {item.sketchUrl ? (
                    <img
                      src={item.sketchUrl}
                      alt={item.titleEn}
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-slate-100 text-slate-400 text-xs">
                      No Photo / Sketch
                    </div>
                  )}
                  <div className="absolute top-2 right-2 bg-indigo-900/90 text-white text-[10px] font-extrabold font-mono px-2 py-0.5 rounded-md shadow-xs">
                    {langVersion === 'ar' ? item.badgeAr : item.badgeEn}
                  </div>
                  <div className="absolute bottom-2 left-2 bg-slate-900/80 text-white text-[10px] font-mono px-2 py-0.5 rounded-md">
                    CODE: {item.code}
                  </div>
                </div>

                {/* Service Title */}
                {isEmployeeEditor && isEditMode ? (
                  <div className="space-y-1">
                    <input
                      type="text"
                      value={item.titleEn}
                      onChange={(e) => handleUpdateServiceItem(index, 'titleEn', e.target.value)}
                      placeholder="Title EN"
                      className="text-xs font-bold border border-amber-400 p-1 rounded w-full bg-white"
                    />
                    <input
                      type="text"
                      value={item.titleAr}
                      onChange={(e) => handleUpdateServiceItem(index, 'titleAr', e.target.value)}
                      placeholder="العنوان بالعربي"
                      className="text-xs font-bold border border-amber-400 p-1 rounded w-full bg-white"
                      dir="rtl"
                    />
                  </div>
                ) : (
                  <div>
                    {(langVersion === 'en' || langVersion === 'bilingual') && (
                      <h3 className="text-sm font-extrabold text-slate-900">
                        {item.titleEn}
                      </h3>
                    )}
                    {(langVersion === 'ar' || langVersion === 'bilingual') && (
                      <h3 className="text-sm font-bold text-indigo-950 font-sans mt-0.5" dir="rtl">
                        {item.titleAr}
                      </h3>
                    )}
                  </div>
                )}

                {/* Service Description */}
                {isEmployeeEditor && isEditMode ? (
                  <div className="space-y-1">
                    <textarea
                      rows={2}
                      value={item.descEn}
                      onChange={(e) => handleUpdateServiceItem(index, 'descEn', e.target.value)}
                      placeholder="Description EN"
                      className="text-xs border border-amber-400 p-1 rounded w-full bg-white"
                    />
                    <textarea
                      rows={2}
                      value={item.descAr}
                      onChange={(e) => handleUpdateServiceItem(index, 'descAr', e.target.value)}
                      placeholder="الوصف بالعربي"
                      className="text-xs border border-amber-400 p-1 rounded w-full bg-white"
                      dir="rtl"
                    />
                  </div>
                ) : (
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {(langVersion === 'en' || langVersion === 'bilingual') && item.descEn}
                    {langVersion === 'bilingual' && <span className="block my-1 border-t border-slate-200/60" />}
                    {(langVersion === 'ar' || langVersion === 'bilingual') && (
                      <span className="block text-slate-700 font-sans" dir="rtl">
                        {item.descAr}
                      </span>
                    )}
                  </p>
                )}

                {/* Feature Checklist */}
                <div className="space-y-1 pt-1 border-t border-slate-200/80 text-[11px] font-medium text-slate-700">
                  {(langVersion === 'en' || langVersion === 'bilingual') && (
                    <ul className="space-y-1">
                      {item.featuresEn.map((feat, fIdx) => (
                        <li key={fIdx} className="flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {langVersion === 'bilingual' && <div className="my-1 border-t border-slate-200/40" />}
                  {(langVersion === 'ar' || langVersion === 'bilingual') && (
                    <ul className="space-y-1 font-sans" dir="rtl">
                      {item.featuresAr.map((feat, fIdx) => (
                        <li key={fIdx} className="flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {/* Price / Rate Footer */}
              <div className="pt-3 border-t border-slate-200 flex items-center justify-between text-xs">
                <span className="text-slate-500 font-mono text-[11px]">Pricing Rate:</span>
                {isEmployeeEditor && isEditMode ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={item.priceEn}
                      onChange={(e) => handleUpdateServiceItem(index, 'priceEn', e.target.value)}
                      placeholder="e.g. 60 AED"
                      className="border border-amber-400 px-1 py-0.5 rounded text-xs w-24 bg-white"
                    />
                    <input
                      type="text"
                      value={item.priceAr}
                      onChange={(e) => handleUpdateServiceItem(index, 'priceAr', e.target.value)}
                      placeholder="مثال: 60 درهم"
                      className="border border-amber-400 px-1 py-0.5 rounded text-xs w-24 bg-white"
                      dir="rtl"
                    />
                  </div>
                ) : (
                  <span className="font-extrabold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg">
                    {langVersion === 'ar' ? item.priceAr : item.priceEn}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Add New Service Button in Edit Mode */}
        {isEmployeeEditor && isEditMode && (
          <div className="pt-2">
            <button
              type="button"
              onClick={handleAddServiceItem}
              className="w-full py-3 border-2 border-dashed border-indigo-300 hover:border-indigo-500 bg-indigo-50/50 hover:bg-indigo-50 text-indigo-700 rounded-2xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add New Service to Menu</span>
            </button>
          </div>
        )}

        {/* Bottom Guarantee & Official Footer */}
        <div className="border-t-2 border-slate-200 pt-6 space-y-3 text-center text-xs text-slate-500">
          <div className="flex flex-wrap items-center justify-center gap-6 text-slate-700 font-semibold">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Commercial Sanitation Specialists</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-500" />
              <span>Professional Waste Removal Equipment</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-indigo-600" />
              <span>Prompt On-Demand Service</span>
            </div>
          </div>

          <p className="text-[11px] font-mono text-slate-400">
            For custom commercial kitchen maintenance agreements, multi-branch packages, or immediate service dispatch, please contact our desk at {brochureData.phone}, email {brochureData.email || 'info@wingico.com'}, or visit {brochureData.website || 'wingico.com'}.
          </p>
        </div>
      </div>
    </div>
  );
};

export default ServiceMenuExporter;
