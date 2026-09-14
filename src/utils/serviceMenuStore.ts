import { db, doc, getDoc, setDoc, onSnapshot } from '../firebase';
import photoGreaseTrap from '../assets/images/photo_grease_trap_1785947354992.jpg';
import photoInsideDrain from '../assets/images/photo_inside_drain_1785947371634.jpg';
import photoSewageUnblock from '../assets/images/photo_sewage_unblock_1785947387778.jpg';
import photoDrainageCheck from '../assets/images/photo_drainage_check_1785947433220.jpg';
import photoPestControl from '../assets/images/photo_pest_control_1785947403775.jpg';
import photoHoodCleaning from '../assets/images/photo_hood_cleaning_1785947418743.jpg';

export interface ServiceMenuItem {
  id: string;
  code: string;
  titleEn: string;
  titleAr: string;
  descEn: string;
  descAr: string;
  featuresEn: string[];
  featuresAr: string[];
  priceEn: string;
  priceAr: string;
  sketchUrl: string;
  badgeEn: string;
  badgeAr: string;
}

export interface ServiceMenuBrochureData {
  companyNameEn: string;
  companyNameAr: string;
  taglineEn: string;
  taglineAr: string;
  phone: string;
  email: string;
  website?: string;
  location: string;
  licenseNo: string;
  services: ServiceMenuItem[];
  updatedAt?: string;
  publishedBy?: string;
}

export const DEFAULT_BROCHURE_DATA: ServiceMenuBrochureData = {
  companyNameEn: 'WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C',
  companyNameAr: 'وينجي لتنظيف مصايد الدهون وإزالة النفايات ذ.م.م ش.ش.و',
  taglineEn: 'From grease to ease',
  taglineAr: 'من الشحوم إلى السلاسة والراحة',
  phone: '+971 54 305 6752',
  email: 'info@wingico.com',
  website: 'wingico.com',
  location: 'Al Ain, United Arab Emirates',
  licenseNo: 'Wingi Solutions',
  services: [
    {
      id: '1',
      code: 'GTC-01',
      titleEn: 'Grease Traps Cleaning Only',
      titleAr: 'تنظيف مصايد الدهون فقط',
      descEn: 'Professional vacuum extraction, interior wall degreasing, sediment removal, and odor neutralizing for commercial kitchen grease traps.',
      descAr: 'شفط فرز الزيوت والشحوم بالكامل، تنظيف وكشط الجدران الداخلية، وإزالة التراكمات مع معالجة الروائح الكريهة.',
      featuresEn: [
        'Complete grease & sludge vacuuming',
        'Baffle wall & outlet T-pipe degreasing',
        'Odor-neutralizing treatment',
        'Safe & eco-friendly waste removal'
      ],
      featuresAr: [
        'شفط الشحوم والرواسب بنسبة 100%',
        'تنظيف الحواجز وخطوط المخرج',
        'معالجة وتحديد مصدر الروائح',
        'التخلص الآمن والبيئي من النفايات'
      ],
      priceEn: '60 AED / service',
      priceAr: '60 درهم / للخدمة',
      sketchUrl: photoGreaseTrap,
      badgeEn: 'Popular Choice',
      badgeAr: 'الخدمة الأساسية'
    },
    {
      id: '2',
      code: 'GTD-02',
      titleEn: 'Grease Trap Cleaning & Inside Drainage Maintenance',
      titleAr: 'تنظيف مصايد الدهون وصيانة الصرف الداخلي',
      descEn: 'Combined full grease trap pumping plus internal kitchen pipe flushing and preventative blockage maintenance.',
      descAr: 'خدمة متكاملة تشمل شفط المصيدة وتنظيفها بالإضافة إلى صيانة وتسليك خطوط الصرف الداخلية للمطبخ.',
      featuresEn: [
        'Full grease trap pump-out & cleaning',
        'Internal kitchen line flushing',
        'Check-valve & inlet clearance',
        'Blockage prevention treatment'
      ],
      featuresAr: [
        'تنظيف وشفط كامل للمصيدة',
        'غسيل وتسليك الأنابيب الداخلية',
        'فحص صمامات عدم الرجوع والمدخل',
        'معالجة وقائية لمنع الانسداد'
      ],
      priceEn: '90 AED / service',
      priceAr: '90 درهم / للخدمة',
      sketchUrl: photoInsideDrain,
      badgeEn: 'Best Value',
      badgeAr: 'القيمة الأفضل'
    },
    {
      id: '3',
      code: 'SU-03',
      titleEn: 'Sewage Unblockage / Maintenance',
      titleAr: 'تسليك وصيانة الصرف الصحي الرئيسي',
      descEn: 'Heavy-duty unblocking and rapid clearing for main sewage lines, manholes, and stubborn pipe clogs using specialised tools.',
      descAr: 'تسليك الصرف الصحي الرئيسي والمناهل وإزالة الانسدادات المستعصية والرواسب الصلبة بأحدث معدات التسليك.',
      featuresEn: [
        'High-pressure line unblocking',
        'Manhole & main line clear-out',
        'Obstruction extraction & jetting',
        'Fast turnaround & clear flow'
      ],
      featuresAr: [
        'تسليك عالي الضغط للأنابيب الرئيسية',
        'تنظيف فتحات التفتيش والمناهل',
        'استخراج العوالق والتراكمات الصلبة',
        'استجابة سريعة وانسيابية عالية'
      ],
      priceEn: '150 AED / service',
      priceAr: '150 درهم / للخدمة',
      sketchUrl: photoSewageUnblock,
      badgeEn: 'Heavy Duty',
      badgeAr: 'خدمة شاقة'
    },
    {
      id: '4',
      code: 'DM-04',
      titleEn: 'Drainage Maintenance',
      titleAr: 'صيانة شبكات الصرف',
      descEn: 'Routine inspection, descaling, flow optimization, and general maintenance for kitchen and facility drain pipes.',
      descAr: 'فحص دوري وإزالة التكلسات وضبط انسيابية المياه وصيانة عامة لجميع خطوط الصرف بداخل المنشأة.',
      featuresEn: [
        'Routine pipe flow check',
        'Drain trap descaling & clearing',
        'Filter & grate cleaning',
        'Preventative maintenance report'
      ],
      featuresAr: [
        'فحص انسيابية الصرف بشكل دوري',
        'إزالة التكلسات من الأنابيب',
        'تنظيف الفلاتر وأغشية المصافي',
        'تقرير صيانة وقائية دوري'
      ],
      priceEn: '50 AED / service',
      priceAr: '50 درهم / للخدمة',
      sketchUrl: photoDrainageCheck,
      badgeEn: 'Essential',
      badgeAr: 'صيانة دورية'
    },
    {
      id: '5',
      code: 'PC-05',
      titleEn: 'Pest Control',
      titleAr: 'مكافحة الآفات والحشرات',
      descEn: 'Comprehensive eco-friendly pest control treatments specifically formulated for commercial food prep areas, kitchens, and facilities.',
      descAr: 'رش ومكافحة شاملة للآفات والحشرات بمواد معتمدة وآمنة مخصصة للمطابخ التجارية ومناطق تحضير الطعام.',
      featuresEn: [
        'Safe eco-approved pesticides',
        'Targeted kitchen & drain treatment',
        'Cockroach, rodent & pest barrier',
        'Scheduled protection plans'
      ],
      featuresAr: [
        'مبيدات معتمدة وآمنة للمطاعم',
        'معالجة مستهدفة للمطابخ ومصادر الصرف',
        'مكافحة الصراصير والقوارض والحشرات',
        'خطط حماية ووقاية دورية'
      ],
      priceEn: 'Custom Price',
      priceAr: 'سعر حسب المعاينة',
      sketchUrl: photoPestControl,
      badgeEn: 'Customized',
      badgeAr: 'حسب المعاينة'
    },
    {
      id: '6',
      code: 'HC-06',
      titleEn: 'Hood Cleaning / Exhaust Cleaning',
      titleAr: 'تنظيف المداخن والشفاطات',
      descEn: 'Deep kitchen hood, canopy, exhaust duct, fan, and filter degreasing to prevent fire hazards and ensure clean air exhaust.',
      descAr: 'تنظيف وتجريد الشحوم من الهود والمداخن والشفاطات ومراوح السحب لضمان السلامة ومنع مخاطر الحرائق.',
      featuresEn: [
        'Hood canopy & filter degreasing',
        'Exhaust duct & fan cleaning',
        'Fire-hazard mitigation',
        'Comprehensive kitchen exhaust service'
      ],
      featuresAr: [
        'تنظيف وإزالة الدهون من الهود والفلاتر',
        'غسيل مجاري المداخن ومراوح السحب',
        'الوقاية والحماية من مخاطر الحرائق',
        'تقرير السلامة والنظافة الشامل'
      ],
      priceEn: 'Custom Price',
      priceAr: 'سعر حسب المعاينة',
      sketchUrl: photoHoodCleaning,
      badgeEn: 'Fire Safety',
      badgeAr: 'معايير السلامة'
    }
  ]
};

const LOCAL_STORAGE_KEY = 'wingi_published_service_menu_brochure';

/**
 * Reads the latest published brochure data from localStorage cache or fallback default
 */
export function getLocalPublishedBrochure(): ServiceMenuBrochureData {
  if (typeof window === 'undefined') return DEFAULT_BROCHURE_DATA;
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const email = (!parsed.email || parsed.email === 'sale@wingico.com') ? 'info@wingico.com' : parsed.email;
      const website = parsed.website || 'wingico.com';
      return {
        ...DEFAULT_BROCHURE_DATA,
        ...parsed,
        email,
        website,
        // ensure default sketches are preserved if empty
        services: Array.isArray(parsed.services) && parsed.services.length > 0
          ? parsed.services.map((s: ServiceMenuItem, idx: number) => ({
              ...s,
              sketchUrl: s.sketchUrl || DEFAULT_BROCHURE_DATA.services[idx]?.sketchUrl || photoGreaseTrap
            }))
          : DEFAULT_BROCHURE_DATA.services
      };
    }
  } catch (err) {
    console.warn('Error reading brochure from localStorage:', err);
  }
  return DEFAULT_BROCHURE_DATA;
}

/**
 * Saves and publishes brochure data to Firestore and LocalStorage
 */
export async function publishServiceMenuBrochure(
  data: ServiceMenuBrochureData,
  publishedBy?: string
): Promise<{ success: boolean; message: string }> {
  const payload: ServiceMenuBrochureData = {
    ...data,
    phone: data.phone || '+971 54 305 6752',
    updatedAt: new Date().toISOString(),
    publishedBy: publishedBy || 'Wingi Operations Management'
  };

  // 1. Save to LocalStorage immediately
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(payload));
  } catch (err) {
    console.warn('Error saving brochure to local cache:', err);
  }

  // 2. Save to Firestore app_settings
  try {
    const docRef = doc(db, 'app_settings', 'service_menu_brochure');
    await setDoc(docRef, payload, { merge: true });
    return {
      success: true,
      message: 'Service Menu & Brochure successfully published to Home Page & Client Portal!'
    };
  } catch (err: any) {
    console.error('Error publishing brochure to Firestore:', err);
    // Still succeeded locally
    return {
      success: true,
      message: 'Brochure saved to local cache (Offline Mode).'
    };
  }
}

/**
 * Subscribes in real-time to published brochure data from Firestore
 */
export function subscribeToPublishedBrochure(
  onUpdate: (data: ServiceMenuBrochureData) => void
): () => void {
  try {
    const docRef = doc(db, 'app_settings', 'service_menu_brochure');
    const unsubscribe = onSnapshot(docRef, (snapshot: any) => {
      const exists = typeof snapshot?.exists === 'function'
        ? snapshot.exists()
        : (typeof snapshot?.exists === 'boolean'
            ? snapshot.exists
            : (snapshot && typeof snapshot?.data === 'function' ? Boolean(snapshot.data()) : false));

      if (exists && snapshot && typeof snapshot.data === 'function') {
        const firestoreData = snapshot.data() as ServiceMenuBrochureData;
        const merged: ServiceMenuBrochureData = {
          ...DEFAULT_BROCHURE_DATA,
          ...firestoreData,
          phone: firestoreData.phone || '+971 54 305 6752',
          services: Array.isArray(firestoreData.services) && firestoreData.services.length > 0
            ? firestoreData.services.map((s: ServiceMenuItem, idx: number) => ({
                ...s,
                sketchUrl: s.sketchUrl || DEFAULT_BROCHURE_DATA.services[idx]?.sketchUrl || photoGreaseTrap
              }))
            : DEFAULT_BROCHURE_DATA.services
        };
        try {
          localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(merged));
        } catch {}
        onUpdate(merged);
      } else {
        onUpdate(getLocalPublishedBrochure());
      }
    }, (error) => {
      console.warn('Firestore brochure subscription warning:', error);
      onUpdate(getLocalPublishedBrochure());
    });

    return unsubscribe;
  } catch (err) {
    console.warn('Failed to attach snapshot listener for brochure:', err);
    onUpdate(getLocalPublishedBrochure());
    return () => {};
  }
}
