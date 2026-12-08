import React, { useState, useEffect, useRef } from 'react';
import { encodeCanvasOptimized } from '../utils/imageUtils';
import { isAppOnlineNow } from '../utils/networkConnectivity';
import { 
  Plus, 
  Search, 
  Trash2, 
  Eye, 
  Download, 
  AlertCircle, 
  Calendar, 
  DollarSign, 
  X, 
  ChevronRight, 
  ChevronDown, 
  Check, 
  Loader2, 
  Camera, 
  UploadCloud, 
  FileText, 
  Building2, 
  Tag, 
  ShoppingCart, 
  Layers, 
  User, 
  ArrowLeft,
  Briefcase,
  AlertTriangle,
  Zap,
  ZapOff,
  Target,
  RotateCw,
  CameraOff,
  Boxes,
  Package,
  Clock,
  Minus,
  Edit2,
  ShieldAlert,
  PackagePlus,
  PackageCheck,
  PackageX,
  CheckCircle2,
  ListFilter,
  Edit3,
  Lock,
  Sparkles,
  History
} from 'lucide-react';
import { db, OperationType, handleFirestoreError, collection, onSnapshot, addDoc, doc, deleteDoc, updateDoc } from '../firebase';
import { useLanguage } from '../utils/LanguageContext';
import { ConsumableExpense, UserProfile, InventoryItem } from '../types';
import { getQueuedConsumables, saveQueuedConsumables } from '../utils/OfflineSync';
import { canViewFinancials } from '../utils/roleUtils';
import PasscodeVerificationModal from './PasscodeVerificationModal';
import { logPasscodeAction } from '../utils/passcodeAuditLogger';
import { requestPasswordDeletion } from '../utils/passwordConfirmService';
import { showAppToast } from '../utils/appToast';
import { buildApiUrl } from '../utils/pushNotifications';

interface ConsumablesViewProps {
  currentUser: UserProfile;
  hasExtraAccess?: boolean;
  canExportReports?: boolean;
}

const CATEGORIES = [
  'Cleaning Supplies',
  'PPE & Safety',
  'Equipment Maintenance',
  'Fuel',
  'Vehicle Care',
  'Office Supplies',
  'Others'
] as const;

// Upgraded high-resolution image compression (maxDim: 2560px, quality: 0.90) for razor-sharp invoice legibility
const compressImage = (base64Str: string, maxDim = 2560, quality = 0.90): Promise<string> => {
  return new Promise((resolve) => {
    if (!base64Str || !base64Str.startsWith('data:image/')) {
      resolve(base64Str);
      return;
    }
    
    const img = document.createElement('img');
    img.onload = () => {
      let width = img.width;
      let height = img.height;
      
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);
        resolve(encodeCanvasOptimized(canvas, quality));
      } else {
        resolve(base64Str);
      }
    };
    img.onerror = () => {
      resolve(base64Str);
    };
    img.src = base64Str;
  });
};

const getDataUrlMimeType = (dataUrl: string, fallback = 'image/jpeg'): string => {
  const match = dataUrl.match(/^data:([^;,]+)/i);
  return match?.[1]?.trim().toLowerCase() || fallback;
};

const compressForFirestoreStorage = async (base64Str: string): Promise<string> => {
  if (!base64Str || !base64Str.startsWith('data:image/')) return base64Str;
  let result = await compressImage(base64Str, 1600, 0.84);
  if (result.length > 650_000) {
    result = await compressImage(base64Str, 1200, 0.72);
  }
  if (result.length > 650_000) {
    result = await compressImage(base64Str, 960, 0.62);
  }
  return result;
};

const compressForAiAnalysis = async (base64Str: string): Promise<string> => {
  if (!base64Str || !base64Str.startsWith('data:image/')) return base64Str;
  let result = await compressImage(base64Str, 2048, 0.86);
  if (result.length > 2_600_000) {
    result = await compressImage(base64Str, 1400, 0.76);
  }
  if (result.length > 2_600_000) {
    result = await compressImage(base64Str, 1024, 0.68);
  }
  return result;
};

const DEFAULT_INVENTORY_SEED: Omit<InventoryItem, 'id'>[] = [
  {
    name: 'Heavy Duty Plastic Trash Bags (100L)',
    arabicName: 'أكياس نفايات بلاستيكية عالية التحمل (100 لتر)',
    category: 'Cleaning Supplies',
    quantity: 350,
    unit: 'pcs',
    estimatedLifespan: '~25 days (approx. 30 cleanings)',
    minThreshold: 100,
    lastRestocked: '2026-07-20',
    notes: 'Used for grease trap waste disposal & solid debris collection.'
  },
  {
    name: 'Nitrile Safety Protective Gloves',
    arabicName: 'قفازات نيتريل واقية للسلامة والعمليات',
    category: 'PPE & Safety',
    quantity: 120,
    unit: 'pairs',
    estimatedLifespan: '~15 days (approx. 18 jobs)',
    minThreshold: 40,
    lastRestocked: '2026-07-18',
    notes: 'Heavy duty chemical & biological hand protection.'
  },
  {
    name: 'High-Concentration Disinfectant Chlorine',
    arabicName: 'مطهر وكلور معقم عالي التركيز',
    category: 'Cleaning Supplies',
    quantity: 25,
    unit: 'Liters',
    estimatedLifespan: '~20 days (approx. 22 cleans)',
    minThreshold: 8,
    lastRestocked: '2026-07-15',
    notes: 'Used for GTC chamber disinfection after suction.'
  },
  {
    name: 'Industrial Microfiber Towels',
    arabicName: 'مناشف ميكروفايبر صناعية عالية الامتصاص',
    category: 'Cleaning Supplies',
    quantity: 85,
    unit: 'pcs',
    estimatedLifespan: '~40 days',
    minThreshold: 20,
    lastRestocked: '2026-07-10',
    notes: 'Reusable heavy absorbent cloths for truck and tank wiping.'
  },
  {
    name: 'Vacuum Pump Lubricant & Synthetic Oil',
    arabicName: 'شحم وزيت معالج لمضخات الشفط الهيدروليكية',
    category: 'Equipment Maintenance',
    quantity: 12,
    unit: 'Cans',
    estimatedLifespan: '~50 days',
    minThreshold: 3,
    lastRestocked: '2026-07-05',
    notes: 'Keeps suction tanker pumps running smoothly without overheating.'
  },
  {
    name: 'Suction Hose Heavy Duty Clamps (3-inch)',
    arabicName: 'مرابط خراطيم الشفط الفولاذية (3 بوصة)',
    category: 'Equipment Maintenance',
    quantity: 14,
    unit: 'pcs',
    estimatedLifespan: '~60 days',
    minThreshold: 5,
    lastRestocked: '2026-06-28',
    notes: 'Replacement clamps for suction truck pipes.'
  },
  {
    name: 'N95 Respirator Masks & Replacement Filters',
    arabicName: 'أقنعة N95 وفلاتر تنفس للحماية من الغازات',
    category: 'PPE & Safety',
    quantity: 45,
    unit: 'pcs',
    estimatedLifespan: '~30 days',
    minThreshold: 15,
    lastRestocked: '2026-07-12',
    notes: 'Mandatory PPE for technicians operating around septic chambers.'
  }
];

export default function ConsumablesView({ currentUser, hasExtraAccess = false, canExportReports = false }: ConsumablesViewProps) {
  const { language, t, isRtl } = useLanguage();
  
  // View Active Tab ('inventory' | 'purchases' | 'invoice_history')
  const [activeTab, setActiveTab] = useState<'inventory' | 'purchases' | 'invoice_history'>('inventory');

  // Passcode Security & Audit State for Edit, Delete & Download
  const [passcodeModalOpen, setPasscodeModalOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<{
    type: 'edit' | 'delete' | 'download';
    expense: ConsumableExpense;
    updatedData?: Partial<ConsumableExpense>;
  } | null>(null);

  // Edit Invoice Modal State
  const [editingExpense, setEditingExpense] = useState<ConsumableExpense | null>(null);
  const [editProductName, setEditProductName] = useState('');
  const [editVendor, setEditVendor] = useState('');
  const [editTRN, setEditTRN] = useState('');
  const [editCategory, setEditCategory] = useState<typeof CATEGORIES[number]>('Cleaning Supplies');
  const [editQuantity, setEditQuantity] = useState(1);
  const [editPrice, setEditPrice] = useState(0);
  const [editTotalAmount, setEditTotalAmount] = useState(0);
  const [editVatAmount, setEditVatAmount] = useState<number>(0);
  const [editTotalPrice, setEditTotalPrice] = useState<number>(0);
  const [editPurchaseDate, setEditPurchaseDate] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editInvoiceFile, setEditInvoiceFile] = useState<string | null>(null);
  const [editInvoiceFileName, setEditInvoiceFileName] = useState('');
  const [editInvoiceFileType, setEditInvoiceFileType] = useState('');

  // Registered Invoice History Archive Filters & Search
  const [historySearch, setHistorySearch] = useState('');
  const [historyCategoryFilter, setHistoryCategoryFilter] = useState('all');
  const [historySortOrder, setHistorySortOrder] = useState<'newest' | 'oldest' | 'amount_desc' | 'amount_asc'>('newest');

  // Native Camera Ref for Full HD/4K Sensor Capture
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const editNativeCameraInputRef = useRef<HTMLInputElement | null>(null);

  // Database states
  const [expenses, setExpenses] = useState<ConsumableExpense[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<ConsumableExpense[]>([]);

  // Inventory Database State
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [inventoryLoading, setInventoryLoading] = useState(true);

  // Inventory Filters
  const [inventorySearch, setInventorySearch] = useState('');
  const [inventoryCategoryFilter, setInventoryCategoryFilter] = useState('all');
  const [inventoryStatusFilter, setInventoryStatusFilter] = useState<'all' | 'low' | 'good'>('all');

  // Inventory Modals & Actions
  const [showAddInventoryModal, setShowAddInventoryModal] = useState(false);
  const [editingInventoryItem, setEditingInventoryItem] = useState<InventoryItem | null>(null);
  const [stockAdjustItem, setStockAdjustItem] = useState<InventoryItem | null>(null);
  const [stockAdjustType, setStockAdjustType] = useState<'add' | 'deduct'>('deduct');
  const [stockAdjustAmount, setStockAdjustAmount] = useState<number>(1);
  const [stockAdjustReason, setStockAdjustReason] = useState<string>('');

  // Inventory Form Fields
  const [newItemName, setNewItemName] = useState('');
  const [newItemArabicName, setNewItemArabicName] = useState('');
  const [newItemCategory, setNewItemCategory] = useState<typeof CATEGORIES[number]>('Cleaning Supplies');
  const [newItemQuantity, setNewItemQuantity] = useState<number>(100);
  const [newItemUnit, setNewItemUnit] = useState<string>('pcs');
  const [newItemLifespan, setNewItemLifespan] = useState<string>('~30 days');
  const [newItemMinThreshold, setNewItemMinThreshold] = useState<number>(20);
  const [newItemNotes, setNewItemNotes] = useState<string>('');

  // Load offline queue smartly on event and fallback interval
  useEffect(() => {
    const updateQueue = () => {
      const fresh = getQueuedConsumables();
      setOfflineQueue(prev => {
        if (prev.length === fresh.length && JSON.stringify(prev) === JSON.stringify(fresh)) {
          return prev;
        }
        return fresh;
      });
    };
    updateQueue();
    const interval = setInterval(updateQueue, 8000);
    window.addEventListener('wingi_queue_updated', updateQueue);
    return () => {
      clearInterval(interval);
      window.removeEventListener('wingi_queue_updated', updateQueue);
    };
  }, []);

  // Form states
  const [showForm, setShowForm] = useState(false);
  const [productName, setProductName] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [price, setPrice] = useState(0);
  const [totalAmount, setTotalAmount] = useState<number>(0);
  const [vatAmount, setVatAmount] = useState<number>(0);
  const [totalPrice, setTotalPrice] = useState<number>(0);
  const [vendor, setVendor] = useState('');
  const [category, setCategory] = useState<typeof CATEGORIES[number]>('Cleaning Supplies');
  const [purchaseDate, setPurchaseDate] = useState(() => {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  });
  const [invoiceFile, setInvoiceFile] = useState<string | null>(null);
  const [invoiceFileName, setInvoiceFileName] = useState('');
  const [invoiceFileType, setInvoiceFileType] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [vendorTaxNumber, setVendorTaxNumber] = useState('');
  const [isAiAnalyzing, setIsAiAnalyzing] = useState(false);
  const [aiAnalysisStatus, setAiAnalysisStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Camera states
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [availableCameras, setAvailableCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isTorchAvailable, setIsTorchAvailable] = useState(false);
  const [isTorchOn, setIsTorchOn] = useState(false);
  const [flashMode, setFlashMode] = useState<'always' | 'off'>('off');
  const [isFocusing, setIsFocusing] = useState(false);
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number } | null>(null);
  const [showVisualFlash, setShowVisualFlash] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraContainerRef = useRef<HTMLDivElement | null>(null);

  // Filter states
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>('all'); // e.g. "2026-06"

  // Lightbox / Modal states
  const [activeInvoice, setActiveInvoice] = useState<{
    file: string;
    name: string;
    type: string;
    product: string;
  } | null>(null);

  // Fetch expenses from Firestore on load
  useEffect(() => {
    const path = 'consumables';
    const unsub = onSnapshot(
      collection(db, path),
      (snapshot) => {
        const loaded: ConsumableExpense[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as ConsumableExpense;
          const isMissingVat = typeof data.vatAmount !== 'number' || typeof data.totalPrice !== 'number';
          const gross = typeof data.totalPrice === 'number' ? data.totalPrice : (typeof data.totalAmount === 'number' ? data.totalAmount : 0);
          const vat = typeof data.vatAmount === 'number' ? data.vatAmount : parseFloat((gross * (5 / 105)).toFixed(2));
          const net = typeof data.vatAmount === 'number' && typeof data.totalPrice === 'number' ? data.totalAmount : parseFloat((gross - vat).toFixed(2));
          const netPrice = typeof data.vatAmount === 'number' && typeof data.totalPrice === 'number' ? data.price : (data.quantity ? parseFloat((net / data.quantity).toFixed(2)) : net);

          if (isMissingVat && docSnap.id) {
            updateDoc(doc(db, 'consumables', docSnap.id), {
              price: netPrice,
              totalAmount: net,
              vatAmount: vat,
              totalPrice: gross
            }).catch(e => console.warn('Background VAT normalization error:', e));
          }

          loaded.push({
            id: docSnap.id,
            ...data,
            price: netPrice,
            totalAmount: net,
            vatAmount: vat,
            totalPrice: gross
          } as ConsumableExpense);
        });
        // Sort by purchaseDate descending, then createdAt descending
        loaded.sort((a, b) => {
          const dateCompare = b.purchaseDate.localeCompare(a.purchaseDate);
          if (dateCompare !== 0) return dateCompare;
          return (b.createdAt || '').localeCompare(a.createdAt || '');
        });
        setExpenses(loaded);
        setLoading(false);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, path);
        setLoading(false);
      }
    );

    return () => unsub();
  }, []);

  // Fetch Job Inventory from Firestore (Auto-populated from logged purchase invoices)
  useEffect(() => {
    const path = 'job_inventory';
    const unsub = onSnapshot(
      collection(db, path),
      (snapshot) => {
        const loaded: InventoryItem[] = [];
        snapshot.forEach((doc) => {
          loaded.push({
            id: doc.id,
            ...doc.data()
          } as InventoryItem);
        });
        loaded.sort((a, b) => a.name.localeCompare(b.name));
        setInventoryItems(loaded);
        setInventoryLoading(false);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, path);
        setInventoryLoading(false);
      }
    );

    return () => unsub();
  }, []);

  // Inventory Save & Update Handlers
  const handleSaveInventoryItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemName.trim()) return;

    try {
      if (editingInventoryItem && editingInventoryItem.id) {
        await updateDoc(doc(db, 'job_inventory', editingInventoryItem.id), {
          name: newItemName.trim(),
          arabicName: newItemArabicName.trim(),
          category: newItemCategory,
          quantity: Number(newItemQuantity),
          unit: newItemUnit.trim() || 'pcs',
          estimatedLifespan: newItemLifespan.trim() || '~30 days',
          minThreshold: Number(newItemMinThreshold),
          notes: newItemNotes.trim(),
          updatedBy: currentUser.name,
          lastRestocked: new Date().toISOString().split('T')[0]
        });
      } else {
        await addDoc(collection(db, 'job_inventory'), {
          name: newItemName.trim(),
          arabicName: newItemArabicName.trim(),
          category: newItemCategory,
          quantity: Number(newItemQuantity),
          unit: newItemUnit.trim() || 'pcs',
          estimatedLifespan: newItemLifespan.trim() || '~30 days',
          minThreshold: Number(newItemMinThreshold),
          notes: newItemNotes.trim(),
          updatedBy: currentUser.name,
          lastRestocked: new Date().toISOString().split('T')[0],
          createdAt: new Date().toISOString()
        });
      }

      setShowAddInventoryModal(false);
      setEditingInventoryItem(null);
      resetInventoryForm();
    } catch (err) {
      console.error('Error saving inventory item:', err);
    }
  };

  const handleEditInventoryItem = (item: InventoryItem) => {
    setEditingInventoryItem(item);
    setNewItemName(item.name || '');
    setNewItemArabicName(item.arabicName || '');
    setNewItemCategory((item.category as any) || 'Cleaning Supplies');
    setNewItemQuantity(item.quantity || 0);
    setNewItemUnit(item.unit || 'pcs');
    setNewItemLifespan(item.estimatedLifespan || '~30 days');
    setNewItemMinThreshold(item.minThreshold || 10);
    setNewItemNotes(item.notes || '');
    setShowAddInventoryModal(true);
  };

  const resetInventoryForm = () => {
    setNewItemName('');
    setNewItemArabicName('');
    setNewItemCategory('Cleaning Supplies');
    setNewItemQuantity(100);
    setNewItemUnit('pcs');
    setNewItemLifespan('~30 days');
    setNewItemMinThreshold(20);
    setNewItemNotes('');
  };

  const handleConfirmStockAdjust = async () => {
    if (!stockAdjustItem || !stockAdjustItem.id || stockAdjustAmount <= 0) return;

    const currentQty = stockAdjustItem.quantity || 0;
    const change = stockAdjustType === 'add' ? stockAdjustAmount : -stockAdjustAmount;
    const newQty = Math.max(0, currentQty + change);

    try {
      await updateDoc(doc(db, 'job_inventory', stockAdjustItem.id), {
        quantity: newQty,
        updatedBy: `${currentUser.name} (${stockAdjustType === 'add' ? 'Restock' : 'Recorded Usage'})`,
        lastRestocked: stockAdjustType === 'add' ? new Date().toISOString().split('T')[0] : (stockAdjustItem.lastRestocked || new Date().toISOString().split('T')[0])
      });

      setStockAdjustItem(null);
      setStockAdjustAmount(1);
      setStockAdjustReason('');
    } catch (err) {
      console.error('Failed to update stock quantity:', err);
    }
  };

  const handleDeleteInventoryItem = async (itemId?: string) => {
    if (!itemId) return;
    const item = inventoryItems.find((i) => i.id === itemId);
    const confirmed = await requestPasswordDeletion({
      currentUser,
      actionType: 'INVENTORY_DELETE',
      entityType: 'job_inventory',
      entityId: itemId,
      entityLabel: item?.name || itemId,
      changeSummary: `Deleted job stock inventory item "${item?.name || itemId}"`,
      beforeSnapshot: item || { id: itemId }
    });
    if (!confirmed) return;

    try {
      setInventoryItems((prev) => prev.filter((it) => it.id !== itemId));
      await deleteDoc(doc(db, 'job_inventory', itemId));
    } catch (err) {
      console.error('Failed to delete inventory item:', err);
      handleFirestoreError(err, OperationType.DELETE, `job_inventory/${itemId}`);
    }
  };

  const handleClearAllInventory = async () => {
    if (inventoryItems.length === 0) return;
    const itemsToDelete = [...inventoryItems];
    const confirmed = await requestPasswordDeletion({
      currentUser,
      actionType: 'INVENTORY_DELETE',
      entityType: 'job_inventory',
      entityId: 'clear_all_inventory',
      entityLabel: `All Job Inventory Items (${itemsToDelete.length})`,
      changeSummary: `Cleared all ${itemsToDelete.length} inventory items from job stock`,
      beforeSnapshot: itemsToDelete.map(i => ({ id: i.id, name: i.name, quantity: i.quantity }))
    });
    if (!confirmed) return;

    try {
      setInventoryItems([]);
      const deletePromises = itemsToDelete.map((item) => deleteDoc(doc(db, 'job_inventory', item.id)));
      await Promise.all(deletePromises);
    } catch (err) {
      console.error('Failed to clear inventory items:', err);
      handleFirestoreError(err, OperationType.DELETE, 'job_inventory');
    }
  };

  // Stop camera stream on unmount
  useEffect(() => {
    return () => {
      if (cameraStream) {
        cameraStream.getTracks().forEach((track) => track.stop());
      }
    };
  }, [cameraStream]);

  // AI powered invoice data extraction via Gemini API
  const runAiAnalysis = async (fileBase64: string, mimeTypeHint?: string) => {
    if (!fileBase64) return;
    setIsAiAnalyzing(true);
    setAiAnalysisStatus(null);
    setFormError(null);
    try {
      const safePayload =
        fileBase64.startsWith('data:image/') && fileBase64.length > 2_600_000
          ? await compressForAiAnalysis(fileBase64)
          : fileBase64;
      const safeMime =
        mimeTypeHint ||
        (safePayload.startsWith('data:') ? getDataUrlMimeType(safePayload, 'image/jpeg') : undefined);

      const response = await fetch(buildApiUrl('/api/gemini/analyze-invoice'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          image: safePayload,
          ...(safeMime ? { mimeType: safeMime } : {})
        })
      });

      const rawText = await response.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch (_) {
        data = null;
      }

      if (!data) {
        if (response.status === 413) {
          throw new Error(
            language === 'ar'
              ? 'حجم صورة الفاتورة كبير جداً للتحليل السحابي. يرجى تصغير الصورة أو إعادة المحاولة.'
              : 'Invoice image is too large for server upload (HTTP 413). Please try a smaller photo.'
          );
        }
        if (response.status === 404) {
          throw new Error(
            language === 'ar'
              ? 'خدمة تحليل الفواتير (/api/gemini/analyze-invoice) غير متاحة على هذا النطاق بعد (HTTP 404).'
              : 'Invoice AI endpoint (/api/gemini/analyze-invoice) is not reachable on this host (HTTP 404).'
          );
        }
        throw new Error(
          language === 'ar'
            ? `استجابة غير متوقعة من خدمة تحليل الفاتورة (HTTP ${response.status}).`
            : `Invoice AI analysis service returned an unexpected response (HTTP ${response.status}).`
        );
      }

      if (!response.ok || !data.success || !data.details) {
        throw new Error(
          data?.error ||
            (language === 'ar'
              ? 'لم يتمكن الذكاء الاصطناعي من قراءة بيانات الفاتورة تلقائياً.'
              : 'Could not extract invoice details automatically.')
        );
      }

      const d = data.details;
      const toNum = (val: unknown): number | null => {
        if (typeof val === 'number' && Number.isFinite(val)) return val;
        if (typeof val === 'string') {
          const parsed = parseFloat(val.replace(/[^0-9.-]/g, ''));
          if (Number.isFinite(parsed)) return parsed;
        }
        return null;
      };

      let fieldsPopulated = 0;

      if (typeof d.productName === 'string' && d.productName.trim()) {
        setProductName(d.productName.trim());
        fieldsPopulated++;
      }
      if (typeof d.vendor === 'string' && d.vendor.trim()) {
        setVendor(d.vendor.trim());
        fieldsPopulated++;
      }
      if (typeof d.vendorTaxNumber === 'string') {
        const cleanTrn = d.vendorTaxNumber.replace(/\D/g, '').slice(0, 15);
        if (cleanTrn) {
          setVendorTaxNumber(cleanTrn);
          fieldsPopulated++;
        }
      }

      const parsedQty = toNum(d.quantity);
      const extractedQty = parsedQty !== null && parsedQty > 0 ? parseFloat(parsedQty.toFixed(3)) : 1;
      setQuantity(extractedQty);

      const parsedPrice = toNum(d.price);
      const parsedSubtotal = toNum(d.totalAmount);
      const parsedVat = toNum(d.vatAmount);
      const parsedTotalInc = toNum(d.totalPrice);

      let subtotal = parsedSubtotal !== null && parsedSubtotal >= 0 ? parseFloat(parsedSubtotal.toFixed(2)) : 0;
      let vat = parsedVat !== null && parsedVat >= 0 ? parseFloat(parsedVat.toFixed(2)) : 0;
      let totalInc = parsedTotalInc !== null && parsedTotalInc >= 0 ? parseFloat(parsedTotalInc.toFixed(2)) : 0;
      let extractedPrice = parsedPrice !== null && parsedPrice >= 0 ? parseFloat(parsedPrice.toFixed(2)) : 0;

      if (subtotal === 0 && totalInc > 0) {
        subtotal = Math.max(0, parseFloat((totalInc - vat).toFixed(2)));
      }
      if (subtotal === 0 && extractedPrice > 0) {
        subtotal = parseFloat((extractedPrice * extractedQty).toFixed(2));
      }
      if (extractedPrice === 0 && subtotal > 0) {
        extractedPrice = parseFloat((subtotal / extractedQty).toFixed(2));
      }
      if (vat === 0 && totalInc > subtotal) {
        vat = parseFloat((totalInc - subtotal).toFixed(2));
      }
      if (totalInc === 0 && subtotal > 0) {
        totalInc = parseFloat((subtotal + vat).toFixed(2));
      }

      setPrice(extractedPrice);
      setTotalAmount(subtotal);
      setVatAmount(vat);
      setTotalPrice(totalInc);
      if (subtotal > 0 || totalInc > 0 || extractedPrice > 0) {
        fieldsPopulated++;
      }

      if (typeof d.category === 'string') {
        const matchedCat = CATEGORIES.find((c) => c.toLowerCase() === d.category.trim().toLowerCase());
        if (matchedCat) {
          setCategory(matchedCat);
        }
      }

      if (typeof d.purchaseDate === 'string' && d.purchaseDate.trim()) {
        let cleanDate = d.purchaseDate.trim();
        const dmy = cleanDate.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
        if (dmy) {
          cleanDate = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
        } else if (/^\d{4}-\d{2}-\d{2}T/.test(cleanDate)) {
          cleanDate = cleanDate.slice(0, 10);
        }
        if (/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
          setPurchaseDate(cleanDate);
          fieldsPopulated++;
        }
      }

      if (fieldsPopulated > 0) {
        const successMsg =
          language === 'ar'
            ? 'تمت قراءة الفاتورة وتعبئة الحقول تلقائياً بنجاح.'
            : 'Invoice scanned and form fields auto-filled!';
        setAiAnalysisStatus({ type: 'success', message: successMsg });
        showAppToast(successMsg, 'success');
      } else {
        const warnMsg =
          language === 'ar'
            ? 'لم يتم العثور على بيانات واضحة في الفاتورة، يرجى الإدخال يدوياً أو التقاط صورة أوضح.'
            : 'No readable invoice fields detected. Please enter details manually or upload a clearer photo.';
        setAiAnalysisStatus({ type: 'error', message: warnMsg });
        showAppToast(warnMsg, 'warning');
      }
    } catch (err: any) {
      console.error("AI receipt extraction failed:", err);
      const errMsg =
        err?.message ||
        (language === 'ar'
          ? 'فشل تحليل الفاتورة بالذكاء الاصطناعي. يمكنك تعبئة الحقول يدوياً أو إعادة المحاولة.'
          : 'Failed to analyze invoice automatically. Please retry or fill fields manually.');
      setAiAnalysisStatus({ type: 'error', message: errMsg });
      showAppToast(errMsg, 'warning');
    } finally {
      setIsAiAnalyzing(false);
    }
  };

  // Start Camera
  const startCamera = async () => {
    setCameraError(null);
    setIsCameraActive(true);
    setIsTorchOn(false);
    setIsTorchAvailable(false);
    setFocusPoint(null);
    setIsFocusing(false);
    
    try {
      // Enumerate available video input devices
      let videoDevices: MediaDeviceInfo[] = [];
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        videoDevices = devices.filter(d => d.kind === 'videoinput');
        setAvailableCameras(videoDevices);
      } catch (e) {
        console.warn("Failed to enumerate devices initially:", e);
      }

      // Ultra-HD Camera Constraints for Crisp Macro Text & Receipt Numbers
      const constraints: any = {
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 3840, min: 1920 },
          height: { ideal: 2160, min: 1080 },
          focusMode: { ideal: 'continuous' }
        },
        audio: false
      };

      // If we have a selected camera and it still exists, use it
      if (selectedCameraId && videoDevices.some(d => d.deviceId === selectedCameraId)) {
        constraints.video = {
          deviceId: { exact: selectedCameraId },
          width: { ideal: 3840, min: 1920 },
          height: { ideal: 2160, min: 1080 },
          focusMode: { ideal: 'continuous' }
        };
      }

      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch (e) {
        // Fallback constraint if 4K is not supported by device, fall back to Full HD/720p
        const fallbackConstraints: any = {
          video: { 
            facingMode: 'environment',
            width: { ideal: 1920, min: 1280 },
            height: { ideal: 1080, min: 720 }
          },
          audio: false
        };
        if (selectedCameraId && videoDevices.some(d => d.deviceId === selectedCameraId)) {
          fallbackConstraints.video = { deviceId: { exact: selectedCameraId } };
        }
        stream = await navigator.mediaDevices.getUserMedia(fallbackConstraints);
      }

      setCameraStream(stream);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(e => console.error("Error playing video:", e));
      }

      // Check capabilities and store active device ID
      const track = stream.getVideoTracks()[0];
      if (track) {
        if (typeof track.getSettings === 'function') {
          const settings = track.getSettings();
          if (settings.deviceId && !selectedCameraId) {
            setSelectedCameraId(settings.deviceId);
          }
        }
        
        if (typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities() as any;
          if (caps.torch) {
            setIsTorchAvailable(true);
          }
        }
      }

      // Re-enumerate to get labeled camera names now that permission is granted
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const updatedVideoDevices = devices.filter(d => d.kind === 'videoinput');
        setAvailableCameras(updatedVideoDevices);
      } catch (e) {
        console.warn("Failed to re-enumerate devices:", e);
      }

    } catch (err) {
      console.error("Camera access failed:", err);
      setCameraError(language === 'ar' ? 'عذراً، لم نتمكن من الوصول للكاميرا. تأكد من منح الأذونات اللازمة.' : 'Unable to access device camera. Please check permissions.');
      setIsCameraActive(false);
    }
  };

  // Switch between available cameras on phone
  const switchCamera = async () => {
    if (availableCameras.length <= 1) return;
    const currentIndex = availableCameras.findIndex(c => c.deviceId === selectedCameraId);
    const nextIndex = (currentIndex + 1) % availableCameras.length;
    const nextDevice = availableCameras[nextIndex];
    if (!nextDevice) return;

    setSelectedCameraId(nextDevice.deviceId);

    // Stop current stream first
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
    }
    setIsTorchOn(false);
    setIsTorchAvailable(false);
    setFocusPoint(null);
    setIsFocusing(false);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: { exact: nextDevice.deviceId },
          focusMode: { ideal: 'continuous' }
        } as any,
        audio: false
      });
      setCameraStream(stream);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(e => console.error("Error playing video switched:", e));
      }

      // Check capabilities
      const track = stream.getVideoTracks()[0];
      if (track && typeof track.getCapabilities === 'function') {
        const caps = track.getCapabilities() as any;
        if (caps.torch) {
          setIsTorchAvailable(true);
        }
      }
    } catch (err) {
      console.error("Failed to switch to specific camera device:", err);
      // Fallback
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { deviceId: { exact: nextDevice.deviceId } },
          audio: false
        });
        setCameraStream(stream);
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(e => console.error("Error playing video switched fallback:", e));
        }
      } catch (e) {
        console.error("Switch fallback also failed:", e);
        setCameraError(language === 'ar' ? 'فشل تبديل الكاميرا.' : 'Failed to switch camera lens.');
      }
    }
  };

  // Toggle physical torch
  const toggleTorch = async () => {
    if (!cameraStream) return;
    const track = cameraStream.getVideoTracks()[0];
    if (track && typeof track.applyConstraints === 'function') {
      try {
        const nextState = !isTorchOn;
        await track.applyConstraints({
          advanced: [{ torch: nextState } as any]
        });
        setIsTorchOn(nextState);
      } catch (err) {
        console.error("Failed to toggle torch:", err);
      }
    }
  };

  // Trigger focus action
  const triggerFocus = async (clientX?: number, clientY?: number) => {
    setIsFocusing(true);
    
    // Calculate relative coordinates in container
    if (clientX !== undefined && clientY !== undefined && cameraContainerRef.current) {
      const rect = cameraContainerRef.current.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      setFocusPoint({ x, y });
    } else {
      setFocusPoint({ x: 200, y: 150 }); // approximate center
    }

    // Try applying focus constraints if supported
    if (cameraStream) {
      const track = cameraStream.getVideoTracks()[0];
      if (track && typeof track.applyConstraints === 'function') {
        try {
          const caps = (typeof track.getCapabilities === 'function') ? track.getCapabilities() as any : {};
          // Continuous autofocus or manual focus
          if (caps.focusMode && caps.focusMode.includes('manual')) {
            await track.applyConstraints({
              advanced: [{ focusMode: 'manual', focusDistance: 0.15 } as any]
            });
            setTimeout(async () => {
              await track.applyConstraints({
                advanced: [{ focusMode: 'continuous' } as any]
              });
            }, 400);
          }
        } catch (err) {
          console.error("Failed to apply focus constraints:", err);
        }
      }
    }

    // Reset focusing visual after animation
    setTimeout(() => {
      setIsFocusing(false);
    }, 1200);
  };

  // Stop Camera
  const stopCamera = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
    }
    setCameraStream(null);
    setIsCameraActive(false);
    setIsTorchOn(false);
    setIsTorchAvailable(false);
  };

  // Capture Photo from Camera Stream with flash option
  const capturePhoto = async () => {
    if (!videoRef.current) return;
    try {
      const video = videoRef.current;
      
      // If flashMode is 'always', turn on torch temporarily if not already on
      let tempTorchOn = false;
      const track = cameraStream?.getVideoTracks()[0];
      if (flashMode === 'always' && track && typeof track.applyConstraints === 'function' && !isTorchOn) {
        try {
          const caps = (typeof track.getCapabilities === 'function') ? track.getCapabilities() as any : {};
          if (caps.torch) {
            await track.applyConstraints({
              advanced: [{ torch: true } as any]
            });
            tempTorchOn = true;
            // Short delay so camera adjusts exposure
            await new Promise((resolve) => setTimeout(resolve, 350));
          }
        } catch (e) {
          console.error("Failed to turn on torch for flash capture:", e);
        }
      }

      // Trigger full-screen visual flash
      setShowVisualFlash(true);

      // High-resolution canvas rendering (up to 2560px) with high-quality smoothing for crystal-clear receipts
      const maxDim = 2560;
      let width = video.videoWidth || 1920;
      let height = video.videoHeight || 1080;
      
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(video, 0, 0, width, height);
        // Ultra-clear WebP-first compression at 0.92 quality
        const compressedDataUrl = encodeCanvasOptimized(canvas, 0.92);
        
        // Turn off torch if temporarily enabled
        if (tempTorchOn && track && typeof track.applyConstraints === 'function') {
          try {
            await track.applyConstraints({
              advanced: [{ torch: false } as any]
            });
          } catch (e) {
            console.error("Failed to turn off temp torch:", e);
          }
        }

        // Delay file set slightly so flash animation plays smoothly
        setTimeout(async () => {
          setShowVisualFlash(false);
          const storedDataUrl = compressedDataUrl.length > 650_000
            ? await compressForFirestoreStorage(compressedDataUrl)
            : compressedDataUrl;
          const storedMime = getDataUrlMimeType(storedDataUrl, 'image/jpeg');
          const ext = storedMime === 'image/webp' ? 'webp' : 'jpg';
          setInvoiceFile(storedDataUrl);
          setInvoiceFileName(`snapshot_${Date.now()}.${ext}`);
          setInvoiceFileType(storedMime);
          stopCamera();
          // Trigger AI analysis with high-res capture!
          runAiAnalysis(compressedDataUrl, getDataUrlMimeType(compressedDataUrl, storedMime));
        }, 150);
      }
    } catch (err) {
      console.error("Error capturing photo:", err);
      setCameraError(language === 'ar' ? 'فشل التقاط الصورة.' : 'Failed to capture photo.');
      setShowVisualFlash(false);
    }
  };

  // Handle Native Phone Camera Capture (Direct from device's full 12MP/48MP sensor)
  const handleNativeCameraCapture = async (e: React.ChangeEvent<HTMLInputElement>, isEditMode = false) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      const base64 = event.target?.result as string;
      if (base64) {
        if (!isEditMode) setIsAiAnalyzing(true);
        // High quality capped safely for AI extraction + Firestore-safe copy for storage
        const crispImg = await compressForAiAnalysis(base64);
        const storedImg = await compressForFirestoreStorage(base64);
        const storedMime = getDataUrlMimeType(storedImg, 'image/jpeg');
        if (isEditMode) {
          setEditInvoiceFile(storedImg);
          setEditInvoiceFileName(file.name || `edit_photo_${Date.now()}.jpg`);
          setEditInvoiceFileType(storedMime);
        } else {
          setInvoiceFile(storedImg);
          setInvoiceFileName(file.name || `photo_${Date.now()}.jpg`);
          setInvoiceFileType(storedMime);
          runAiAnalysis(crispImg, getDataUrlMimeType(crispImg, storedMime));
        }
      }
    };
    reader.readAsDataURL(file);
    e.target.value = ''; // Reset input
  };

  // Handle File Drag / Drop & Selection
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processSelectedFile(file);
    }
    e.target.value = ''; // Allow re-selecting the same file
  };

  const processSelectedFile = (file: File) => {
    setFormError(null);
    setAiAnalysisStatus(null);

    const lowerName = (file.name || '').toLowerCase();
    const isImage =
      file.type.startsWith('image/') ||
      /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(lowerName);
    const isPdf =
      file.type === 'application/pdf' ||
      lowerName.endsWith('.pdf');

    // Non-image files like PDFs cannot be compressed client-side and must be under 700KB to fit inside Firestore's strict 1MB document limit.
    if (!isImage && file.size > 700 * 1024) {
      setFormError(
        language === 'ar' 
          ? 'حجم ملف PDF كبير جداً. الحد الأقصى المسموح به لملفات PDF هو 700 كيلوبايت لضمان الحفظ بنجاح.' 
          : 'PDF/Non-image file is too large. It must be under 700KB to be saved successfully to the database.'
      );
      return;
    }

    // Image files can be up to 15MB because we compress them immediately
    if (isImage && file.size > 15 * 1024 * 1024) {
      setFormError(
        language === 'ar' 
          ? 'حجم الصورة كبير جداً. يرجى اختيار صورة أصغر من 15 ميجابايت.' 
          : 'Image size is too large. Please select an image under 15MB.'
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      if (event.target?.result && typeof event.target.result === 'string') {
        const rawDataUrl = event.target.result;
        let finalDataUrl = rawDataUrl;
        let aiInputDataUrl = rawDataUrl;
        let resolvedMimeType = isPdf
          ? 'application/pdf'
          : (file.type || getDataUrlMimeType(rawDataUrl, 'application/octet-stream'));

        if (isImage) {
          setIsAiAnalyzing(true);
          aiInputDataUrl = await compressForAiAnalysis(rawDataUrl);
          finalDataUrl = await compressForFirestoreStorage(rawDataUrl);
          resolvedMimeType = getDataUrlMimeType(finalDataUrl, file.type || 'image/jpeg');
        }

        setInvoiceFile(finalDataUrl);
        setInvoiceFileName(file.name);
        setInvoiceFileType(resolvedMimeType);

        // Trigger AI analysis!
        runAiAnalysis(
          aiInputDataUrl,
          isImage ? getDataUrlMimeType(aiInputDataUrl, resolvedMimeType) : resolvedMimeType
        );
      }
    };
    reader.onerror = () => {
      setFormError(
        language === 'ar' 
          ? 'حدث خطأ أثناء قراءة الملف.' 
          : 'Error occurred while reading the file.'
      );
    };
    reader.readAsDataURL(file);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processSelectedFile(file);
    }
  };

  // Auto-sync logged purchase invoice items directly into Job Inventory
  const syncExpenseToInventory = async (exp: ConsumableExpense) => {
    try {
      const cleanName = exp.productName.trim();
      if (!cleanName) return;

      // Search existing inventory items (case-insensitive)
      const existing = inventoryItems.find(
        (item) =>
          item.name.toLowerCase().trim() === cleanName.toLowerCase() ||
          (item.arabicName && item.arabicName.toLowerCase().trim() === cleanName.toLowerCase())
      );

      const restockDate = exp.purchaseDate || new Date().toISOString().split('T')[0];
      const addedQty = exp.quantity || 1;

      if (existing && existing.id) {
        const newQty = (existing.quantity || 0) + addedQty;
        await updateDoc(doc(db, 'job_inventory', existing.id), {
          quantity: newQty,
          lastRestocked: restockDate,
          updatedBy: `${currentUser.name} (Invoice Log)`,
          notes: existing.notes
            ? `${existing.notes}\n[${restockDate}]: Added +${addedQty} from purchase invoice.`
            : `[${restockDate}]: Added +${addedQty} from purchase invoice.`
        });
      } else {
        // Infer unit based on product name or category
        let unit = 'pcs';
        const lower = cleanName.toLowerCase();
        if (exp.category === 'Fuel' || lower.includes('liter') || lower.includes('لتر') || lower.includes('litre')) {
          unit = 'Liters';
        } else if (lower.includes('box') || lower.includes('كرتون')) {
          unit = 'boxes';
        } else if (lower.includes('pair') || lower.includes('زوج')) {
          unit = 'pairs';
        } else if (lower.includes('can') || lower.includes('علبة')) {
          unit = 'cans';
        } else if (lower.includes('pack') || lower.includes('باكيت') || lower.includes('ربطة')) {
          unit = 'packs';
        } else if (lower.includes('bag') || lower.includes('كيس') || lower.includes('أكياس')) {
          unit = 'bags';
        } else if (lower.includes('roll') || lower.includes('رول')) {
          unit = 'rolls';
        } else if (lower.includes('bottle') || lower.includes('عبوة') || lower.includes('قارورة')) {
          unit = 'bottles';
        }

        await addDoc(collection(db, 'job_inventory'), {
          name: cleanName,
          arabicName: '',
          category: exp.category || 'Cleaning Supplies',
          quantity: addedQty,
          unit: unit,
          minThreshold: Math.max(2, Math.floor(addedQty * 0.2)) || 5,
          estimatedLifespan: `~${Math.min(90, Math.max(7, Math.round(addedQty * 5)))} days`,
          lastRestocked: restockDate,
          updatedBy: `${currentUser.name} (Auto Invoice Log)`,
          notes: `Auto-added from purchase log invoice (${exp.vendor || 'New Purchase'}).`,
          createdAt: new Date().toISOString()
        });
      }
    } catch (err) {
      console.error('Failed to auto sync expense to inventory:', err);
    }
  };

  // Save Expense Record
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    // Mandatories check
    if (!productName.trim()) {
      setFormError(language === 'ar' ? 'يرجى إدخال اسم المنتج أو وصفه.' : 'Please enter product name or description.');
      return;
    }
    if (quantity <= 0) {
      setFormError(language === 'ar' ? 'الكمية يجب أن تكون أكبر من صفر.' : 'Quantity must be greater than zero.');
      return;
    }
    if (price < 0) {
      setFormError(language === 'ar' ? 'السعر لا يمكن أن يكون سالباً.' : 'Price cannot be negative.');
      return;
    }
    if (!invoiceFile) {
      setFormError(t('invoiceRequired'));
      return;
    }

    if (duplicateMatch) {
      setFormError(
        language === 'ar'
          ? `عذراً، هذه الفاتورة مكررة بالفعل! تم تسجيل عملية شراء مماثلة لـ "${duplicateMatch.productName}" بقيمة ${duplicateMatch.totalAmount.toFixed(2)} AED بتاريخ ${duplicateMatch.purchaseDate} (بواسطة ${duplicateMatch.submittedBy}).`
          : `Duplicate Invoice Detected! A matching purchase of "${duplicateMatch.productName}" for ${duplicateMatch.totalAmount.toFixed(2)} AED on ${duplicateMatch.purchaseDate} (submitted by ${duplicateMatch.submittedBy}) already exists.`
      );
      return;
    }

    setIsSubmitting(true);

    const subtotal = totalAmount || parseFloat((quantity * price).toFixed(2));
    const finalVat = vatAmount || 0;
    const finalGrossTotal = totalPrice || parseFloat((subtotal + finalVat).toFixed(2));

    const rawPayload: any = {
      productName: productName.trim(),
      quantity,
      price,
      totalAmount: subtotal,
      vatAmount: finalVat,
      totalPrice: finalGrossTotal,
      category,
      purchaseDate,
      invoiceFile,
      invoiceFileName: invoiceFileName || 'invoice.jpg',
      invoiceFileType: invoiceFileType || 'image/jpeg',
      submittedBy: currentUser.name,
      submittedById: currentUser.id,
      submittedByRole: currentUser.role,
      createdAt: new Date().toISOString()
    };

    if (vendor.trim()) rawPayload.vendor = vendor.trim();
    if (vendorTaxNumber.trim()) rawPayload.vendorTaxNumber = vendorTaxNumber.trim();
    if (notes.trim()) rawPayload.notes = notes.trim();

    const expensePayload = rawPayload as ConsumableExpense;

    const currentlyOnline = isAppOnlineNow();

    if (!currentlyOnline) {
      // Offline mode: queue the consumable expense
      try {
        const queued = getQueuedConsumables();
        // Give it a temp id
        const localItem: ConsumableExpense = {
          ...expensePayload,
          id: `offline_temp_${Date.now()}`
        };
        saveQueuedConsumables([...queued, localItem]);
        setOfflineQueue([...queued, localItem]);

        // Sync to inventory
        await syncExpenseToInventory(expensePayload);

        // Reset form on success
        setProductName('');
        setQuantity(1);
        setPrice(0);
        setTotalAmount(0);
        setVatAmount(0);
        setTotalPrice(0);
        setVendor('');
        setVendorTaxNumber('');
        setCategory('Cleaning Supplies');
        setInvoiceFile(null);
        setInvoiceFileName('');
        setInvoiceFileType('');
        setNotes('');
        setAiAnalysisStatus(null);
        setSubmitSuccess(true);
        setShowForm(false);

        showAppToast(
          language === 'ar'
            ? 'تم حفظ العملية محلياً وإضافة المستلزم للمخزون بنجاح لأنك في وضع غير متصل!'
            : 'Expense saved locally and item added to inventory successfully!',
          'success'
        );

        setTimeout(() => {
          setSubmitSuccess(false);
        }, 5000);
      } catch (err) {
        console.error('Failed to save offline consumable:', err);
        setFormError(language === 'ar' ? 'فشل تسجيل العملية محلياً.' : 'Failed to save expense record locally.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    try {
      await addDoc(collection(db, 'consumables'), expensePayload);
      
      // Auto-add or restock item in Job Inventory
      await syncExpenseToInventory(expensePayload);

      // Reset form on success
      setProductName('');
      setQuantity(1);
      setPrice(0);
      setTotalAmount(0);
      setVatAmount(0);
      setTotalPrice(0);
      setVendor('');
      setVendorTaxNumber('');
      setCategory('Cleaning Supplies');
      setInvoiceFile(null);
      setInvoiceFileName('');
      setInvoiceFileType('');
      setNotes('');
      setAiAnalysisStatus(null);
      setSubmitSuccess(true);
      setShowForm(false);

      setTimeout(() => {
        setSubmitSuccess(false);
      }, 5000);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'consumables');
      setFormError(language === 'ar' ? 'فشل تسجيل العملية في قاعدة البيانات.' : 'Failed to save expense record in database.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Start Edit on Expense / Registered Invoice
  const startEditExpense = (exp: ConsumableExpense, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const q = exp.quantity || 1;
    const p = exp.price || 0;
    const sub = exp.totalAmount || parseFloat((q * p).toFixed(2));
    const vat = exp.vatAmount ?? (exp.totalPrice ? Math.max(0, parseFloat((exp.totalPrice - sub).toFixed(2))) : 0);
    const tot = exp.totalPrice ?? parseFloat((sub + vat).toFixed(2));

    setEditingExpense(exp);
    setEditProductName(exp.productName);
    setEditVendor(exp.vendor || '');
    setEditTRN(exp.vendorTaxNumber || '');
    setEditCategory((exp.category as any) || 'Cleaning Supplies');
    setEditQuantity(q);
    setEditPrice(p);
    setEditTotalAmount(sub);
    setEditVatAmount(vat);
    setEditTotalPrice(tot);
    setEditPurchaseDate(exp.purchaseDate || '');
    setEditNotes(exp.notes || '');
    setEditInvoiceFile(exp.invoiceFile || null);
    setEditInvoiceFileName(exp.invoiceFileName || 'invoice.jpg');
    setEditInvoiceFileType(exp.invoiceFileType || 'image/jpeg');
  };

  // Request Deletion of Expense / Registered Invoice (Passcode Protected)
  const requestDeleteExpense = (exp: ConsumableExpense, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setPendingAction({
      type: 'delete',
      expense: exp
    });
    setPasscodeModalOpen(true);
  };

  // Request Download of Registered Invoice (Passcode Protected)
  const requestDownloadExpense = (exp: ConsumableExpense, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!exp.invoiceFile) {
      showAppToast(language === 'ar' ? 'لا يوجد ملف فاتورة مرفق لهذا السجل.' : 'No invoice file is attached to this record.', 'warning');
      return;
    }
    setPendingAction({
      type: 'download',
      expense: exp
    });
    setPasscodeModalOpen(true);
  };

  // Confirm Edit Submit (Triggers Passcode Modal)
  const handleConfirmEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingExpense) return;

    const calcSubtotal = editTotalAmount || parseFloat((editQuantity * editPrice).toFixed(2));
    const calcVat = editVatAmount || 0;
    const calcGrossTotal = editTotalPrice || parseFloat((calcSubtotal + calcVat).toFixed(2));

    const updatedData: Partial<ConsumableExpense> = {
      productName: editProductName.trim(),
      vendor: editVendor.trim(),
      vendorTaxNumber: editTRN.trim(),
      category: editCategory,
      quantity: editQuantity,
      price: editPrice,
      totalAmount: calcSubtotal,
      vatAmount: calcVat,
      totalPrice: calcGrossTotal,
      purchaseDate: editPurchaseDate,
      notes: editNotes.trim(),
      invoiceFile: editInvoiceFile || editingExpense.invoiceFile,
      invoiceFileName: editInvoiceFileName || editingExpense.invoiceFileName,
      invoiceFileType: editInvoiceFileType || editingExpense.invoiceFileType
    };

    setPendingAction({
      type: 'edit',
      expense: editingExpense,
      updatedData
    });
    setPasscodeModalOpen(true);
  };

  // Passcode Success Verification Handler (Executes Action & Logs to Audit)
  const handlePasscodeSuccess = async (verifiedPasscode: string) => {
    if (!pendingAction) return;

    if (pendingAction.type === 'delete') {
      const exp = pendingAction.expense;
      try {
        if (exp.id) {
          await deleteDoc(doc(db, 'consumables', exp.id));
        }
        setExpenses(prev => prev.filter(item => item.id !== exp.id));

        // Immutable permanent audit log to IT Admin Desk
        await logPasscodeAction({
          actionType: 'INVOICE_DELETE',
          actionTitleEn: `Deleted Registered Invoice #${exp.id?.slice(0, 8)} (${exp.productName})`,
          actionTitleAr: `حذف الفاتورة المسجلة #${exp.id?.slice(0, 8)} (${exp.productName})`,
          entityType: 'expense_invoice',
          entityId: exp.id || 'unknown',
          entityLabel: exp.productName,
          invoiceNumber: exp.id?.slice(0, 8) || '',
          vendorName: exp.vendor || exp.productName,
          totalAmount: exp.totalAmount,
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          userEmail: currentUser.email,
          verifiedPasscodeMasked: 'Password Verified',
          changeSummary: `Permanently deleted purchase invoice for "${exp.productName}" of amount ${exp.totalAmount.toFixed(2)} AED from vendor "${exp.vendor || 'N/A'}" on ${exp.purchaseDate}.`,
          beforeSnapshot: exp
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `consumables/${exp.id}`);
      }
    } else if (pendingAction.type === 'edit') {
      const exp = pendingAction.expense;
      const updated = pendingAction.updatedData;
      if (!updated || !exp.id) return;

      try {
        await updateDoc(doc(db, 'consumables', exp.id), updated);
        setExpenses(prev => prev.map(item => item.id === exp.id ? { ...item, ...updated } : item));

        // Immutable permanent audit log to IT Admin Desk
        await logPasscodeAction({
          actionType: 'INVOICE_EDIT',
          actionTitleEn: `Edited Registered Invoice #${exp.id?.slice(0, 8)} (${updated.productName || exp.productName})`,
          actionTitleAr: `تعديل الفاتورة المسجلة #${exp.id?.slice(0, 8)} (${updated.productName || exp.productName})`,
          entityType: 'expense_invoice',
          entityId: exp.id,
          invoiceNumber: exp.id?.slice(0, 8) || '',
          vendorName: updated.vendor || exp.vendor,
          totalAmount: updated.totalAmount,
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          userEmail: currentUser.email,
          verifiedPasscodeMasked: 'PIN Verified (●●●●)',
          changeSummary: `Edited purchase invoice fields. Total: ${exp.totalAmount} -> ${updated.totalAmount} AED, Vendor: "${exp.vendor}" -> "${updated.vendor}".`,
          beforeSnapshot: exp,
          afterSnapshot: { ...exp, ...updated }
        });

        setEditingExpense(null);
        showAppToast(
          language === 'ar'
            ? 'تم حفظ التعديلات بنجاح وتوثيق العملية برمز المرور في سجل التدقيق.'
            : 'Invoice edited and saved successfully with passcode authorization recorded in audit log.',
          'success'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `consumables/${exp.id}`);
      }
    } else if (pendingAction.type === 'download') {
      const exp = pendingAction.expense;
      if (!exp.invoiceFile) return;

      try {
        const link = document.createElement('a');
        link.href = exp.invoiceFile;
        link.download = exp.invoiceFileName || `invoice_${exp.id?.slice(0, 8) || 'record'}.${exp.invoiceFileType?.includes('pdf') ? 'pdf' : 'jpg'}`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        // Immutable permanent audit log to IT Admin Desk
        await logPasscodeAction({
          actionType: 'INVOICE_DOWNLOAD',
          actionTitleEn: `Downloaded Invoice #${exp.id?.slice(0, 8)} (${exp.productName})`,
          actionTitleAr: `تنزيل الفاتورة المسجلة #${exp.id?.slice(0, 8)} (${exp.productName})`,
          entityType: 'expense_invoice',
          entityId: exp.id || 'unknown',
          invoiceNumber: exp.id?.slice(0, 8) || '',
          vendorName: exp.vendor || exp.productName,
          totalAmount: exp.totalAmount,
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          userEmail: currentUser.email,
          verifiedPasscodeMasked: 'PIN Verified (●●●●)',
          changeSummary: `Passcode authorized download of invoice file (${exp.invoiceFileName || 'invoice.jpg'}) for "${exp.productName}" totaling ${exp.totalAmount.toFixed(2)} AED.`,
          beforeSnapshot: exp
        });
      } catch (err) {
        console.error('Download error:', err);
      }
    }

    setPendingAction(null);
    setPasscodeModalOpen(false);
  };

  // Grouping by Month based on purchaseDate (YYYY-MM-DD)
  const getMonthYearString = (dateStr: string) => {
    if (!dateStr || dateStr.length < 7) return 'Unknown';
    const [year, month] = dateStr.split('-');
    const date = new Date(parseInt(year), parseInt(month) - 1, 1);
    
    if (language === 'ar') {
      const monthsAr = [
        'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
        'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
      ];
      return `${monthsAr[date.getMonth()]} ${year}`;
    } else {
      const monthsEn = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
      ];
      return `${monthsEn[date.getMonth()]} ${year}`;
    }
  };

  const getMonthValue = (dateStr: string) => {
    if (!dateStr || dateStr.length < 7) return '';
    return dateStr.substring(0, 7); // Returns "YYYY-MM"
  };

  const getExpenseItemCount = (exp: ConsumableExpense): number => {
    if (exp.category === 'Fuel') {
      // If the quantity is an integer greater than 1, it might represent multiple distinct canisters/items purchased on the bill.
      // Otherwise (e.g. fractional/decimal quantity representing liters), it is 1 refuel process.
      return (exp.quantity > 1 && exp.quantity % 1 === 0) ? exp.quantity : 1;
    }
    // For other categories, if it's a decimal, treat it as 1 service/process/item.
    // If it's an integer, count the actual quantity of items.
    return exp.quantity % 1 === 0 ? exp.quantity : 1;
  };

  // Filter & Search Logic
  const allCombinedExpenses = React.useMemo(() => {
    const firebaseIds = new Set(expenses.map(e => e.id));
    const pendingUnique = offlineQueue.filter(item => !firebaseIds.has(item.id));
    const markedPending = pendingUnique.map(item => ({
      ...item,
      isOfflinePending: true
    }));
    const combined = [...markedPending, ...expenses];
    return combined.sort((a, b) => {
      const dateCompare = b.purchaseDate.localeCompare(a.purchaseDate);
      if (dateCompare !== 0) return dateCompare;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }, [expenses, offlineQueue]);

  // Real-time duplicate invoice matching check
  const duplicateMatch = React.useMemo(() => {
    const currentSubtotal = totalAmount || parseFloat((quantity * price).toFixed(2));
    const currentGross = totalPrice || parseFloat((currentSubtotal + (vatAmount || 0)).toFixed(2));
    const hasData = invoiceFile || (productName.trim() && price > 0 && quantity > 0 && purchaseDate);
    if (!hasData) return null;

    const currentProduct = productName.trim().toLowerCase();
    const currentVendor = vendor.trim().toLowerCase();
    const currentTRN = vendorTaxNumber.trim();

    return allCombinedExpenses.find(exp => {
      // 1. Check direct Base64 file equality (if both files exist and are exactly equal)
      if (invoiceFile && exp.invoiceFile && exp.invoiceFile === invoiceFile) {
        return true;
      }

      const expGross = exp.totalPrice ?? (exp.vatAmount ? exp.totalAmount + exp.vatAmount : exp.totalAmount);
      const isAmountMatch = Math.abs(expGross - currentGross) < 0.05 || Math.abs(exp.totalAmount - currentSubtotal) < 0.05 || Math.abs(exp.totalAmount - currentGross) < 0.05;

      // 2. Check TRN + Date + Total Amount
      if (currentTRN && exp.vendorTaxNumber && exp.vendorTaxNumber === currentTRN && exp.purchaseDate === purchaseDate && isAmountMatch) {
        return true;
      }

      // 3. Check Vendor + Date + Total Amount
      if (currentVendor && exp.vendor && exp.vendor.toLowerCase().trim() === currentVendor && exp.purchaseDate === purchaseDate && isAmountMatch) {
        return true;
      }

      // 4. Check Product Name + Date + Total Amount
      if (currentProduct && exp.productName && exp.productName.toLowerCase().trim() === currentProduct && exp.purchaseDate === purchaseDate && isAmountMatch) {
        return true;
      }

      return false;
    });
  }, [allCombinedExpenses, productName, quantity, price, totalAmount, vatAmount, totalPrice, purchaseDate, invoiceFile, vendor, vendorTaxNumber]);

  const canSeeAllFinancialLogs = hasExtraAccess || canViewFinancials(currentUser.role);

  // Filter expenses accessible to the user
  const userAccessibleExpenses = allCombinedExpenses.filter((expense) => {
    if (canSeeAllFinancialLogs) return true;
    // Unauthorized roles (e.g., field technicians or general staff) only see purchase logs submitted by themselves
    return expense.submittedById === currentUser.id;
  });

  const filteredExpenses = userAccessibleExpenses.filter((expense) => {
    const matchesSearch = 
      expense.productName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (expense.vendor || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      expense.submittedBy.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesCategory = selectedCategory === 'all' || expense.category === selectedCategory;
    const matchesMonth = selectedMonth === 'all' || getMonthValue(expense.purchaseDate) === selectedMonth;

    return matchesSearch && matchesCategory && matchesMonth;
  });

  // Filtered Job Inventory items
  const filteredInventory = inventoryItems.filter((item) => {
    const matchesSearch = 
      item.name.toLowerCase().includes(inventorySearch.toLowerCase()) ||
      (item.arabicName || '').toLowerCase().includes(inventorySearch.toLowerCase()) ||
      (item.notes || '').toLowerCase().includes(inventorySearch.toLowerCase());

    const matchesCategory = inventoryCategoryFilter === 'all' || item.category === inventoryCategoryFilter;
    
    let matchesStatus = true;
    if (inventoryStatusFilter === 'low') {
      matchesStatus = item.quantity <= item.minThreshold;
    } else if (inventoryStatusFilter === 'good') {
      matchesStatus = item.quantity > item.minThreshold;
    }

    return matchesSearch && matchesCategory && matchesStatus;
  });

  const lowStockItems = inventoryItems.filter((i) => i.quantity <= i.minThreshold);
  const lowStockCount = lowStockItems.length;

  // Calculate stats for current filter (or general stats)
  const totalInvoicedFiltered = filteredExpenses.reduce((sum, exp) => sum + exp.totalAmount, 0);
  const itemsCountFiltered = filteredExpenses.reduce((sum, exp) => sum + getExpenseItemCount(exp), 0);

  // Generate unique months for selection filter
  const uniqueMonthsMap = new Map<string, string>();
  allCombinedExpenses.forEach(exp => {
    const val = getMonthValue(exp.purchaseDate);
    const label = getMonthYearString(exp.purchaseDate);
    if (val) uniqueMonthsMap.set(val, label);
  });
  const uniqueMonths = Array.from(uniqueMonthsMap.entries()).sort((a, b) => b[0].localeCompare(a[0]));

  // Group items by month for history ledger view
  const groupedByMonth: { [key: string]: ConsumableExpense[] } = {};
  filteredExpenses.forEach(expense => {
    const monthKey = getMonthValue(expense.purchaseDate);
    if (!groupedByMonth[monthKey]) {
      groupedByMonth[monthKey] = [];
    }
    groupedByMonth[monthKey].push(expense);
  });

  // Sort months descending
  const sortedMonthKeys = Object.keys(groupedByMonth).sort((a, b) => b.localeCompare(a));

  return (
    <div className="space-y-6 animate-fade-in" dir={isRtl ? 'rtl' : 'ltr'}>
      
      {/* Banner / Title Header */}
      <div className="bg-white rounded-3xl p-6 md:p-8 border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-6 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/5 rounded-full blur-3xl pointer-events-none"></div>
        <div className="space-y-2 relative z-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-100 whitespace-nowrap">
            <ShoppingCart className="w-3.5 h-3.5" />
            {t('tabConsumables')}
          </div>
          <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight leading-none">
            {language === 'ar' ? 'إدارة مشتريات المستهلكات والمصروفات' : 'Consumables & Operational Expenses'}
          </h2>
          <p className="text-xs text-slate-400 font-medium">
            {language === 'ar' 
              ? 'تسجيل مشتريات أسطول الصهاريج والمستلزمات الطارئة مع إرفاق الفاتورة بشكل إلزامي وحفظ التاريخ التشغيلي.' 
              : 'Log suction fleet supplies, PPE, and operational products with mandatory invoice attachment and automatic monthly grouping.'}
          </p>
        </div>

        <div className="shrink-0 relative z-10 flex flex-wrap items-center gap-2">
          {!showForm && canExportReports && (
            <button
              type="button"
              onClick={() => {
                const targetTab = activeTab === 'inventory' ? 'inventory' : activeTab === 'invoice_history' ? 'invoices_history' : 'expenses';
                window.dispatchEvent(new CustomEvent('wingi-open-export-center', { detail: { tab: targetTab } }));
              }}
              className="inline-flex items-center justify-center gap-2 px-4 py-3.5 bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-600 hover:from-emerald-700 hover:to-indigo-700 text-white font-black text-xs uppercase tracking-wider rounded-2xl shadow-lg active:scale-95 transition-all cursor-pointer border border-emerald-400/30"
              title={language === 'ar' ? 'تصدير التقارير الضريبية المعتمدة لبرامج المحاسبة (UAE VAT Export)' : 'Export Official UAE VAT Reports & Excel / PDF'}
            >
              <Download className="w-4 h-4" />
              <span>{language === 'ar' ? 'تصدير ضريبي معتمد (UAE VAT Export)' : 'UAE VAT 201 Export'}</span>
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-black/25 font-mono font-black">FTA</span>
            </button>
          )}
          {!showForm ? (
            <button
              onClick={() => setShowForm(true)}
              className="inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs uppercase tracking-widest rounded-2xl shadow-lg hover:shadow-indigo-600/20 active:scale-95 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {t('addExpenseBtn')}
            </button>
          ) : (
            <button
              onClick={() => {
                setShowForm(false);
                stopCamera();
              }}
              className="inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 font-extrabold text-xs uppercase tracking-widest rounded-2xl active:scale-95 transition-all cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              {language === 'ar' ? 'العودة للقائمة' : 'Back to Ledger'}
            </button>
          )}
        </div>
      </div>

      {/* Success Alert Banner */}
      {submitSuccess && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-4 rounded-2xl flex items-center gap-3 animate-fade-in">
          <Check className="w-5 h-5 text-emerald-600 bg-emerald-100 rounded-full p-0.5 shrink-0" />
          <span className="text-xs font-bold uppercase tracking-wider">{t('expenseSaved')}</span>
        </div>
      )}

      {/* Sub-Tabs Switcher Bar */}
      {!showForm && (
        <div className="bg-slate-100 p-1.5 rounded-2xl border border-slate-200 flex flex-col sm:flex-row gap-2 shadow-xs">
          <button
            type="button"
            onClick={() => setActiveTab('inventory')}
            className={`flex-1 py-3 px-5 rounded-xl font-extrabold text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2.5 cursor-pointer ${
              activeTab === 'inventory'
                ? 'bg-white text-indigo-700 shadow-sm border border-indigo-100'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
            }`}
          >
            <Boxes className="w-4 h-4 text-indigo-600" />
            <span>{language === 'ar' ? 'مخزون المستلزمات والعهد' : 'Inventory & Job Stock'}</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black tabular-nums whitespace-nowrap ${
              lowStockCount > 0 ? 'bg-amber-100 text-amber-800' : 'bg-slate-200 text-slate-700'
            }`}>
              {inventoryItems.length} {language === 'ar' ? 'عنصر' : 'items'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('purchases')}
            className={`flex-1 py-3 px-5 rounded-xl font-extrabold text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2.5 cursor-pointer ${
              activeTab === 'purchases'
                ? 'bg-white text-indigo-700 shadow-sm border border-indigo-100'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
            }`}
          >
            <ShoppingCart className="w-4 h-4 text-indigo-600" />
            <span>{language === 'ar' ? 'سجل المشتريات والفواتير' : 'Purchases & Expense Logs'}</span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-200 text-slate-700">
              {filteredExpenses.length} {language === 'ar' ? 'سجل' : 'logs'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('invoice_history')}
            className={`flex-1 py-3 px-5 rounded-xl font-extrabold text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2.5 cursor-pointer ${
              activeTab === 'invoice_history'
                ? 'bg-white text-indigo-700 shadow-sm border border-indigo-100'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
            }`}
          >
            <History className="w-4 h-4 text-indigo-600" />
            <span>{language === 'ar' ? 'أرشيف الفواتير المسجلة' : 'Registered Invoice History'}</span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-50 text-indigo-700 border border-indigo-200/60">
              {filteredExpenses.length} {language === 'ar' ? 'فاتورة' : 'invoices'}
            </span>
          </button>
        </div>
      )}

      {/* Expense Form Formulator */}
      {showForm ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 shadow-sm p-6 md:p-8 space-y-6">
            <div className="border-b border-slate-200 pb-4">
              <h3 className="text-base font-extrabold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-indigo-600" />
                {language === 'ar' ? 'تفاصيل المشتريات والمواد' : 'Purchase Details'}
              </h3>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {formError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-800 p-4 rounded-2xl flex items-center gap-3">
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
                  <span className="text-xs font-semibold">{formError}</span>
                </div>
              )}

              {duplicateMatch && (
                <div className="bg-amber-50 border border-amber-200 text-amber-900 p-4 rounded-2xl flex flex-col gap-2">
                  <div className="flex items-center gap-2.5">
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
                    <span className="text-xs font-black uppercase tracking-widest text-amber-800">
                      {language === 'ar' ? 'تحذير: فاتورة مكررة بالفعل!' : 'Warning: Duplicate Invoice Detected!'}
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold text-amber-700 leading-normal pl-7">
                    {language === 'ar' 
                      ? `تم العثور على فاتورة مطابقة مسجلة بالفعل: لمنتج "${duplicateMatch.productName}" بقيمة ${duplicateMatch.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })} AED بتاريخ ${duplicateMatch.purchaseDate} (بواسطة ${duplicateMatch.submittedBy}). تم حظر الحفظ لمنع التكرار البشري.`
                      : `A matching invoice is already logged: for "${duplicateMatch.productName}" with amount ${duplicateMatch.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })} AED on ${duplicateMatch.purchaseDate} (submitted by ${duplicateMatch.submittedBy}). Submission is blocked to prevent duplication.`}
                  </p>
                </div>
              )}

              {/* Product Name */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                  {t('productNameLabel')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  placeholder={language === 'ar' ? 'مثال: مواد تنظيف وتطهير مصيدة الشحوم' : 'e.g., Heavy-duty Grease Degreaser Chemicals'}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 focus:border-indigo-500 focus:bg-white rounded-xl text-xs font-medium focus:outline-none transition-all"
                />
              </div>

              {/* Category */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                  {t('categoryLabel')} <span className="text-rose-500">*</span>
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as any)}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 focus:border-indigo-500 focus:bg-white rounded-xl text-xs font-semibold focus:outline-none transition-all"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {/* Process Order: 1. Item Price, 2. Quantity, 3. Total Amount (VAT excluded), 4. VAT Amount, 5. Total Price (VAT included) */}
              <div className="p-4 bg-slate-50/80 rounded-2xl border border-slate-200/80 space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 font-mono">
                      {language === 'ar' ? 'التفاصيل المالية والضريبية' : 'Financial & Tax Breakdown'}
                    </span>
                  </div>
                  <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest font-mono">
                    AED (د.إ)
                  </span>
                </div>

                {/* 1. Item Price & 2. Quantity in responsive grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Step 1: Item Price (VAT excluded) */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-600 font-mono flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <span className="w-4 h-4 rounded-full bg-slate-200 text-slate-700 text-[9px] font-bold flex items-center justify-center">1</span>
                        <span>{language === 'ar' ? 'سعر الصنف (غير شامل الضريبة)' : 'Item Price (VAT excluded)'} <span className="text-rose-500">*</span></span>
                      </span>
                    </label>
                    <div className="relative">
                      <span className={`absolute ${isRtl ? 'right-4' : 'left-4'} top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs`}>AED</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        value={price || ''}
                        onChange={(e) => {
                          const newPrice = Math.max(0, parseFloat(e.target.value) || 0);
                          setPrice(newPrice);
                          const newSub = parseFloat((quantity * newPrice).toFixed(2));
                          setTotalAmount(newSub);
                          setTotalPrice(parseFloat((newSub + vatAmount).toFixed(2)));
                        }}
                        placeholder="0.00"
                        className={`w-full ${isRtl ? 'pr-14 pl-4' : 'pl-14 pr-4'} py-3 bg-white border border-slate-200 focus:border-indigo-500 rounded-xl text-xs font-bold focus:outline-none transition-all shadow-xs`}
                      />
                    </div>
                  </div>

                  {/* Step 2: Quantity */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-600 font-mono flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <span className="w-4 h-4 rounded-full bg-slate-200 text-slate-700 text-[9px] font-bold flex items-center justify-center">2</span>
                        <span>{language === 'ar' ? 'الكمية' : 'Quantity'} <span className="text-rose-500">*</span></span>
                      </span>
                      <span className="text-[8px] text-slate-400 font-bold uppercase">Up to 3 Decimals</span>
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min="0.001"
                      required
                      value={quantity}
                      onChange={(e) => {
                        const newQty = Math.max(0.001, parseFloat(e.target.value) || 0);
                        setQuantity(newQty);
                        const newSub = parseFloat((newQty * price).toFixed(2));
                        setTotalAmount(newSub);
                        setTotalPrice(parseFloat((newSub + vatAmount).toFixed(2)));
                      }}
                      className="w-full px-4 py-3 bg-white border border-slate-200 focus:border-indigo-500 rounded-xl text-xs font-bold focus:outline-none transition-all shadow-xs"
                    />
                  </div>
                </div>

                {/* Step 3: Total Amount (VAT excluded) */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-600 font-mono flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <span className="w-4 h-4 rounded-full bg-slate-200 text-slate-700 text-[9px] font-bold flex items-center justify-center">3</span>
                      <span>{language === 'ar' ? 'المبلغ الإجمالي (غير شامل الضريبة)' : 'Total Amount (VAT excluded)'} <span className="text-rose-500">*</span></span>
                    </span>
                    <span className="text-[8px] text-slate-400 font-semibold">
                      {price > 0 && quantity > 0 ? `${quantity} × ${price.toFixed(2)} AED` : ''}
                    </span>
                  </label>
                  <div className="relative">
                    <span className={`absolute ${isRtl ? 'right-4' : 'left-4'} top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs`}>AED</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={totalAmount || ''}
                      onChange={(e) => {
                        const newSub = Math.max(0, parseFloat(e.target.value) || 0);
                        setTotalAmount(newSub);
                        setTotalPrice(parseFloat((newSub + vatAmount).toFixed(2)));
                      }}
                      placeholder="0.00"
                      className={`w-full ${isRtl ? 'pr-14 pl-4' : 'pl-14 pr-4'} py-3 bg-white border border-slate-200 focus:border-indigo-500 rounded-xl text-sm font-black text-slate-800 focus:outline-none transition-all shadow-xs`}
                    />
                  </div>
                </div>

                {/* Step 4: VAT Amount with quick 5% calculator buttons */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-600 font-mono flex items-center gap-1.5">
                      <span className="w-4 h-4 rounded-full bg-amber-100 text-amber-800 text-[9px] font-bold flex items-center justify-center">4</span>
                      <span>{language === 'ar' ? 'مبلغ الضريبة (VAT Amount)' : 'VAT Amount'}</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const v = parseFloat((totalAmount * 0.05).toFixed(2));
                          setVatAmount(v);
                          setTotalPrice(parseFloat((totalAmount + v).toFixed(2)));
                        }}
                        className="px-2 py-0.5 rounded text-[9px] font-mono font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition cursor-pointer"
                        title={language === 'ar' ? 'حساب 5% ضريبة على المبلغ غير الشامل' : 'Calculate 5% UAE VAT'}
                      >
                        + 5% VAT
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setVatAmount(0);
                          setTotalPrice(totalAmount);
                        }}
                        className="px-2 py-0.5 rounded text-[9px] font-mono font-bold bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-200 transition cursor-pointer"
                        title={language === 'ar' ? 'بدون ضريبة' : 'Zero VAT / Exempt'}
                      >
                        0% (No VAT)
                      </button>
                    </div>
                  </div>
                  <div className="relative">
                    <span className={`absolute ${isRtl ? 'right-4' : 'left-4'} top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs`}>AED</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={vatAmount !== undefined ? vatAmount : ''}
                      onChange={(e) => {
                        const newVat = Math.max(0, parseFloat(e.target.value) || 0);
                        setVatAmount(newVat);
                        setTotalPrice(parseFloat((totalAmount + newVat).toFixed(2)));
                      }}
                      placeholder="0.00"
                      className={`w-full ${isRtl ? 'pr-14 pl-4' : 'pl-14 pr-4'} py-3 bg-amber-50/40 border border-amber-200/70 focus:border-amber-500 rounded-xl text-xs font-bold text-amber-900 focus:outline-none transition-all shadow-xs`}
                    />
                  </div>
                </div>

                {/* Step 5: Total Price (VAT included) */}
                <div className="space-y-1.5 pt-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-emerald-800 font-mono flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <span className="w-4 h-4 rounded-full bg-emerald-200 text-emerald-900 text-[9px] font-bold flex items-center justify-center">5</span>
                      <span>{language === 'ar' ? 'السعر الإجمالي (شامل الضريبة)' : 'Total Price (VAT included)'} <span className="text-rose-500">*</span></span>
                    </span>
                    <span className="text-[9px] font-mono text-emerald-700 font-bold">
                      {language === 'ar' ? 'المبلغ النهائي المدفوع' : 'Final Payable Amount'}
                    </span>
                  </label>
                  <div className="relative">
                    <span className={`absolute ${isRtl ? 'right-4' : 'left-4'} top-1/2 -translate-y-1/2 text-emerald-700 font-black text-sm`}>AED</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={totalPrice || (totalAmount + vatAmount) || ''}
                      onChange={(e) => {
                        const newTot = Math.max(0, parseFloat(e.target.value) || 0);
                        setTotalPrice(newTot);
                        if (newTot >= totalAmount) {
                          setVatAmount(parseFloat((newTot - totalAmount).toFixed(2)));
                        }
                      }}
                      placeholder="0.00"
                      className={`w-full ${isRtl ? 'pr-14 pl-4' : 'pl-14 pr-4'} py-3.5 bg-emerald-50/60 border-2 border-emerald-300 focus:border-emerald-500 focus:bg-white rounded-xl text-lg font-black text-emerald-900 focus:outline-none transition-all shadow-sm`}
                    />
                  </div>
                </div>
              </div>

              {/* Vendor & Tax Number */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Vendor */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                    {t('vendorLabel')}
                  </label>
                  <input
                    type="text"
                    value={vendor}
                    onChange={(e) => setVendor(e.target.value)}
                    placeholder={language === 'ar' ? 'مثال: شركة أبوظبي الكيميائية' : 'e.g., ADNOC station / Local distributor'}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 focus:border-indigo-500 focus:bg-white rounded-xl text-xs font-medium focus:outline-none transition-all"
                  />
                </div>

                {/* Vendor Tax Registration Number (TRN) */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono flex items-center justify-between">
                    <span>{language === 'ar' ? 'الرقم الضريبي للمورد (TRN)' : 'Vendor Tax Number (TRN)'}</span>
                    <span className="text-[8px] text-slate-400 font-bold uppercase">UAE 15-Digit</span>
                  </label>
                  <input
                    type="text"
                    maxLength={15}
                    value={vendorTaxNumber}
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, ''); // Numeric only
                      setVendorTaxNumber(val);
                    }}
                    placeholder="e.g. 100254854500003"
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 focus:border-indigo-500 focus:bg-white rounded-xl text-xs font-semibold font-mono tracking-wider focus:outline-none transition-all"
                  />
                </div>
              </div>

              {/* Purchase Date */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                  {t('dateLabel')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 focus:border-indigo-500 focus:bg-white rounded-xl text-xs font-bold focus:outline-none transition-all"
                />
              </div>

              {/* Operational Notes */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                  {t('notesLabel')}
                </label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={language === 'ar' ? 'أي ملاحظات إضافية بخصوص المواد المشتراة...' : 'Any additional operational feedback regarding this procurement...'}
                  rows={3}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 focus:border-indigo-500 focus:bg-white rounded-xl text-xs font-medium focus:outline-none transition-all resize-none"
                />
              </div>

              {/* Submit Buttons */}
              <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row gap-3">
                <button
                  type="submit"
                  disabled={isSubmitting || !!duplicateMatch}
                  className="flex-1 py-3.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed disabled:shadow-none text-white font-extrabold text-xs uppercase tracking-widest rounded-xl transition cursor-pointer select-none text-center shadow-lg hover:shadow-indigo-500/10 flex items-center justify-center gap-2"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {language === 'ar' ? 'جاري الحفظ...' : 'Saving procurement record...'}
                    </>
                  ) : !!duplicateMatch ? (
                    <>
                      <X className="w-4 h-4 text-rose-500" />
                      {language === 'ar' ? 'فاتورة مكررة (تم حظر الحفظ)' : 'Duplicate Invoice (Blocked)'}
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      {language === 'ar' ? 'حفظ وتسجيل الفاتورة' : 'Save & Log Purchase'}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>

          {/* Invoice Attachment Zone */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-5">
              <div className="border-b border-slate-200 pb-3 flex justify-between items-center">
                <h3 className="text-xs font-black text-slate-900 uppercase tracking-widest">
                  {t('invoiceLabel')} <span className="text-rose-500">*</span>
                </h3>
                {invoiceFile && (
                  <button 
                    onClick={() => {
                      setInvoiceFile(null);
                      setInvoiceFileName('');
                      setInvoiceFileType('');
                      // Clear all auto-filled/form fields as requested
                      setProductName('');
                      setQuantity(1);
                      setPrice(0);
                      setTotalAmount(0);
                      setVatAmount(0);
                      setTotalPrice(0);
                      setVendor('');
                      setVendorTaxNumber('');
                      setCategory('Cleaning Supplies');
                      setNotes('');
                      setAiAnalysisStatus(null);
                      setFormError(null);
                    }}
                    className="p-1 hover:bg-rose-50 text-rose-500 hover:text-rose-700 rounded-lg transition"
                    title={language === 'ar' ? 'إزالة الفاتورة' : 'Remove Invoice'}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* AI auto-extraction loader */}
              {isAiAnalyzing && (
                <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-4 flex items-center gap-3">
                  <Loader2 className="w-5 h-5 text-indigo-600 animate-spin shrink-0" />
                  <div className="space-y-0.5">
                    <p className="text-[11px] font-black text-indigo-900 uppercase tracking-wide">
                      {language === 'ar' ? 'تحليل ذكي للفاتورة...' : 'Smart Receipt Processing...'}
                    </p>
                    <p className="text-[9px] text-indigo-600 font-semibold leading-relaxed">
                      {language === 'ar' ? 'يرجى الانتظار، جاري استخراج البيانات بالذكاء الاصطناعي وتعبئتها تلقائياً...' : 'Automatically analyzing invoice and extracting transaction details...'}
                    </p>
                  </div>
                </div>
              )}

              {/* AI extraction status banner */}
              {!isAiAnalyzing && aiAnalysisStatus && (
                <div className={`rounded-2xl p-3.5 border flex items-start gap-2.5 text-xs ${
                  aiAnalysisStatus.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}>
                  {aiAnalysisStatus.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  )}
                  <span className="text-[11px] font-semibold leading-snug">{aiAnalysisStatus.message}</span>
                </div>
              )}

              {/* Drag/Drop and File Selector Zone */}
              {!isCameraActive && !invoiceFile && (
                <div 
                  onDragOver={handleDragOver}
                  onDrop={handleDrop}
                  className="border-2 border-dashed border-slate-300 hover:border-indigo-400 bg-slate-50 hover:bg-indigo-50/20 rounded-2xl p-8 text-center space-y-4 transition-all duration-200 group"
                >
                  <UploadCloud className="w-10 h-10 mx-auto text-slate-400 group-hover:text-indigo-500 transition-colors" />
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-slate-800">{t('uploadFile')}</p>
                    <p className="text-[10px] text-slate-400 font-medium">
                      {language === 'ar'
                        ? 'صور (PNG, JPEG, WEBP) حتى 15 ميجابايت • PDF حتى 700 كيلوبايت'
                        : 'Images (PNG, JPEG, WEBP) up to 15MB • PDF up to 700KB'}
                    </p>
                  </div>
                  
                  <label className="inline-block px-4 py-2 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl text-[10px] font-black uppercase tracking-wider text-slate-700 cursor-pointer shadow-sm transition-all">
                    {language === 'ar' ? 'تصفح الملفات' : 'Browse Files'}
                    <input 
                      type="file" 
                      accept="image/*,application/pdf"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </label>

                  <div className="relative flex py-2 items-center">
                    <div className="flex-grow border-t border-slate-200"></div>
                    <span className="flex-shrink mx-3 text-[9px] font-black uppercase tracking-widest text-slate-400 font-mono">OR</span>
                    <div className="flex-grow border-t border-slate-200"></div>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <input 
                      ref={nativeCameraInputRef}
                      type="file" 
                      accept="image/*" 
                      capture="environment" 
                      className="hidden" 
                      onChange={(e) => handleNativeCameraCapture(e, false)} 
                    />

                    <button
                      type="button"
                      onClick={() => nativeCameraInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-[10px] font-black uppercase tracking-widest rounded-xl transition cursor-pointer shadow-md active:scale-95"
                      title={language === 'ar' ? 'التقاط صورة عالية الدقة بكاميرا الهاتف (4K/HD)' : 'High-Res Native Camera App (12-48MP)'}
                    >
                      <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                      {language === 'ar' ? 'كاميرا الهاتف فائقة الدقة (HD)' : 'Ultra-HD Phone Camera'}
                    </button>

                    <button
                      type="button"
                      onClick={startCamera}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-black uppercase tracking-widest rounded-xl transition cursor-pointer shadow-md active:scale-95"
                    >
                      <Camera className="w-3.5 h-3.5 text-indigo-400" />
                      {t('takePhoto')}
                    </button>
                  </div>
                </div>
              )}

              {/* Custom HTML5 Video Stream Capture Zone */}
              {isCameraActive && (
                <div className="relative bg-slate-950 rounded-2xl border border-slate-800 overflow-hidden flex flex-col shadow-2xl transition-all duration-300">
                  {cameraError && (
                    <div className="absolute inset-0 bg-slate-950/95 z-40 flex flex-col justify-center items-center p-4 text-center space-y-3 text-rose-400">
                      <AlertTriangle className="w-8 h-8 text-rose-500" />
                      <p className="text-xs font-semibold">{cameraError}</p>
                      <button
                        onClick={stopCamera}
                        className="px-4 py-2 bg-slate-800 text-white text-[10px] font-bold uppercase tracking-wider rounded-lg transition"
                      >
                        {language === 'ar' ? 'إغلاق' : 'Close'}
                      </button>
                    </div>
                  )}

                  {/* Top Control Bar (Flash, Torch and Focus Status) */}
                  <div className="absolute top-0 inset-x-0 h-12 bg-gradient-to-b from-slate-950/90 to-transparent z-30 px-3 flex items-center justify-between gap-2">
                    {/* Flash & Torch Controls */}
                    <div className="flex items-center gap-1.5 bg-slate-900/85 backdrop-blur-md px-2.5 py-1.5 rounded-full border border-slate-800/80 shadow-md">
                      <button
                        type="button"
                        onClick={() => {
                          setFlashMode(flashMode === 'always' ? 'off' : 'always');
                          triggerFocus();
                        }}
                        className={`flex items-center gap-1 px-2 py-1 rounded-full text-[9px] font-black uppercase tracking-wider transition-all ${
                          flashMode === 'always'
                            ? 'bg-amber-500 text-slate-950 shadow-sm shadow-amber-500/20'
                            : 'bg-slate-800 text-slate-400 hover:text-white'
                        }`}
                        title={language === 'ar' ? 'تشغيل/إيقاف الفلاش عند الالتقاط' : 'Toggle flash on capture'}
                      >
                        {flashMode === 'always' ? (
                          <>
                            <Zap className="w-3 h-3 text-slate-950 fill-slate-950" />
                            <span>{language === 'ar' ? 'فلاش: تشغيل' : 'Flash: On'}</span>
                          </>
                        ) : (
                          <>
                            <ZapOff className="w-3 h-3" />
                            <span>{language === 'ar' ? 'فلاش: إيقاف' : 'Flash: Off'}</span>
                          </>
                        )}
                      </button>

                      {/* Continuous helper torch light button (if available) */}
                      {isTorchAvailable && (
                        <button
                          type="button"
                          onClick={toggleTorch}
                          className={`p-1 rounded-full transition-all ${
                            isTorchOn 
                              ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' 
                              : 'text-slate-400 hover:text-white hover:bg-slate-800'
                          }`}
                          title={language === 'ar' ? 'تشغيل الكشاف المستمر' : 'Toggle continuous light helper'}
                        >
                          <Zap className={`w-3.5 h-3.5 ${isTorchOn ? 'animate-pulse' : ''}`} />
                        </button>
                      )}
                    </div>

                    {/* Status Pill */}
                    <div className="bg-slate-900/80 backdrop-blur-md px-3 py-1.5 rounded-full border border-slate-800/80 shadow-md flex items-center gap-1.5">
                      <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-ping"></div>
                      <span className="text-[8px] font-black uppercase tracking-widest text-emerald-400 font-mono">
                        {language === 'ar' ? 'ضبط بؤري نشط' : 'Autofocus Active'}
                      </span>
                    </div>
                  </div>

                  {/* Main Interactive Video Area (Portrait Aspect 3:4 for vertical documents) */}
                  <div 
                    ref={cameraContainerRef}
                    onClick={(e) => triggerFocus(e.clientX, e.clientY)}
                    className="relative aspect-[3/4] bg-black flex items-center justify-center overflow-hidden cursor-crosshair group"
                    title={language === 'ar' ? 'انقر لتحديد التركيز' : 'Tap to refocus camera'}
                  >
                    <video 
                      ref={videoRef}
                      playsInline
                      muted
                      className="w-full h-full object-cover select-none pointer-events-none"
                    />

                    {/* Document Alignment corner bracket guides */}
                    <div className="absolute inset-0 pointer-events-none p-6 flex flex-col justify-between z-10">
                      <div className="flex justify-between">
                        <div className="w-6 h-6 border-t-2 border-l-2 border-indigo-400/90 rounded-tl-lg"></div>
                        <div className="w-6 h-6 border-t-2 border-r-2 border-indigo-400/90 rounded-tr-lg"></div>
                      </div>
                      {/* Grid Lines for alignment */}
                      <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 pointer-events-none">
                        <div className="border-r border-b border-white/5"></div>
                        <div className="border-r border-b border-white/5"></div>
                        <div className="border-b border-white/5"></div>
                        <div className="border-r border-b border-white/5"></div>
                        <div className="border-r border-b border-white/5"></div>
                        <div className="border-b border-white/5"></div>
                        <div className="border-r border-white/5"></div>
                        <div className="border-r border-white/5"></div>
                        <div></div>
                      </div>
                      <div className="flex justify-between">
                        <div className="w-6 h-6 border-b-2 border-l-2 border-indigo-400/90 rounded-bl-lg"></div>
                        <div className="w-6 h-6 border-b-2 border-r-2 border-indigo-400/90 rounded-br-lg"></div>
                      </div>
                    </div>

                    {/* Focus hint overlay */}
                    <div className="absolute bottom-3 inset-x-0 text-center pointer-events-none select-none z-10">
                      <span className="bg-slate-950/75 backdrop-blur-sm px-2.5 py-1.5 rounded-full text-[8px] font-black uppercase tracking-widest text-slate-300 font-mono border border-slate-800/40 shadow-md">
                        {language === 'ar' ? 'انقر على الشاشة لضبط التركيز يدوياً' : 'Tap screen to refocus'}
                      </span>
                    </div>

                    {/* Tap-To-Focus High-Fidelity Indicator Animation */}
                    {focusPoint && (
                      <div 
                        className="absolute pointer-events-none select-none -translate-x-1/2 -translate-y-1/2 z-30"
                        style={{ top: focusPoint.y, left: focusPoint.x }}
                      >
                        {/* Target Box */}
                        <div className={`w-12 h-12 border border-dashed rounded-lg transition-all duration-300 ${
                          isFocusing 
                            ? 'border-amber-400 scale-125 animate-spin' 
                            : 'border-emerald-400 scale-100'
                        }`} />
                        {/* Core pulsing dot */}
                        <div className={`absolute inset-0 m-auto w-2 h-2 rounded-full transition-all duration-300 ${
                          isFocusing ? 'bg-amber-400 scale-150 animate-ping' : 'bg-emerald-400 scale-100'
                        }`} />
                        {/* Target ticks */}
                        <Target className={`w-6 h-6 absolute inset-0 m-auto text-emerald-400 opacity-60 transition-transform duration-300 ${isFocusing ? 'rotate-45 text-amber-400' : 'rotate-0'}`} />
                      </div>
                    )}

                    {/* Software/Physical Flash White Strobe Overlay */}
                    {showVisualFlash && (
                      <div className="absolute inset-0 bg-white z-50 animate-[ping_0.2s_ease-out_infinite]" />
                    )}
                  </div>

                  {/* Bottom Native-Feeling Controls Bar */}
                  <div className="p-5 bg-slate-950 border-t border-slate-900 flex justify-between items-center px-6">
                    {/* Left: Cancel button */}
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="text-slate-400 hover:text-white text-[11px] font-black uppercase tracking-widest transition cursor-pointer py-2 px-3 hover:bg-slate-900 rounded-xl active:scale-95"
                    >
                      {language === 'ar' ? 'إلغاء' : 'Cancel'}
                    </button>
                    
                    {/* Center: Large Shutter circular button */}
                    <button
                      type="button"
                      onClick={capturePhoto}
                      className="w-16 h-16 bg-white hover:bg-slate-100 rounded-full flex items-center justify-center border-4 border-slate-950 ring-2 ring-white transition-all transform active:scale-90 cursor-pointer shadow-xl relative group"
                      title={language === 'ar' ? 'التقاط الصورة' : 'Take photo'}
                    >
                      <span className="absolute inset-1.5 bg-indigo-600 rounded-full group-active:scale-90 transition-transform"></span>
                      <Camera className="w-5 h-5 text-white relative z-10" />
                    </button>

                    {/* Right: Switch camera lens if multiple cameras exist, else balance spacer */}
                    {availableCameras.length > 1 ? (
                      <button
                        type="button"
                        onClick={switchCamera}
                        className="w-10 h-10 bg-slate-900 hover:bg-slate-800 border border-slate-800 text-white rounded-full flex items-center justify-center transition active:scale-95 shadow-md"
                        title={language === 'ar' ? 'تبديل الكاميرا' : 'Switch Lens'}
                      >
                        <RotateCw className="w-4 h-4 text-indigo-400" />
                      </button>
                    ) : (
                      <div className="w-10 h-10" /> // Layout spacer
                    )}
                  </div>
                </div>
              )}

              {/* Attachment Preview Card */}
              {invoiceFile && (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-4">
                  {invoiceFileType.startsWith('image/') ? (
                    <div className="relative rounded-xl border border-slate-200 overflow-hidden aspect-[4/3] bg-white flex items-center justify-center shadow-inner group">
                      <img 
                        src={invoiceFile} 
                        alt="Invoice attachment preview" 
                        className="max-h-full max-w-full object-contain"
                      />
                      <div className="absolute inset-0 bg-slate-950/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <button
                          type="button"
                          onClick={() => setActiveInvoice({
                            file: invoiceFile,
                            name: invoiceFileName,
                            type: invoiceFileType,
                            product: productName || 'Preview'
                          })}
                          className="p-2.5 bg-white text-slate-800 rounded-xl shadow-lg transform scale-90 group-hover:scale-100 transition"
                        >
                          <Eye className="w-4 h-4 text-indigo-600" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="p-6 bg-white rounded-xl border border-slate-200 flex flex-col items-center justify-center text-center space-y-3 shadow-inner">
                      <div className="p-3.5 bg-rose-50 text-rose-500 rounded-2xl border border-rose-100">
                        <FileText className="w-8 h-8" />
                      </div>
                      <div className="space-y-0.5">
                        <p className="text-xs font-extrabold text-slate-800 truncate max-w-[200px]" title={invoiceFileName}>
                          {invoiceFileName}
                        </p>
                        <p className="text-[9px] text-slate-400 uppercase font-bold font-mono tracking-wider">PDF DOCUMENT</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveInvoice({
                          file: invoiceFile,
                          name: invoiceFileName,
                          type: invoiceFileType,
                          product: productName || 'Preview'
                        })}
                        className="px-4 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10px] font-black uppercase tracking-wider rounded-xl transition"
                      >
                        {t('viewInvoice')}
                      </button>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className="truncate max-w-[150px] font-medium" title={invoiceFileName}>{invoiceFileName}</span>
                    <span className="font-mono text-[9px] uppercase font-bold tracking-wider px-2 py-0.5 bg-slate-200/60 rounded text-slate-600">
                      {invoiceFileType.split('/')[1] || 'FILE'}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={isAiAnalyzing}
                    onClick={() => runAiAnalysis(invoiceFile, invoiceFileType)}
                    className="w-full py-2.5 px-3 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 text-indigo-700 border border-indigo-200 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-2 transition cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                    <span>{language === 'ar' ? 'إعادة قراءة الفاتورة وتعبئة الحقول' : 'Re-scan Invoice & Auto-Fill'}</span>
                  </button>
                </div>
              )}

              {/* Environmental/Mandatory Notice */}
              <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl text-[10px] font-medium leading-relaxed text-slate-400 space-y-2">
                <p className="font-bold text-slate-600 uppercase tracking-wide">
                  {language === 'ar' ? 'ملاحظة هامة للاسترداد والتدقيق:' : 'Mandatory Auditor Covenant:'}
                </p>
                <p>
                  {language === 'ar'
                    ? 'بموجب إرشادات التدقيق المالي لبلدية العين لعام 2026، يجب أن ترفق جميع مستندات الشراء بفاتورة رسمية صالحة (صورة أو PDF). لن يتم قبول أي قيود مجهولة المصدر دون سند فاتورة قانوني.'
                    : 'In compliance with Al Ain environmental regulatory and municipal auditing guidelines 2026, all consumable and suction fleet procurement must bundle a clear invoice capture. Shadow ledger modifications are strictly prohibited.'}
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : activeTab === 'inventory' ? (
        /* Inventory / Job Stock View */
        <div className="space-y-6">
          {/* Low Stock Banner Alert */}
          {lowStockCount > 0 && (
            <div className="p-4 bg-amber-50 border border-amber-200/80 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs animate-fade-in">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-amber-500 text-white rounded-xl shrink-0 shadow-xs">
                  <AlertTriangle className="w-5 h-5 animate-bounce" />
                </div>
                <div>
                  <p className="text-xs font-bold text-amber-950 uppercase tracking-wider font-mono">
                    {language === 'ar' ? 'تنبيه انخفاض مخزون المستلزمات' : 'Low Job Stock Alert'}
                  </p>
                  <p className="text-[11px] text-amber-800 font-medium leading-relaxed">
                    {language === 'ar'
                      ? `وصل رصيد (${lowStockCount}) من المستلزمات إلى الحد الأدنى التشغيلي (${lowStockItems.map(i => i.arabicName || i.name).join(', ')}). يُرجى الترتيب لإعادة التزويد.`
                      : `${lowStockCount} item(s) are at or below minimum threshold (${lowStockItems.map(i => i.name).join(', ')}). Please arrange reorder.`}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Inventory Filter Bar & Add Item Trigger */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              
              {/* Search Input */}
              <div className="relative flex-1">
                <Search className={`absolute ${isRtl ? 'right-3.5' : 'left-3.5'} top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400`} />
                <input
                  type="text"
                  value={inventorySearch}
                  onChange={(e) => setInventorySearch(e.target.value)}
                  placeholder={language === 'ar' ? 'بحث باسم المستلزم (أكياس، قفازات، كلور...)' : 'Search consumable (bags, gloves, chlorine...)'}
                  className={`w-full ${isRtl ? 'pr-10 pl-4' : 'pl-10 pr-4'} py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:bg-white focus:border-indigo-500 transition-all`}
                />
              </div>

              {/* Category Filter */}
              <div className="w-full lg:w-48">
                <select
                  value={inventoryCategoryFilter}
                  onChange={(e) => setInventoryCategoryFilter(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:bg-white focus:border-indigo-500 transition-all"
                >
                  <option value="all">{language === 'ar' ? 'جميع الفئات' : 'All Categories'}</option>
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              {/* Stock Status Filter */}
              <div className="w-full lg:w-44">
                <select
                  value={inventoryStatusFilter}
                  onChange={(e) => setInventoryStatusFilter(e.target.value as any)}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:bg-white focus:border-indigo-500 transition-all"
                >
                  <option value="all">{language === 'ar' ? 'جميع الحالات' : 'All Stock Levels'}</option>
                  <option value="good">{language === 'ar' ? 'مخزون كافٍ' : 'Good Stock'}</option>
                  <option value="low">{language === 'ar' ? 'منخفض / منتهي' : 'Low / Out of Stock'}</option>
                </select>
              </div>

              {/* Actions: Clear All & Add New Consumable Item */}
              <div className="flex items-center gap-2">
                {inventoryItems.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearAllInventory}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs uppercase tracking-wider rounded-xl transition cursor-pointer shrink-0 active:scale-95"
                    title={language === 'ar' ? 'مسح وتفريغ كافة عناصر المخزون' : 'Clear all inventory items'}
                  >
                    <Trash2 className="w-4 h-4 text-rose-600" />
                    <span>{language === 'ar' ? 'تفريغ المخزون' : 'Clear All'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setEditingInventoryItem(null);
                    resetInventoryForm();
                    setShowAddInventoryModal(true);
                  }}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl shadow-sm transition cursor-pointer shrink-0 active:scale-95"
                >
                  <PackagePlus className="w-4 h-4" />
                  <span>{language === 'ar' ? '+ إضافة مستلزم للمخزون' : '+ Add Consumable Item'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Inventory Grid List */}
          {inventoryLoading ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center text-slate-400 font-mono text-xs flex flex-col items-center justify-center space-y-3">
              <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
              <span>{language === 'ar' ? 'جاري تحميل قائمة المخزون...' : 'Loading job stock inventory...'}</span>
            </div>
          ) : filteredInventory.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-4 max-w-2xl mx-auto">
              <Boxes className="w-12 h-12 text-indigo-400 mx-auto" />
              <div className="space-y-2">
                <p className="text-sm font-extrabold text-slate-800">
                  {language === 'ar' ? 'مخزون المستلزمات والعهد فارغ حالياً' : 'Job Stock Inventory is Currently Empty'}
                </p>
                <p className="text-xs text-slate-500 max-w-lg mx-auto leading-relaxed">
                  {language === 'ar'
                    ? 'يتم إضافة وتحديث عناصر المخزون تلقائياً بمجرد تسجيل أي فاتورة جديدة في "سجل الفواتير والمشتريات". يمكنك أيضاً إضافة عناصر يدوياً باستخدام الزر أعلاه.'
                    : 'Inventory items are added and restocked automatically whenever a new purchase invoice is logged in the Purchase Log. You can also add items manually using the button above.'}
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredInventory.map((item) => {
                const isLow = item.quantity <= item.minThreshold;
                const isCritical = item.quantity <= 0;

                return (
                  <div 
                    key={item.id}
                    className={`bg-white rounded-3xl border transition-all duration-200 p-6 flex flex-col justify-between space-y-5 shadow-xs hover:shadow-md ${
                      isCritical 
                        ? 'border-rose-300 ring-2 ring-rose-500/10 bg-rose-50/10' 
                        : isLow 
                          ? 'border-amber-300 ring-2 ring-amber-500/10 bg-amber-50/10' 
                          : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="space-y-3">
                      {/* Header row: category + stock status badge */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2.5 py-1 bg-slate-100 text-slate-700 text-[10px] font-extrabold uppercase tracking-wider rounded-lg border border-slate-200/60">
                          {item.category}
                        </span>

                        {isCritical ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-rose-100 text-rose-800 text-[10px] font-black uppercase tracking-wider rounded-lg border border-rose-200 whitespace-nowrap">
                            <AlertCircle className="w-3 h-3 text-rose-600" />
                            {language === 'ar' ? 'نفذ المخزون' : 'Out of Stock'}
                          </span>
                        ) : isLow ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-100 text-amber-800 text-[10px] font-black uppercase tracking-wider rounded-lg border border-amber-200">
                            <AlertTriangle className="w-3 h-3 text-amber-600" />
                            {language === 'ar' ? 'مخزون منخفض' : 'Low Stock Alert'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 text-emerald-700 text-[10px] font-black uppercase tracking-wider rounded-lg border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            {language === 'ar' ? 'متوفر' : 'In Stock'}
                          </span>
                        )}
                      </div>

                      {/* Title & Arabic Title */}
                      <div>
                        <h3 className="text-base font-extrabold text-slate-900 leading-snug">
                          {item.name}
                        </h3>
                        {item.arabicName && (
                          <p className="text-xs font-semibold text-slate-500 font-arabic mt-0.5" dir="rtl">
                            {item.arabicName}
                          </p>
                        )}
                      </div>

                      {/* Quantity & Lifespan Highlight */}
                      <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 space-y-3">
                        <div className="flex items-baseline justify-between">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 font-mono">
                            {language === 'ar' ? 'الكمية المتاحة' : 'Current Quantity'}
                          </span>
                          <div className="text-right">
                            <span className="text-2xl font-black text-slate-900 font-mono">
                              {item.quantity.toLocaleString()}
                            </span>
                            <span className="text-xs font-bold text-slate-500 ml-1">
                              {item.unit}
                            </span>
                          </div>
                        </div>

                        {/* Estimated Lifespan / Duration */}
                        <div className="pt-2.5 border-t border-slate-200/60 flex items-center gap-2 text-xs font-bold text-indigo-900 bg-indigo-50/60 p-2.5 rounded-xl border border-indigo-100/60">
                          <Clock className="w-4 h-4 text-indigo-600 shrink-0" />
                          <div className="flex-1">
                            <span className="block text-[9px] uppercase tracking-wider text-indigo-500 font-mono font-black">
                              {language === 'ar' ? 'المدة التقديرية للاستهلاك:' : 'Est. Usage Lifespan:'}
                            </span>
                            <span className="text-xs font-extrabold text-indigo-950">
                              {item.estimatedLifespan}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Notes & Last updated */}
                      {item.notes && (
                        <p className="text-xs text-slate-500 font-medium leading-relaxed bg-slate-50/50 p-2.5 rounded-xl border border-slate-100">
                          {item.notes}
                        </p>
                      )}

                      <div className="text-[10px] text-slate-400 font-mono flex items-center justify-between pt-1">
                        <span>{language === 'ar' ? 'الحد الأدنى:' : 'Min Threshold:'} {item.minThreshold} {item.unit}</span>
                        {item.lastRestocked && (
                          <span>{language === 'ar' ? 'تاريخ التحديث:' : 'Updated:'} {item.lastRestocked}</span>
                        )}
                      </div>
                    </div>

                    {/* Action Buttons Footer */}
                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-1">
                        {/* Deduct / Record Use button */}
                        <button
                          type="button"
                          onClick={() => {
                            setStockAdjustItem(item);
                            setStockAdjustType('deduct');
                            setStockAdjustAmount(1);
                            setStockAdjustReason('');
                          }}
                          className="flex-1 py-2 px-3 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl font-black text-[11px] uppercase tracking-wider transition flex items-center justify-center gap-1 cursor-pointer active:scale-95"
                          title={language === 'ar' ? 'تسجيل استهلاك كمية من المستلزم' : 'Record usage / deduct stock'}
                        >
                          <Minus className="w-3.5 h-3.5" />
                          <span>{language === 'ar' ? 'استهلاك' : 'Use'}</span>
                        </button>

                        {/* Restock button */}
                        <button
                          type="button"
                          onClick={() => {
                            setStockAdjustItem(item);
                            setStockAdjustType('add');
                            setStockAdjustAmount(10);
                            setStockAdjustReason('');
                          }}
                          className="flex-1 py-2 px-3 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl font-black text-[11px] uppercase tracking-wider transition flex items-center justify-center gap-1 cursor-pointer active:scale-95"
                          title={language === 'ar' ? 'إعادة تزويد أو إضافة كمية' : 'Restock / add stock'}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{language === 'ar' ? 'تزويد' : 'Restock'}</span>
                        </button>
                      </div>

                      {/* Edit & Delete */}
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleEditInventoryItem(item)}
                          className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                          title={language === 'ar' ? 'تعديل بيانات المستلزم' : 'Edit item details'}
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteInventoryItem(item.id)}
                          className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition cursor-pointer"
                          title={language === 'ar' ? 'حذف من المخزون' : 'Delete item'}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : activeTab === 'invoice_history' ? (
        /* Registered Invoice History Archive Tab */
        <div className="space-y-6">
          {/* Top Banner Notice */}
          <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-6 text-white border border-indigo-900/50 shadow-xl relative overflow-hidden">
            <div className="absolute top-0 right-0 w-80 h-80 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                  <Lock className="w-3.5 h-3.5 text-amber-300" />
                  <span>{language === 'ar' ? 'أرشيف موثق ومحمي برمز المرور' : 'Passcode-Secured Invoice Archive'}</span>
                </div>
                <h3 className="text-xl md:text-2xl font-black tracking-tight text-white">
                  {language === 'ar' ? 'أرشيف الفواتير المدخلة والمسجلة' : 'Registered Invoice History & Archive'}
                </h3>
                <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
                  {language === 'ar'
                    ? 'أرشيف زمني شامل لكافة فواتير المشتريات والمصروفات المسجلة. جميع عمليات (التعديل، الحذف، التنزيل) محمية ومقيدة برمز المرور السري ويتم تدوينها بشكل دائم في سجل تدقيق IT Desk.'
                    : 'Complete chronological archive of all registered procurement and expense invoices. All actions (Edit, Delete, Download) strictly enforce 4-digit passcode verification and permanent IT audit logging.'}
                </p>
              </div>

              {/* Security Shield Stats Badge */}
              <div className="p-4 bg-white/5 border border-white/10 rounded-2xl flex items-center gap-3.5 backdrop-blur-sm shrink-0">
                <div className="p-3 bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-xl">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <div className="text-left">
                  <span className="block text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                    {language === 'ar' ? 'حماية التدقيق' : 'Audit Clearance'}
                  </span>
                  <span className="block text-sm font-black text-emerald-400 font-mono">
                    100% {language === 'ar' ? 'مشفر برمز المرور' : 'PIN Protected'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Metrics Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 font-mono block">
                {language === 'ar' ? 'إجمالي الفواتير المسجلة' : 'Total Registered Invoices'}
              </span>
              <p className="text-2xl font-black text-slate-900 font-mono">
                {userAccessibleExpenses.length}
              </p>
              <span className="text-[10px] text-slate-400">
                {language === 'ar' ? 'سجلات محفوظة في الأرشيف' : 'Archived purchase records'}
              </span>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-indigo-500 font-mono block">
                {language === 'ar' ? 'إجمالي المبالغ المفَوْترة' : 'Cumulative Invoiced Spend'}
              </span>
              <p className="text-2xl font-black text-indigo-700 font-mono">
                {userAccessibleExpenses.reduce((sum, e) => sum + (e.totalPrice ?? (e.vatAmount ? e.totalAmount + e.vatAmount : e.totalAmount)), 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-xs font-bold text-slate-500">AED</span>
              </p>
              <span className="text-[10px] text-slate-400">
                {language === 'ar' ? 'شاملة ضريبة القيمة المضافة 5%' : 'Inclusive of 5% UAE VAT'}
              </span>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-600 font-mono block">
                {language === 'ar' ? 'فواتير بمرفقات عالية الدقة' : 'High-Res Invoices Stored'}
              </span>
              <p className="text-2xl font-black text-emerald-700 font-mono">
                {userAccessibleExpenses.filter(e => !!e.invoiceFile).length}
              </p>
              <span className="text-[10px] text-slate-400">
                {language === 'ar' ? 'جاهزة للمعاينة والتنزيل الآمن' : 'Ready for secure download'}
              </span>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-purple-600 font-mono block">
                {language === 'ar' ? 'متوسط قيمة الفاتورة' : 'Average Invoice Value'}
              </span>
              <p className="text-2xl font-black text-purple-700 font-mono">
                {(userAccessibleExpenses.length > 0 ? (userAccessibleExpenses.reduce((sum, e) => sum + e.totalAmount, 0) / userAccessibleExpenses.length) : 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-xs font-bold text-slate-500">AED</span>
              </p>
              <span className="text-[10px] text-slate-400">
                {language === 'ar' ? 'لكل عملية شراء مسجلة' : 'Per registered transaction'}
              </span>
            </div>
          </div>

          {/* Archive Search & Filter Bar */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 space-y-4">
            <div className="flex flex-col md:flex-row items-center justify-between gap-3">
              {/* Search */}
              <div className="relative flex-1 w-full">
                <Search className={`absolute ${isRtl ? 'right-3.5' : 'left-3.5'} top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400`} />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder={language === 'ar' ? 'بحث برقم الفاتورة، اسم المورد، الصنف، اسم المسجل، أو TRN...' : 'Search by Invoice #, Vendor, Item, Submitter, or TRN...'}
                  className={`w-full ${isRtl ? 'pr-10 pl-4' : 'pl-10 pr-4'} py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:bg-white focus:border-indigo-500 transition-all`}
                />
              </div>

              {/* Category Filter */}
              <div className="w-full md:w-52">
                <select
                  value={historyCategoryFilter}
                  onChange={(e) => setHistoryCategoryFilter(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:bg-white focus:border-indigo-500 transition-all cursor-pointer"
                >
                  <option value="all">{language === 'ar' ? 'جميع الفئات التصنيفية' : 'All Categories'}</option>
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              {/* Sort Order */}
              <div className="w-full md:w-56">
                <select
                  value={historySortOrder}
                  onChange={(e) => setHistorySortOrder(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:bg-white focus:border-indigo-500 transition-all cursor-pointer"
                >
                  <option value="newest">{language === 'ar' ? 'الأحدث تاريخاً أولاً' : 'Newest Purchase First'}</option>
                  <option value="oldest">{language === 'ar' ? 'الأقدم تاريخاً أولاً' : 'Oldest Purchase First'}</option>
                  <option value="amount_desc">{language === 'ar' ? 'الأعلى قيمة (AED)' : 'Highest Amount (AED)'}</option>
                  <option value="amount_asc">{language === 'ar' ? 'الأقل قيمة (AED)' : 'Lowest Amount (AED)'}</option>
                </select>
              </div>
            </div>
          </div>

          {/* Archived Invoices Chronological Cards */}
          {userAccessibleExpenses.filter((expense) => {
            const matchesSearch = 
              expense.productName.toLowerCase().includes(historySearch.toLowerCase()) ||
              (expense.vendor || '').toLowerCase().includes(historySearch.toLowerCase()) ||
              (expense.vendorTaxNumber || '').toLowerCase().includes(historySearch.toLowerCase()) ||
              (expense.id || '').toLowerCase().includes(historySearch.toLowerCase()) ||
              expense.submittedBy.toLowerCase().includes(historySearch.toLowerCase());
            const matchesCategory = historyCategoryFilter === 'all' || expense.category === historyCategoryFilter;
            return matchesSearch && matchesCategory;
          }).length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-4 max-w-2xl mx-auto">
              <History className="w-12 h-12 text-slate-300 mx-auto" />
              <div className="space-y-1.5">
                <p className="text-sm font-extrabold text-slate-800">
                  {language === 'ar' ? 'لا توجد فواتير مسجلة مطابقة للبحث' : 'No Registered Invoices Found'}
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                  {language === 'ar'
                    ? 'لم يتم العثور على أي فواتير مسجلة تطابق الفلاتر المحددة. يمكنك إضافة أول فاتورة باستخدام زر تسجيل المشتريات.'
                    : 'No registered invoices matched your criteria. You can register a new invoice using "+ Log Consumable / Purchase".'}
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {userAccessibleExpenses
                .filter((expense) => {
                  const matchesSearch = 
                    expense.productName.toLowerCase().includes(historySearch.toLowerCase()) ||
                    (expense.vendor || '').toLowerCase().includes(historySearch.toLowerCase()) ||
                    (expense.vendorTaxNumber || '').toLowerCase().includes(historySearch.toLowerCase()) ||
                    (expense.id || '').toLowerCase().includes(historySearch.toLowerCase()) ||
                    expense.submittedBy.toLowerCase().includes(historySearch.toLowerCase());
                  const matchesCategory = historyCategoryFilter === 'all' || expense.category === historyCategoryFilter;
                  return matchesSearch && matchesCategory;
                })
                .sort((a, b) => {
                  if (historySortOrder === 'newest') return new Date(b.purchaseDate).getTime() - new Date(a.purchaseDate).getTime();
                  if (historySortOrder === 'oldest') return new Date(a.purchaseDate).getTime() - new Date(b.purchaseDate).getTime();
                  if (historySortOrder === 'amount_desc') {
                    const amtA = a.totalPrice ?? (a.vatAmount ? a.totalAmount + a.vatAmount : a.totalAmount);
                    const amtB = b.totalPrice ?? (b.vatAmount ? b.totalAmount + b.vatAmount : b.totalAmount);
                    return amtB - amtA;
                  }
                  if (historySortOrder === 'amount_asc') {
                    const amtA = a.totalPrice ?? (a.vatAmount ? a.totalAmount + a.vatAmount : a.totalAmount);
                    const amtB = b.totalPrice ?? (b.vatAmount ? b.totalAmount + b.vatAmount : b.totalAmount);
                    return amtA - amtB;
                  }
                  return 0;
                })
                .map((expense, index) => {
                  const vatAmount = expense.vatAmount !== undefined ? expense.vatAmount : (expense.totalPrice ? Math.max(0, parseFloat((expense.totalPrice - expense.totalAmount).toFixed(2))) : parseFloat((expense.totalAmount * (5 / 105)).toFixed(2)));
                  const totalPaid = expense.totalPrice ?? (expense.vatAmount !== undefined ? parseFloat((expense.totalAmount + expense.vatAmount).toFixed(2)) : expense.totalAmount);
                  const subtotal = expense.vatAmount !== undefined ? expense.totalAmount : (expense.totalPrice ? parseFloat((expense.totalPrice - vatAmount).toFixed(2)) : parseFloat((expense.totalAmount - vatAmount).toFixed(2)));
                  return (
                    <div
                      key={expense.id || index}
                      className="bg-white rounded-3xl border border-slate-200 hover:border-indigo-300 shadow-xs hover:shadow-md transition-all p-5 md:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6 group"
                    >
                      {/* Left: Receipt Thumbnail + Core Metadata */}
                      <div className="flex items-start gap-4">
                        {/* Receipt Thumbnail Frame */}
                        <div className="relative shrink-0 w-20 h-24 rounded-2xl border border-slate-200 overflow-hidden bg-slate-900 flex items-center justify-center group-hover:border-indigo-400 transition shadow-inner">
                          {expense.invoiceFile && expense.invoiceFileType?.startsWith('image/') ? (
                            <>
                              <img
                                src={expense.invoiceFile}
                                alt={expense.productName}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                              <button
                                type="button"
                                onClick={() => setActiveInvoice({
                                  file: expense.invoiceFile,
                                  name: expense.invoiceFileName || 'invoice.jpg',
                                  type: expense.invoiceFileType || 'image/jpeg',
                                  product: expense.productName
                                })}
                                className="absolute inset-0 bg-slate-950/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white cursor-pointer"
                                title={language === 'ar' ? 'معاينة بالحجم الكامل' : 'Zoom High-Res Receipt'}
                              >
                                <Eye className="w-5 h-5 text-indigo-300" />
                              </button>
                            </>
                          ) : (
                            <div className="p-3 text-center space-y-1">
                              <FileText className="w-6 h-6 text-rose-400 mx-auto" />
                              <span className="block text-[8px] font-black text-slate-300 uppercase tracking-widest font-mono">PDF</span>
                            </div>
                          )}
                          <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/70 text-[7px] font-mono font-bold text-white uppercase">
                            #{index + 1}
                          </span>
                        </div>

                        {/* Title, Vendor, Date & Category */}
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[9px] font-black uppercase tracking-wider px-2 py-0.5 bg-slate-100 border border-slate-200 text-slate-700 rounded-md">
                              INV-{expense.id?.slice(0, 8).toUpperCase() || 'ARCHIVE'}
                            </span>
                            <span className="px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-100">
                              {expense.category}
                            </span>
                          </div>

                          <h4 className="text-sm md:text-base font-black text-slate-900 tracking-tight leading-snug">
                            {expense.productName}
                          </h4>

                          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                            {expense.vendor && (
                              <span className="flex items-center gap-1.5 font-semibold text-slate-700">
                                <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span>{expense.vendor}</span>
                                {expense.vendorTaxNumber && (
                                  <span className="text-[9px] font-mono font-bold text-slate-500 bg-slate-100 border border-slate-200 px-1.5 py-0.2 rounded">
                                    TRN: {expense.vendorTaxNumber}
                                  </span>
                                )}
                              </span>
                            )}

                            <span className="flex items-center gap-1 bg-amber-50 text-amber-900 border border-amber-200/80 px-2 py-0.5 rounded-lg font-mono text-[11px] font-black">
                              <Calendar className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              <span>{expense.purchaseDate}</span>
                            </span>
                          </div>

                          {/* Submitter & Submissions timestamp */}
                          <div className="flex items-center gap-2 pt-0.5">
                            <div className="w-6 h-6 rounded-lg bg-slate-900 text-white font-black text-[9px] flex items-center justify-center font-mono">
                              {expense.submittedBy.charAt(0)}
                            </div>
                            <span className="text-[11px] font-bold text-slate-700">
                              {expense.submittedBy}
                            </span>
                            <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest font-mono">
                              ({expense.submittedByRole})
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Right: Financials + Action Suite (Edit, Delete, Download, Inspect) */}
                      <div className="flex flex-col sm:flex-row lg:flex-col items-start lg:items-end justify-between gap-4 border-t lg:border-t-0 pt-4 lg:pt-0 border-slate-200">
                        {/* Financial Amounts Breakdown */}
                        <div className="text-left lg:text-right space-y-0.5">
                          <p className="text-[11px] text-slate-400 font-mono font-bold">
                            {expense.quantity.toLocaleString('en-US')} × {expense.price.toFixed(2)} AED
                          </p>
                          <p className="text-xl font-black text-slate-900 font-mono leading-none tracking-tight">
                            {totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-xs font-bold text-slate-500">AED</span>
                          </p>
                          <p className="text-[9px] font-mono text-slate-400 font-medium">
                            {language === 'ar' ? 'الصافي:' : 'Sub:'} {subtotal.toFixed(2)} AED + {language === 'ar' ? 'الضريبة:' : 'VAT:'} {vatAmount > 0 ? `${vatAmount.toFixed(2)} AED` : (language === 'ar' ? 'بدون ضريبة' : '0.00 AED')}
                          </p>
                        </div>

                        {/* Passcode-Protected Actions Button Suite */}
                        <div className="flex flex-wrap items-center gap-2">
                          {/* 1. Inspect Full Receipt */}
                          <button
                            type="button"
                            onClick={() => setActiveInvoice({
                              file: expense.invoiceFile,
                              name: expense.invoiceFileName || 'invoice.jpg',
                              type: expense.invoiceFileType || 'image/jpeg',
                              product: expense.productName
                            })}
                            className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 text-slate-700 hover:text-indigo-700 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer active:scale-95 shadow-xs"
                            title={language === 'ar' ? 'معاينة الفاتورة الأصلية عالية الدقة' : 'Inspect Full-Res Receipt'}
                          >
                            <Eye className="w-3.5 h-3.5 text-indigo-600" />
                            <span className="hidden sm:inline">{language === 'ar' ? 'معاينة' : 'Inspect'}</span>
                          </button>

                          {/* 2. Download Original Receipt (Passcode Protected) */}
                          <button
                            type="button"
                            onClick={(e) => requestDownloadExpense(expense, e)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer active:scale-95 shadow-xs"
                            title={language === 'ar' ? 'تنزيل الفاتورة الأصلية (يتطلب رمز المرور)' : 'Download Original Invoice (Requires Passcode)'}
                          >
                            <Download className="w-3.5 h-3.5 text-emerald-600" />
                            <span className="hidden sm:inline">{language === 'ar' ? 'تنزيل' : 'Download'}</span>
                          </button>

                          {/* 3. Edit Invoice (Passcode Protected) */}
                          <button
                            type="button"
                            onClick={(e) => startEditExpense(expense, e)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer active:scale-95 shadow-xs"
                            title={language === 'ar' ? 'تعديل بيانات الفاتورة (يتطلب رمز المرور للحفظ)' : 'Edit Invoice (Requires Passcode to Save)'}
                          >
                            <Edit3 className="w-3.5 h-3.5 text-amber-600" />
                            <span className="hidden sm:inline">{language === 'ar' ? 'تعديل' : 'Edit'}</span>
                          </button>

                          {/* 4. Delete Invoice (Passcode Protected) */}
                          <button
                            type="button"
                            onClick={(e) => requestDeleteExpense(expense, e)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer active:scale-95 shadow-xs"
                            title={language === 'ar' ? 'حذف الفاتورة نهائياً (يتطلب رمز المرور)' : 'Delete Invoice (Requires Passcode)'}
                          >
                            <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                            <span className="hidden sm:inline">{language === 'ar' ? 'حذف' : 'Delete'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      ) : (
        /* Expenses Ledger view & lists */
        <div className="space-y-6">
          {/* Notification for restricted non-financial users */}
          {!canSeeAllFinancialLogs && (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-center justify-between gap-4 animate-fade-in shadow-xs">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-amber-500 text-white rounded-xl shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-bold text-amber-950 font-mono uppercase tracking-wider">
                    {language === 'ar' ? 'عرض السجلات الشخصية للمشتريات' : 'Personal Submissions View'}
                  </p>
                  <p className="text-[11px] text-amber-800 font-medium leading-relaxed">
                    {language === 'ar'
                      ? 'تقتصر هذه القائمة على عرض الفواتير والمشتريات التي قمت بتقديمها شخصياً. يمكنك استخدام زر "+ تسجيل مصاريف أو مشتريات" بالبريد العلوي لتسجيل فاتورة جديدة في أي وقت.'
                      : 'This log list displays your personal registered purchase invoices. Use "+ Log Consumable / Purchase" above to register a new receipt.'}
                  </p>
                </div>
              </div>
            </div>
          )}
          
          {/* Quick Filter Controls / Stats Panel */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-6">
            
            {/* Quick stats totals */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              
              {/* Total Filtered Expenses */}
              <div className="p-5 bg-indigo-50/40 rounded-2xl border border-indigo-100 flex items-center justify-between">
                <div className="space-y-1">
                  <span className="block text-[10px] font-black uppercase tracking-wider text-indigo-500 font-mono">
                    {language === 'ar' ? 'إجمالي المشتريات المصفاة' : 'Filtered Total Cost'}
                  </span>
                  <p className="text-2xl font-black text-indigo-900 font-mono leading-none">
                    {canSeeAllFinancialLogs
                      ? `${totalInvoicedFiltered.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED`
                      : '••• AED'}
                  </p>
                </div>
                <div className="p-3 bg-indigo-600 text-white rounded-xl">
                  <DollarSign className="w-5 h-5" />
                </div>
              </div>

              {/* Filtered items quantity */}
              <div className="p-5 bg-emerald-50/40 rounded-2xl border border-emerald-100 flex items-center justify-between">
                <div className="space-y-1">
                  <span className="block text-[10px] font-black uppercase tracking-wider text-emerald-500 font-mono">
                    {language === 'ar' ? 'إجمالي عدد القطع المشتراة' : 'Procured Items Count'}
                  </span>
                  <p className="text-2xl font-black text-emerald-900 font-mono leading-none">
                    {itemsCountFiltered.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 3 })} <span className="text-xs font-extrabold">{language === 'ar' ? 'وحدة' : 'Units'}</span>
                  </p>
                </div>
                <div className="p-3 bg-emerald-600 text-white rounded-xl">
                  <Layers className="w-5 h-5" />
                </div>
              </div>

              {/* Active Submissions */}
              <div className="p-5 bg-slate-50 rounded-2xl border border-slate-200 flex items-center justify-between">
                <div className="space-y-1">
                  <span className="block text-[10px] font-black uppercase tracking-wider text-slate-400 font-mono">
                    {language === 'ar' ? 'إجمالي سجلات الفواتير' : 'Invoices Registered'}
                  </span>
                  <p className="text-2xl font-black text-slate-900 font-mono leading-none">
                    {filteredExpenses.length} <span className="text-xs font-extrabold">{language === 'ar' ? 'فاتورة' : 'Docs'}</span>
                  </p>
                </div>
                <div className="p-3 bg-slate-800 text-white rounded-xl">
                  <FileText className="w-5 h-5" />
                </div>
              </div>
            </div>

            {/* Filter controls */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-4 border-t border-slate-100">
              
              {/* Product/Vendor search */}
              <div className="relative">
                <Search className={`absolute ${isRtl ? 'right-3.5' : 'left-3.5'} top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400`} />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={language === 'ar' ? 'بحث باسم المنتج أو المورد...' : 'Search product, vendor, logger...'}
                  className={`w-full ${isRtl ? 'pr-10 pl-4' : 'pl-10 pr-4'} py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:bg-white focus:border-indigo-500 transition-all`}
                />
              </div>

              {/* Month Filtering */}
              <div>
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:bg-white focus:border-indigo-500 transition-all"
                >
                  <option value="all">{language === 'ar' ? 'كل الشهور المتاحة' : 'All Ledger Months'}</option>
                  {uniqueMonths.map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Category selector */}
              <div>
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:bg-white focus:border-indigo-500 transition-all"
                >
                  <option value="all">{language === 'ar' ? 'كل الفئات' : 'All Categories'}</option>
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {/* Quick Reset Button */}
              <div>
                <button
                  onClick={() => {
                    setSearchTerm('');
                    setSelectedCategory('all');
                    setSelectedMonth('all');
                  }}
                  className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl transition cursor-pointer text-center select-none"
                >
                  {language === 'ar' ? 'إعادة تعيين التصفية' : 'Reset Filters'}
                </button>
              </div>
            </div>
          </div>

          {/* Ledger History List (Grouped under Specific Month Consumables) */}
          {loading ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center text-slate-400 font-mono text-xs flex flex-col items-center justify-center space-y-4">
              <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
              <span>{language === 'ar' ? 'جاري تحميل دفتر المشتريات من السحابة...' : 'Synchronizing procurement logbook from cloud...'}</span>
            </div>
          ) : sortedMonthKeys.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center text-slate-400 flex flex-col items-center justify-center space-y-3">
              <ShoppingCart className="w-10 h-10 text-slate-300" />
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                {t('noExpensesFound')}
              </p>
              <button
                onClick={() => setShowForm(true)}
                className="mt-2 inline-flex items-center gap-1.5 px-4.5 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10px] font-black uppercase tracking-wider rounded-xl transition"
              >
                <Plus className="w-3.5 h-3.5" />
                {language === 'ar' ? 'سجل أول فاتورة شراء الآن' : 'Log your first purchase now'}
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              {sortedMonthKeys.map((monthKey) => {
                const monthExpenses = groupedByMonth[monthKey];
                const monthTotal = monthExpenses.reduce((sum, e) => sum + e.totalAmount, 0);
                const monthItems = monthExpenses.reduce((sum, e) => sum + getExpenseItemCount(e), 0);
                const monthLabel = getMonthYearString(monthExpenses[0].purchaseDate);

                return (
                  <div key={monthKey} className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden animate-fade-in">
                    
                    {/* Month Header row */}
                    <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <Calendar className="w-4 h-4 text-indigo-600" />
                        <h3 className="text-sm font-black text-slate-900 uppercase tracking-widest leading-none">
                          {monthLabel}
                        </h3>
                      </div>
                      <div className="flex items-center gap-3 text-xs">
                        <span className="font-mono bg-slate-200/80 px-2.5 py-1 rounded text-slate-600 font-bold">
                          {monthExpenses.length} {language === 'ar' ? 'إيصالات' : 'Invoices'}
                        </span>
                        <span className="font-mono bg-indigo-50 text-indigo-800 border border-indigo-100 px-3 py-1 rounded-xl font-black">
                          {monthTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                        </span>
                      </div>
                    </div>

                    {/* Invoices List under this month */}
                    <div className="divide-y divide-slate-100">
                      {monthExpenses.map((expense) => (
                        <div 
                          key={expense.id} 
                          className="px-6 py-5 hover:bg-slate-50/50 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4 cursor-pointer"
                          onClick={() => setActiveInvoice({
                            file: expense.invoiceFile,
                            name: expense.invoiceFileName || 'invoice.jpg',
                            type: expense.invoiceFileType || 'image/jpeg',
                            product: expense.productName
                          })}
                        >
                          <div className="flex items-start gap-4">
                            {/* Category Badge Icon */}
                            <div className="p-3 bg-slate-100 border border-slate-200 text-slate-600 rounded-2xl shrink-0">
                              <Tag className="w-5 h-5 text-indigo-500" />
                            </div>

                            <div className="space-y-1">
                              <h4 className="text-xs font-extrabold text-slate-900 tracking-tight leading-normal flex items-center gap-1.5 flex-wrap">
                                {expense.productName}
                                {(expense as any).isOfflinePending && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[8.5px] font-black uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-300 whitespace-nowrap">
                                    <AlertCircle className="w-2.5 h-2.5" />
                                    {language === 'ar' ? 'مزامنة معلقة' : 'Pending Sync'}
                                  </span>
                                )}
                              </h4>
                              <div className="flex flex-wrap items-center gap-2.5 text-[10.5px] text-slate-400 font-medium">
                                <span className="bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wider">
                                  {expense.category}
                                </span>
                                {expense.vendor && (
                                  <span className="flex items-center gap-1.5 flex-wrap">
                                    <Building2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>{expense.vendor}</span>
                                    {expense.vendorTaxNumber && (
                                      <span className="text-[9px] font-mono font-bold text-slate-500 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded leading-none">
                                        TRN: {expense.vendorTaxNumber}
                                      </span>
                                    )}
                                  </span>
                                )}
                                <span className="flex items-center gap-1 bg-amber-50 text-amber-900 border border-amber-200/80 px-2 py-0.5 rounded font-mono text-[10.5px] font-extrabold shadow-xs">
                                  <Calendar className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                  {expense.purchaseDate}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Purchase quantities & logged metadata */}
                          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-6 border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-100">
                            
                            {/* Quantity Breakdown */}
                            <div className="text-left lg:text-right text-xs">
                              {(canSeeAllFinancialLogs || expense.submittedById === currentUser.id) ? (
                                <>
                                  <p className="text-slate-400 font-bold font-mono">
                                    {expense.quantity.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 3 })} × {expense.price.toFixed(2)} AED
                                  </p>
                                  <p className="font-mono text-sm font-black text-indigo-700 leading-tight mt-0.5">
                                    {(expense.totalPrice ?? (expense.vatAmount ? expense.totalAmount + expense.vatAmount : expense.totalAmount)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                                  </p>
                                  {(expense.vatAmount !== undefined && expense.vatAmount > 0) && (
                                    <p className="text-[9px] font-mono text-slate-400">
                                      {language === 'ar' ? 'غير شامل:' : 'Excl:'} {expense.totalAmount.toFixed(2)} | {language === 'ar' ? 'الضريبة:' : 'VAT:'} {expense.vatAmount.toFixed(2)} AED
                                    </p>
                                  )}
                                </>
                              ) : (
                                <p className="font-mono text-sm font-bold text-slate-400">
                                  ••• AED
                                </p>
                              )}
                            </div>

                            {/* Submitter info */}
                            <div className="flex items-center gap-2 align-middle">
                              <div className="w-7 h-7 bg-slate-900 text-white rounded-lg flex items-center justify-center font-black text-[9px]">
                                {expense.submittedBy.split(' ').map(n => n[0]).join('')}
                              </div>
                              <div className="text-left">
                                <span className="block text-[9px] font-black text-slate-800 tracking-tight leading-none">
                                  {expense.submittedBy}
                                </span>
                                <span className="block text-[8px] font-bold text-slate-400 uppercase tracking-widest leading-none mt-1">
                                  {expense.submittedByRole}
                                </span>
                              </div>
                            </div>

                            {/* Action Buttons */}
                            <div className="flex items-center gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
                              {/* Inspect Receipt */}
                              <button
                                onClick={() => setActiveInvoice({
                                  file: expense.invoiceFile,
                                  name: expense.invoiceFileName || 'invoice.jpg',
                                  type: expense.invoiceFileType || 'image/jpeg',
                                  product: expense.productName
                                })}
                                className="p-2 bg-slate-100 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 text-slate-600 hover:text-indigo-700 rounded-xl transition cursor-pointer"
                                title={t('viewInvoice')}
                              >
                                <Eye className="w-4 h-4" />
                              </button>

                              {/* Download Invoice (Passcode Protected) */}
                              {expense.invoiceFile && (
                                <button
                                  onClick={(e) => requestDownloadExpense(expense, e)}
                                  className="p-2 bg-slate-100 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-200 text-slate-600 hover:text-emerald-700 rounded-xl transition cursor-pointer"
                                  title={language === 'ar' ? 'تنزيل الفاتورة (يتطلب رمز المرور)' : 'Download Invoice (Requires Passcode)'}
                                >
                                  <Download className="w-4 h-4" />
                                </button>
                              )}

                              {/* Edit Invoice (Passcode Protected) */}
                              {(currentUser.id === expense.submittedById || currentUser.role === 'owner' || currentUser.role === 'it' || currentUser.role === 'manager') && (
                                <button
                                  onClick={(e) => startEditExpense(expense, e)}
                                  className="p-2 bg-slate-100 hover:bg-amber-50 border border-slate-200 hover:border-amber-200 text-slate-600 hover:text-amber-700 rounded-xl transition cursor-pointer"
                                  title={language === 'ar' ? 'تعديل الفاتورة (يتطلب رمز المرور)' : 'Edit Invoice (Requires Passcode)'}
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                              )}
                              
                              {/* Delete Invoice (Passcode Protected) */}
                              {(currentUser.id === expense.submittedById || currentUser.role === 'owner' || currentUser.role === 'it' || currentUser.role === 'manager') && (
                                <button
                                  onClick={(e) => requestDeleteExpense(expense, e)}
                                  className="p-2 bg-slate-100 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-600 hover:text-rose-700 rounded-xl transition cursor-pointer"
                                  title={language === 'ar' ? 'حذف السجل (يتطلب رمز المرور)' : 'Delete Record (Requires Passcode)'}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Full Screen Lightbox / Receipt Viewer Modal */}
      {activeInvoice && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 md:p-6 z-[100] animate-fade-in">
          <div className="bg-white rounded-3xl overflow-hidden shadow-2xl max-w-4xl w-full flex flex-col md:flex-row max-h-[90vh] border border-slate-200 animate-scale-up" dir="ltr">
            
            {/* Left/Upper: Invoice display frame */}
            <div className="flex-1 bg-slate-950 relative flex items-center justify-center p-4 min-h-[40vh] md:min-h-0">
              {activeInvoice.type.startsWith('image/') ? (
                <img 
                  src={activeInvoice.file} 
                  alt={activeInvoice.name} 
                  className="max-h-[70vh] max-w-full object-contain shadow-md rounded-xl"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-center p-8 space-y-4 text-white">
                  <div className="p-5 bg-rose-500/15 border border-rose-500/20 text-rose-400 rounded-3xl">
                    <FileText className="w-12 h-12" />
                  </div>
                  <div className="space-y-1.5 max-w-sm">
                    <p className="text-sm font-black truncate">{activeInvoice.name}</p>
                    <p className="text-xs text-slate-400">PDF documents can be viewed natively or downloaded directly.</p>
                  </div>
                  
                  <div className="flex items-center gap-3">
                    <a 
                      href={activeInvoice.file} 
                      download={activeInvoice.name}
                      className="inline-flex items-center gap-1.5 px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black uppercase tracking-widest shadow-lg transition"
                    >
                      <Download className="w-4 h-4" />
                      Download Invoice PDF
                    </a>
                  </div>
                </div>
              )}
            </div>

            {/* Right/Lower: Information Sidebar */}
            <div className="w-full md:w-80 bg-slate-50 border-t md:border-t-0 md:border-l border-slate-200 p-6 flex flex-col justify-between space-y-6">
              <div className="space-y-5">
                <div className="flex justify-between items-start gap-4">
                  <div className="space-y-1">
                    <span className="block text-[8px] font-black uppercase tracking-widest text-indigo-500 font-mono">Invoice Viewer</span>
                    <h3 className="text-sm font-black text-slate-900 leading-snug">
                      {activeInvoice.product}
                    </h3>
                  </div>
                  <button 
                    onClick={() => setActiveInvoice(null)}
                    className="p-1.5 hover:bg-slate-200 text-slate-600 rounded-xl transition"
                  >
                    <X className="w-4.5 h-4.5" />
                  </button>
                </div>

                <div className="border-t border-slate-200 pt-4 space-y-4 text-xs font-medium text-slate-600">
                  <div className="flex justify-between">
                    <span className="text-slate-400">File Name:</span>
                    <span className="text-slate-800 font-bold truncate max-w-[150px]" title={activeInvoice.name}>
                      {activeInvoice.name}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">File Type:</span>
                    <span className="text-slate-800 font-bold uppercase font-mono tracking-wider text-[10px]">
                      {activeInvoice.type.split('/')[1] || 'UNKNOWN'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Status:</span>
                    <span className="text-emerald-700 bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wider">
                      ● Audited compliance
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-3 pt-6 border-t border-slate-200">
                {activeInvoice.type.startsWith('image/') && (
                  <a 
                    href={activeInvoice.file} 
                    download={activeInvoice.name}
                    className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-[10px] font-extrabold uppercase tracking-widest text-center transition flex items-center justify-center gap-1.5 shadow-md shadow-indigo-600/10 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    Download Invoice
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setActiveInvoice(null)}
                  className="w-full py-3 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-xl text-[10px] font-extrabold uppercase tracking-widest text-center transition cursor-pointer"
                >
                  Close Viewer
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Modal: Add / Edit Inventory Consumable Item */}
      {showAddInventoryModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 z-[100] animate-fade-in">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-6 md:p-8 border border-slate-200 animate-scale-up space-y-6">
            <div className="flex justify-between items-start border-b border-slate-200 pb-4">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                  <PackagePlus className="w-5 h-5 text-indigo-600" />
                  {editingInventoryItem
                    ? (language === 'ar' ? 'تعديل بيانات المستلزم' : 'Edit Consumable Item')
                    : (language === 'ar' ? 'إضافة مستلزم جديد للمخزون' : 'Add Consumable to Stock')}
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  {language === 'ar' ? 'تسجيل أكياس القمامة، القفازات، المطهرات أو مستلزمات الصيانة' : 'Register plastic bags, gloves, chlorine, PPE or maintenance supplies.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAddInventoryModal(false);
                  setEditingInventoryItem(null);
                }}
                className="p-1.5 hover:bg-slate-100 text-slate-500 rounded-xl transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveInventoryItem} className="space-y-4">
              {/* Item Name EN */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                  {language === 'ar' ? 'اسم المستلزم (English)' : 'Item Name (English)'} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                  placeholder="e.g. Heavy Duty Trash Bags (100L)"
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:border-indigo-500 focus:bg-white transition"
                />
              </div>

              {/* Item Name AR */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                  {language === 'ar' ? 'اسم المستلزم بالعربية' : 'Arabic Name (Optional)'}
                </label>
                <input
                  type="text"
                  value={newItemArabicName}
                  onChange={(e) => setNewItemArabicName(e.target.value)}
                  placeholder="مثال: أكياس نفايات بلاستيكية عالية التحمل"
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-arabic focus:outline-none focus:border-indigo-500 focus:bg-white transition"
                  dir="rtl"
                />
              </div>

              {/* Category & Unit */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                    {language === 'ar' ? 'الفئة' : 'Category'}
                  </label>
                  <select
                    value={newItemCategory}
                    onChange={(e) => setNewItemCategory(e.target.value as any)}
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:border-indigo-500 focus:bg-white transition"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                    {language === 'ar' ? 'وحدة القياس' : 'Unit'}
                  </label>
                  <input
                    type="text"
                    required
                    value={newItemUnit}
                    onChange={(e) => setNewItemUnit(e.target.value)}
                    placeholder="e.g. pcs, pairs, Liters, boxes, cans"
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:border-indigo-500 focus:bg-white transition"
                  />
                </div>
              </div>

              {/* Quantity & Min Threshold */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                    {language === 'ar' ? 'الكمية الابتدائية' : 'Stock Quantity'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={newItemQuantity}
                    onChange={(e) => setNewItemQuantity(Number(e.target.value))}
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono focus:outline-none focus:border-indigo-500 focus:bg-white transition"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                    {language === 'ar' ? 'حد التنبيه الأدنى' : 'Low Stock Alert Level'}
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={newItemMinThreshold}
                    onChange={(e) => setNewItemMinThreshold(Number(e.target.value))}
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono focus:outline-none focus:border-indigo-500 focus:bg-white transition"
                  />
                </div>
              </div>

              {/* Estimated Lifespan / Usage Duration */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-indigo-600 font-mono flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{language === 'ar' ? 'المدة التقديرية للاستهلاك (كم تكفي؟)' : 'Approx. Estimated Lifespan'}</span>
                </label>
                <input
                  type="text"
                  required
                  value={newItemLifespan}
                  onChange={(e) => setNewItemLifespan(e.target.value)}
                  placeholder="e.g. ~25 days (approx. 30 cleanings)"
                  className="w-full px-4 py-2.5 bg-indigo-50/50 border border-indigo-200 rounded-xl text-xs font-bold text-indigo-950 focus:outline-none focus:border-indigo-500 focus:bg-white transition"
                />
                <p className="text-[10px] text-slate-400">
                  {language === 'ar' ? 'اكتب المدة المتوقعة بقاء هذا المستلزم بناءً على حجم الأعمال المعتاد' : 'Describe how long this stock volume is expected to last during operations.'}
                </p>
              </div>

              {/* Notes */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                  {language === 'ar' ? 'ملاحظات وتفاصيل الاستخدام' : 'Notes / Description'}
                </label>
                <textarea
                  rows={2}
                  value={newItemNotes}
                  onChange={(e) => setNewItemNotes(e.target.value)}
                  placeholder={language === 'ar' ? 'أي تفاصيل عن الاستخدام أو طريقة التخزين...' : 'Storage location or usage instructions...'}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-indigo-500 focus:bg-white transition resize-none"
                />
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddInventoryModal(false);
                    setEditingInventoryItem(null);
                  }}
                  className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl transition cursor-pointer"
                >
                  {language === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>

                <button
                  type="submit"
                  className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl shadow transition cursor-pointer flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{editingInventoryItem ? (language === 'ar' ? 'حفظ التعديلات' : 'Update Item') : (language === 'ar' ? 'إضافة للمخزون' : 'Save to Stock')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Quick Stock Adjustment (Use / Restock) */}
      {stockAdjustItem && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 z-[100] animate-fade-in">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-slate-200 animate-scale-up space-y-5">
            <div className="flex justify-between items-start border-b border-slate-200 pb-3">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-indigo-600 font-mono">
                  {language === 'ar' ? 'تعديل رصيد المستلزم' : 'Stock Quantity Adjustment'}
                </span>
                <h3 className="text-base font-extrabold text-slate-900 leading-snug">
                  {stockAdjustItem.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setStockAdjustItem(null)}
                className="p-1 hover:bg-slate-100 text-slate-500 rounded-lg transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 flex items-center justify-between">
              <span className="text-xs text-slate-500 font-medium">
                {language === 'ar' ? 'الرصيد الحالي:' : 'Current Stock:'}
              </span>
              <span className="text-xl font-black text-slate-900 font-mono">
                {stockAdjustItem.quantity} <span className="text-xs font-bold text-slate-500">{stockAdjustItem.unit}</span>
              </span>
            </div>

            {/* Action Selector */}
            <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setStockAdjustType('deduct')}
                className={`py-2 px-3 rounded-lg font-black text-xs uppercase tracking-wider transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  stockAdjustType === 'deduct'
                    ? 'bg-amber-500 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Minus className="w-3.5 h-3.5" />
                <span>{language === 'ar' ? 'تسجيل استهلاك' : 'Record Usage'}</span>
              </button>

              <button
                type="button"
                onClick={() => setStockAdjustType('add')}
                className={`py-2 px-3 rounded-lg font-black text-xs uppercase tracking-wider transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  stockAdjustType === 'add'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{language === 'ar' ? 'تزويد / إعادة شحن' : 'Restock / Add'}</span>
              </button>
            </div>

            {/* Amount Input */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                {stockAdjustType === 'add'
                  ? (language === 'ar' ? 'الكمية المضافة' : 'Quantity to Add')
                  : (language === 'ar' ? 'الكمية المستهلكة' : 'Quantity Used')}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="1"
                  value={stockAdjustAmount}
                  onChange={(e) => setStockAdjustAmount(Math.max(1, Number(e.target.value)))}
                  className="flex-1 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-base font-black font-mono focus:outline-none focus:border-indigo-500 focus:bg-white transition"
                />
                <span className="text-xs font-extrabold text-slate-600 font-mono px-3 py-2.5 bg-slate-100 border border-slate-200 rounded-xl">
                  {stockAdjustItem.unit}
                </span>
              </div>
            </div>

            {/* Resulting New Stock Preview */}
            <div className="p-3 bg-indigo-50/60 rounded-xl border border-indigo-100 flex items-center justify-between text-xs">
              <span className="text-indigo-700 font-bold">
                {language === 'ar' ? 'الرصيد الجديد المتوقع:' : 'New Stock After Adjustment:'}
              </span>
              <span className="font-black font-mono text-indigo-950 text-sm">
                {Math.max(0, stockAdjustItem.quantity + (stockAdjustType === 'add' ? stockAdjustAmount : -stockAdjustAmount))} {stockAdjustItem.unit}
              </span>
            </div>

            <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setStockAdjustItem(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl transition cursor-pointer"
              >
                {language === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>

              <button
                type="button"
                onClick={handleConfirmStockAdjust}
                className={`px-5 py-2 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl shadow transition cursor-pointer flex items-center gap-1.5 ${
                  stockAdjustType === 'add' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                <Check className="w-4 h-4" />
                <span>{language === 'ar' ? 'تأكيد التعديل' : 'Confirm Stock Change'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Registered Invoice Modal */}
      {editingExpense && (
        <div className="fixed inset-0 z-[9990] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto no-print">
          <div className="w-full max-w-2xl bg-white rounded-3xl border border-slate-200 shadow-2xl p-6 sm:p-8 space-y-6 my-8 text-left animate-fade-in" dir={isRtl ? 'rtl' : 'ltr'}>
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-amber-500/10 text-amber-600 rounded-2xl border border-amber-500/20">
                  <Edit3 className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                    {language === 'ar' ? 'تعديل الفاتورة المسجلة' : 'Edit Registered Invoice'}
                    <span className="text-[10px] font-mono px-2 py-0.5 bg-slate-100 text-slate-600 rounded-lg">
                      #{editingExpense.id?.slice(0, 8)}
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400">
                    {language === 'ar' ? 'تتطلب أي تعديلات إدخال رمز المرور السري وتوثيق العملية في سجل التدقيق.' : 'All modifications require passcode authentication and are audited in IT Admin Desk.'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setEditingExpense(null)}
                className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Passcode Security Banner */}
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl flex items-center gap-3 text-amber-900 text-xs">
              <Lock className="w-5 h-5 text-amber-600 shrink-0" />
              <span className="font-semibold text-[11px] leading-relaxed">
                {language === 'ar'
                  ? 'تنبيه أمني مشدد: يلزم إدخال رمز المرور السري الخاص بك (4 أرقام) لاعتماد هذا التعديل. إذا لم يتم إدخال الرمز الصحيح، سيتم إلغاء التعديل فوراً ولن يتم حفظ أي بيانات.'
                  : 'Mandatory Passcode Verification: Your 4-digit PIN is required upon saving. If passcode confirmation fails or is cancelled, edits are completely discarded.'}
              </span>
            </div>

            <form onSubmit={handleConfirmEditSubmit} className="space-y-4">
              {/* Product Name */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                  {language === 'ar' ? 'اسم المستلزم أو المادة' : 'Product / Material Name'} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={editProductName}
                  onChange={(e) => setEditProductName(e.target.value)}
                  placeholder={language === 'ar' ? 'اسم المستلزم أو المادة' : 'Product / Material Name'}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 focus:border-indigo-500 focus:bg-white rounded-xl text-xs font-medium focus:outline-none transition"
                />
              </div>

              {/* Vendor & TRN */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                    {language === 'ar' ? 'اسم المورد / المتجر' : 'Vendor / Supplier'}
                  </label>
                  <input
                    type="text"
                    value={editVendor}
                    onChange={(e) => setEditVendor(e.target.value)}
                    placeholder="e.g. Al Ain Trading Co."
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 focus:border-indigo-500 focus:bg-white rounded-xl text-xs font-medium focus:outline-none transition"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                    {language === 'ar' ? 'الرقم الضريبي (TRN)' : 'Tax Number (TRN)'}
                  </label>
                  <input
                    type="text"
                    value={editTRN}
                    onChange={(e) => setEditTRN(e.target.value)}
                    placeholder="e.g. 100XXXXXXXXX003"
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 focus:border-indigo-500 focus:bg-white rounded-xl text-xs font-medium focus:outline-none transition font-mono"
                  />
                </div>
              </div>

              {/* Category & Purchase Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                    {language === 'ar' ? 'فئة الصنف' : 'Category'} <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value as any)}
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 focus:border-indigo-500 focus:bg-white rounded-xl text-xs font-semibold focus:outline-none transition"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                    {language === 'ar' ? 'تاريخ الشراء' : 'Purchase Date'} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={editPurchaseDate}
                    onChange={(e) => setEditPurchaseDate(e.target.value)}
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 focus:border-indigo-500 focus:bg-white rounded-xl text-xs font-medium focus:outline-none transition font-mono"
                  />
                </div>
              </div>

              {/* Process Order: 1. Item Price, 2. Quantity, 3. Total Amount (VAT excluded), 4. VAT Amount, 5. Total Price (VAT included) */}
              <div className="p-4 bg-slate-50/80 rounded-2xl border border-slate-200/80 space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 font-mono">
                      {language === 'ar' ? 'التفاصيل المالية والضريبية' : 'Financial & Tax Breakdown'}
                    </span>
                  </div>
                  <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest font-mono">
                    AED (د.إ)
                  </span>
                </div>

                {/* 1. Item Price & 2. Quantity */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Step 1: Item Price (excl. VAT) */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-600 font-mono flex items-center gap-1.5">
                      <span className="w-4 h-4 rounded-full bg-slate-200 text-slate-700 text-[9px] font-bold flex items-center justify-center">1</span>
                      <span>{language === 'ar' ? 'سعر الصنف (غير شامل الضريبة)' : 'Item Price (VAT excl.)'} <span className="text-rose-500">*</span></span>
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={editPrice}
                      onChange={(e) => {
                        const p = Math.max(0, parseFloat(e.target.value) || 0);
                        setEditPrice(p);
                        const sub = parseFloat((editQuantity * p).toFixed(2));
                        setEditTotalAmount(sub);
                        setEditTotalPrice(parseFloat((sub + editVatAmount).toFixed(2)));
                      }}
                      className="w-full px-4 py-2.5 bg-white border border-slate-200 focus:border-indigo-500 rounded-xl text-xs font-bold text-slate-800 focus:outline-none transition font-mono shadow-xs"
                    />
                  </div>

                  {/* Step 2: Quantity */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-600 font-mono flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <span className="w-4 h-4 rounded-full bg-slate-200 text-slate-700 text-[9px] font-bold flex items-center justify-center">2</span>
                        <span>{language === 'ar' ? 'الكمية' : 'Quantity'} <span className="text-rose-500">*</span></span>
                      </span>
                    </label>
                    <input
                      type="number"
                      min="0.001"
                      step="any"
                      required
                      value={editQuantity}
                      onChange={(e) => {
                        const q = Math.max(0.001, parseFloat(e.target.value) || 0);
                        setEditQuantity(q);
                        const sub = parseFloat((q * editPrice).toFixed(2));
                        setEditTotalAmount(sub);
                        setEditTotalPrice(parseFloat((sub + editVatAmount).toFixed(2)));
                      }}
                      className="w-full px-4 py-2.5 bg-white border border-slate-200 focus:border-indigo-500 rounded-xl text-xs font-bold text-slate-800 focus:outline-none transition font-mono shadow-xs"
                    />
                  </div>
                </div>

                {/* Step 3: Total Amount (VAT excluded) */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-600 font-mono flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <span className="w-4 h-4 rounded-full bg-slate-200 text-slate-700 text-[9px] font-bold flex items-center justify-center">3</span>
                      <span>{language === 'ar' ? 'المبلغ الإجمالي (غير شامل الضريبة)' : 'Total Amount (VAT excluded)'} <span className="text-rose-500">*</span></span>
                    </span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={editTotalAmount}
                    onChange={(e) => {
                      const sub = Math.max(0, parseFloat(e.target.value) || 0);
                      setEditTotalAmount(sub);
                      setEditTotalPrice(parseFloat((sub + editVatAmount).toFixed(2)));
                    }}
                    className="w-full px-4 py-2.5 bg-white border border-slate-200 focus:border-indigo-500 rounded-xl text-xs font-black text-slate-900 focus:outline-none transition font-mono shadow-xs"
                  />
                </div>

                {/* Step 4: VAT Amount */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-600 font-mono flex items-center gap-1.5">
                      <span className="w-4 h-4 rounded-full bg-amber-100 text-amber-800 text-[9px] font-bold flex items-center justify-center">4</span>
                      <span>{language === 'ar' ? 'مبلغ الضريبة (VAT Amount)' : 'VAT Amount'}</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const v = parseFloat((editTotalAmount * 0.05).toFixed(2));
                          setEditVatAmount(v);
                          setEditTotalPrice(parseFloat((editTotalAmount + v).toFixed(2)));
                        }}
                        className="px-2 py-0.5 rounded text-[9px] font-mono font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition cursor-pointer"
                        title={language === 'ar' ? 'حساب 5% ضريبة على المبلغ غير الشامل' : 'Calculate 5% UAE VAT'}
                      >
                        + 5% VAT
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditVatAmount(0);
                          setEditTotalPrice(editTotalAmount);
                        }}
                        className="px-2 py-0.5 rounded text-[9px] font-mono font-bold bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-200 transition cursor-pointer"
                        title={language === 'ar' ? 'بدون ضريبة' : 'Zero VAT / Exempt'}
                      >
                        0% (No VAT)
                      </button>
                    </div>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editVatAmount !== undefined ? editVatAmount : ''}
                    onChange={(e) => {
                      const v = Math.max(0, parseFloat(e.target.value) || 0);
                      setEditVatAmount(v);
                      setEditTotalPrice(parseFloat((editTotalAmount + v).toFixed(2)));
                    }}
                    className="w-full px-4 py-2.5 bg-amber-50/50 border border-amber-200 focus:border-amber-500 rounded-xl text-xs font-bold text-amber-900 focus:outline-none transition font-mono shadow-xs"
                  />
                </div>

                {/* Step 5: Total Price (VAT included) */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-emerald-800 font-mono flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <span className="w-4 h-4 rounded-full bg-emerald-200 text-emerald-900 text-[9px] font-bold flex items-center justify-center">5</span>
                      <span>{language === 'ar' ? 'السعر الإجمالي (شامل الضريبة)' : 'Total Price (VAT included)'} <span className="text-rose-500">*</span></span>
                    </span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={editTotalPrice || (editTotalAmount + editVatAmount) || ''}
                    onChange={(e) => {
                      const tot = Math.max(0, parseFloat(e.target.value) || 0);
                      setEditTotalPrice(tot);
                      if (tot >= editTotalAmount) {
                        setEditVatAmount(parseFloat((tot - editTotalAmount).toFixed(2)));
                      }
                    }}
                    className="w-full px-4 py-2.5 bg-emerald-50/60 border-2 border-emerald-300 focus:border-emerald-500 rounded-xl text-sm font-black text-emerald-900 focus:outline-none transition font-mono shadow-sm"
                  />
                </div>
              </div>

              {/* Notes */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                  {language === 'ar' ? 'ملاحظات إضافية' : 'Notes / Remarks'}
                </label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder={language === 'ar' ? 'ملاحظات إضافية حول التعديل...' : 'Additional notes regarding this invoice...'}
                  className="w-full px-4 py-2 bg-slate-50 border border-slate-200 focus:border-indigo-500 focus:bg-white rounded-xl text-xs font-medium focus:outline-none transition"
                />
              </div>

              {/* Invoice Attachment Preview & Replacement */}
              <div className="space-y-2 pt-2 border-t border-slate-200">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono">
                  {language === 'ar' ? 'مستند / صورة الفاتورة المرفقة' : 'Attached Invoice Document / Photo'}
                </label>
                
                {editInvoiceFile ? (
                  <div className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-2xl">
                    <div className="flex items-center gap-3">
                      {editInvoiceFileType.startsWith('image/') ? (
                        <img src={editInvoiceFile} alt="preview" className="w-12 h-12 object-cover rounded-xl border border-slate-200" />
                      ) : (
                        <div className="w-12 h-12 bg-rose-50 text-rose-500 rounded-xl flex items-center justify-center font-bold text-xs border border-rose-100">
                          PDF
                        </div>
                      )}
                      <div>
                        <p className="text-xs font-bold text-slate-800 truncate max-w-[200px]">
                          {editInvoiceFileName || 'invoice_file'}
                        </p>
                        <span className="text-[9px] font-mono text-slate-400 uppercase">
                          {editInvoiceFileType}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveInvoice({
                          file: editInvoiceFile,
                          name: editInvoiceFileName || 'preview.jpg',
                          type: editInvoiceFileType || 'image/jpeg',
                          product: editProductName || 'Invoice'
                        })}
                        className="p-2 bg-white text-indigo-600 border border-slate-200 rounded-xl hover:bg-indigo-50 transition cursor-pointer"
                        title={t('viewInvoice')}
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditInvoiceFile(null);
                          setEditInvoiceFileName('');
                          setEditInvoiceFileType('');
                        }}
                        className="p-2 bg-white text-rose-500 border border-slate-200 rounded-xl hover:bg-rose-50 transition cursor-pointer"
                        title={language === 'ar' ? 'إزالة المرفق' : 'Remove Attachment'}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic">
                    {language === 'ar' ? 'لم يتم إرفاق ملف فاتورة بعد' : 'No invoice file attached'}
                  </p>
                )}

                {/* Replacement Options (Native Camera + File Browser) */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    ref={editNativeCameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => handleNativeCameraCapture(e, true)}
                  />
                  <button
                    type="button"
                    onClick={() => editNativeCameraInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black uppercase tracking-wider rounded-xl transition cursor-pointer shadow-xs active:scale-95"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    {language === 'ar' ? 'التقاط صورة جديدة بكاميرا الهاتف (HD)' : 'Take Photo with Phone Camera (HD)'}
                  </button>

                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-[10px] font-black uppercase tracking-wider rounded-xl transition cursor-pointer shadow-xs">
                    <UploadCloud className="w-3.5 h-3.5 text-indigo-600" />
                    <span>{language === 'ar' ? 'استبدال بملف من الجهاز' : 'Upload File / PDF'}</span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        if (file.type.startsWith('image/')) {
                          const reader = new FileReader();
                          reader.onload = async (ev) => {
                            const b64 = ev.target?.result as string;
                            if (b64) {
                              const crisp = await compressImage(b64, 2560, 0.92);
                              setEditInvoiceFile(crisp);
                              setEditInvoiceFileName(file.name);
                              setEditInvoiceFileType('image/jpeg');
                            }
                          };
                          reader.readAsDataURL(file);
                        } else {
                          const reader = new FileReader();
                          reader.onload = (ev) => {
                            setEditInvoiceFile(ev.target?.result as string);
                            setEditInvoiceFileName(file.name);
                            setEditInvoiceFileType(file.type || 'application/pdf');
                          };
                          reader.readAsDataURL(file);
                        }
                      }}
                    />
                  </label>
                </div>
              </div>

              {/* Actions Footer */}
              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditingExpense(null)}
                  className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl transition cursor-pointer"
                >
                  {language === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>

                <button
                  type="submit"
                  className="px-6 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl shadow-md transition cursor-pointer flex items-center gap-2 active:scale-95"
                >
                  <Lock className="w-4 h-4" />
                  <span>{language === 'ar' ? 'طلب تفويض الرمز وحفظ التعديلات' : 'Verify Passcode & Save'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Secure Passcode Verification Modal */}
      <PasscodeVerificationModal
        isOpen={passcodeModalOpen}
        onClose={() => {
          setPasscodeModalOpen(false);
          setPendingAction(null);
        }}
        onSuccess={handlePasscodeSuccess}
        actionTitleEn={
          pendingAction?.type === 'delete'
            ? 'Confirm Invoice Deletion'
            : pendingAction?.type === 'edit'
            ? 'Authorize Invoice Modifications'
            : 'Authorize Invoice Download'
        }
        actionTitleAr={
          pendingAction?.type === 'delete'
            ? 'تأكيد حذف الفاتورة المسجلة'
            : pendingAction?.type === 'edit'
            ? 'تفويض حفظ تعديلات الفاتورة'
            : 'تفويض تنزيل ملف الفاتورة'
        }
        actionSubtitleEn={
          pendingAction?.type === 'delete'
            ? `Permanent deletion of invoice #${pendingAction?.expense?.id?.slice(0, 8)} (${pendingAction?.expense?.productName}) requires passcode authorization.`
            : pendingAction?.type === 'edit'
            ? `Modifying invoice #${pendingAction?.expense?.id?.slice(0, 8)} (${pendingAction?.expense?.productName}) will update permanent financial records.`
            : `Downloading official invoice #${pendingAction?.expense?.id?.slice(0, 8)} requires security clearance.`
        }
        actionSubtitleAr={
          pendingAction?.type === 'delete'
            ? `يتطلب الحذف النهائي للفاتورة #${pendingAction?.expense?.id?.slice(0, 8)} (${pendingAction?.expense?.productName}) إدخال رمز المرور السري.`
            : pendingAction?.type === 'edit'
            ? `تعديل بيانات الفاتورة #${pendingAction?.expense?.id?.slice(0, 8)} (${pendingAction?.expense?.productName}) سيحدث السجلات المالية للأبد.`
            : `تنزيل الفاتورة #${pendingAction?.expense?.id?.slice(0, 8)} يتطلب التحقق الأمني من الرمز.`
        }
        targetDetailsEn={
          pendingAction?.expense
            ? `${pendingAction.expense.productName} • ${(pendingAction.expense.totalPrice ?? (pendingAction.expense.vatAmount ? pendingAction.expense.totalAmount + pendingAction.expense.vatAmount : pendingAction.expense.totalAmount))?.toFixed(2)} AED • ${pendingAction.expense.vendor || 'Vendor'}`
            : undefined
        }
        targetDetailsAr={
          pendingAction?.expense
            ? `${pendingAction.expense.productName} • ${(pendingAction.expense.totalPrice ?? (pendingAction.expense.vatAmount ? pendingAction.expense.totalAmount + pendingAction.expense.vatAmount : pendingAction.expense.totalAmount))?.toFixed(2)} د.إ • ${pendingAction.expense.vendor || 'المورد'}`
            : undefined
        }
        currentUser={currentUser}
        requirePassword={pendingAction?.type === 'delete'}
      />

    </div>
  );
}

