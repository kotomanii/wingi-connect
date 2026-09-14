import React, { useState } from 'react';
import { useLanguage } from '../utils/LanguageContext';
import {
  ShieldCheck,
  Building2,
  Sparkles,
  Award,
  CheckCircle2,
  ExternalLink,
  ChevronRight
} from 'lucide-react';

// Real Authenticated Client Logos uploaded & verified by client
import goldenForkLogo from '../assets/images/logo_goldenfork_1786679528340.jpg';
import teaParkLogo from '../assets/images/logo_teapark_1786679536431.jpg';
import alAjwaaLogo from '../assets/images/logo_alajwaa_1786679545648.jpg';
import harassiLogo from '../assets/images/logo_harassi_1786679555527.jpg';
import royalBakersLogo from '../assets/images/logo_royalbakers_1786679568279.jpg';
import seashellLogo from '../assets/images/logo_seashell_1786679579429.jpg';
import alJoulanLogo from '../assets/images/logo_aljoulan_1786679587801.jpg';
import sadafLogo from '../assets/images/logo_sadaf_1786679595581.jpg';
import alFanarLogo from '../assets/images/logo_alfanar_1786679609836.jpg';

export interface TrustedClientItem {
  id: string;
  nameEn: string;
  nameAr: string;
  categoryEn: string;
  categoryAr: string;
  badgeEn: string;
  badgeAr: string;
  branchesCount: string;
  logoUrl: string;
  accentColor: {
    bg: string;
    border: string;
    text: string;
    badgeBg: string;
    badgeText: string;
    gradient: string;
  };
}

export const TRUSTED_CLIENTS_LIST: TrustedClientItem[] = [
  {
    id: 'seashell-group',
    nameEn: 'Seashell Cafeteria Group',
    nameAr: 'مجموعة كافتيريا سي شل',
    categoryEn: 'Fast Casual & Cafeteria Chain',
    categoryAr: 'سلسلة مطاعم وكافتيريات سريعة',
    badgeEn: '70+ Outlets In UAE',
    badgeAr: 'أكثر من 70 فرعاً بالإمارات',
    branchesCount: '70+',
    logoUrl: seashellLogo,
    accentColor: {
      bg: 'bg-emerald-50 dark:bg-emerald-950/40',
      border: 'border-emerald-200 dark:border-emerald-800/70 hover:border-emerald-400',
      text: 'text-emerald-700 dark:text-emerald-300',
      badgeBg: 'bg-emerald-100 dark:bg-emerald-900/60',
      badgeText: 'text-emerald-800 dark:text-emerald-200',
      gradient: 'from-emerald-600 to-teal-700'
    }
  },
  {
    id: 'al-joulan-group',
    nameEn: 'Al Joulan Cafeteria Group',
    nameAr: 'مجموعة كافتيريا الجولان',
    categoryEn: 'Grills, Juices & Kitchen Network',
    categoryAr: 'شبكة مشاوي وعصائر وكافتيريات',
    badgeEn: '14+ Branches Active',
    badgeAr: '14+ فرعاً معتمداً',
    branchesCount: '14+',
    logoUrl: alJoulanLogo,
    accentColor: {
      bg: 'bg-rose-50 dark:bg-rose-950/40',
      border: 'border-rose-200 dark:border-rose-800/70 hover:border-rose-400',
      text: 'text-rose-700 dark:text-rose-300',
      badgeBg: 'bg-rose-100 dark:bg-rose-900/60',
      badgeText: 'text-rose-800 dark:text-rose-200',
      gradient: 'from-rose-500 to-red-600'
    }
  },
  {
    id: 'golden-fork-group',
    nameEn: 'Golden Fork Restaurant Group',
    nameAr: 'سلسلة مطاعم الشوكة الذهبية',
    categoryEn: 'Seafood & Multi-Cuisine Dining',
    categoryAr: 'مطاعم مأكولات بحرية وعالمية',
    badgeEn: 'Multi-Emirate Chain',
    badgeAr: 'انتشار في مختلف الإمارات',
    branchesCount: '15+',
    logoUrl: goldenForkLogo,
    accentColor: {
      bg: 'bg-red-50 dark:bg-red-950/40',
      border: 'border-red-200 dark:border-red-800/70 hover:border-red-400',
      text: 'text-red-700 dark:text-red-300',
      badgeBg: 'bg-red-100 dark:bg-red-900/60',
      badgeText: 'text-red-800 dark:text-red-200',
      gradient: 'from-red-600 to-amber-600'
    }
  },
  {
    id: 'sadaf-group',
    nameEn: 'Sadaf Restaurants Group',
    nameAr: 'مجموعة مطاعم صدف',
    categoryEn: 'Fine Dining & Persian Banquets',
    categoryAr: 'مطاعم راقية ومطابخ ولائم كبرى',
    badgeEn: 'Premium Dining Chain',
    badgeAr: 'سلسلة مطاعم راقية',
    branchesCount: '9+',
    logoUrl: sadafLogo,
    accentColor: {
      bg: 'bg-rose-50 dark:bg-rose-950/40',
      border: 'border-rose-200 dark:border-rose-800/70 hover:border-rose-400',
      text: 'text-rose-700 dark:text-rose-300',
      badgeBg: 'bg-rose-100 dark:bg-rose-900/60',
      badgeText: 'text-rose-800 dark:text-rose-200',
      gradient: 'from-rose-700 to-red-900'
    }
  },
  {
    id: 'tea-park-group',
    nameEn: 'Tea Park Cafeteria Group',
    nameAr: 'مجموعة كافتيريا تي بارك',
    categoryEn: 'Specialty Beverages & Quick Service',
    categoryAr: 'مشروبات مميزة ووجبات سريعة',
    badgeEn: 'Al Ain & Abu Dhabi Outlets',
    badgeAr: 'فروع العين وأبوظبي',
    branchesCount: '11+',
    logoUrl: teaParkLogo,
    accentColor: {
      bg: 'bg-amber-50 dark:bg-amber-950/40',
      border: 'border-amber-200 dark:border-amber-800/70 hover:border-amber-400',
      text: 'text-amber-800 dark:text-amber-300',
      badgeBg: 'bg-amber-100 dark:bg-amber-900/60',
      badgeText: 'text-amber-900 dark:text-amber-200',
      gradient: 'from-amber-600 to-yellow-500'
    }
  },
  {
    id: 'al-ajwaa-group',
    nameEn: 'Al Ajwaa Group',
    nameAr: 'مجموعة كافتيريا الأجواء',
    categoryEn: 'High-Volume Commercial Kitchens',
    categoryAr: 'مطابخ تجارية وكافتيريات نشطة',
    badgeEn: '10+ Outlets Network',
    badgeAr: 'شبكة من 10+ فروع',
    branchesCount: '10+',
    logoUrl: alAjwaaLogo,
    accentColor: {
      bg: 'bg-emerald-50 dark:bg-emerald-950/40',
      border: 'border-emerald-200 dark:border-emerald-800/70 hover:border-emerald-400',
      text: 'text-emerald-700 dark:text-emerald-300',
      badgeBg: 'bg-emerald-100 dark:bg-emerald-900/60',
      badgeText: 'text-emerald-800 dark:text-emerald-200',
      gradient: 'from-emerald-600 to-amber-700'
    }
  },
  {
    id: 'harassi-sweets',
    nameEn: 'Harassi Sweets & Bakeries',
    nameAr: 'حلويات ومخابز الهراصي',
    categoryEn: 'Traditional Sweets & Central Bakeries',
    categoryAr: 'حلويات شرقية ومخابز مركزية',
    badgeEn: 'Central Bakery Facilities',
    badgeAr: 'معامل ومطابخ إنتاج مركزية',
    branchesCount: '8+',
    logoUrl: harassiLogo,
    accentColor: {
      bg: 'bg-cyan-50 dark:bg-cyan-950/40',
      border: 'border-cyan-200 dark:border-cyan-800/70 hover:border-cyan-400',
      text: 'text-cyan-700 dark:text-cyan-300',
      badgeBg: 'bg-cyan-100 dark:bg-cyan-900/60',
      badgeText: 'text-cyan-800 dark:text-cyan-200',
      gradient: 'from-cyan-600 to-blue-700'
    }
  },
  {
    id: 'royal-bakeries',
    nameEn: 'Royal Bakeries & Confectionery',
    nameAr: 'مجموعة مخابز وحلويات رويال',
    categoryEn: 'Industrial Baking & Pastry Units',
    categoryAr: 'وحدات مخابز وحلويات صناعية',
    badgeEn: 'Heavy Grease Traps',
    badgeAr: 'مصائد دهون ذات سعات كبرى',
    branchesCount: '6+',
    logoUrl: royalBakersLogo,
    accentColor: {
      bg: 'bg-amber-50 dark:bg-amber-950/40',
      border: 'border-amber-200 dark:border-amber-800/70 hover:border-amber-400',
      text: 'text-amber-800 dark:text-amber-300',
      badgeBg: 'bg-amber-100 dark:bg-amber-900/60',
      badgeText: 'text-amber-900 dark:text-amber-200',
      gradient: 'from-amber-700 to-yellow-600'
    }
  },
  {
    id: 'al-fanar-group',
    nameEn: 'Al Fanar Restaurant & Cafe',
    nameAr: 'مجموعة مطاعم وكافيه الفنار',
    categoryEn: 'Emirati Heritage & Hospitality',
    categoryAr: 'أصالة المأكولات الإماراتية والضيافة',
    badgeEn: 'Official UAE Heritage Chain',
    badgeAr: 'سلسلة التراث الإماراتي',
    branchesCount: '7+',
    logoUrl: alFanarLogo,
    accentColor: {
      bg: 'bg-yellow-50 dark:bg-yellow-950/40',
      border: 'border-yellow-200 dark:border-yellow-800/70 hover:border-yellow-400',
      text: 'text-yellow-800 dark:text-yellow-300',
      badgeBg: 'bg-yellow-100 dark:bg-yellow-900/60',
      badgeText: 'text-yellow-900 dark:text-yellow-200',
      gradient: 'from-yellow-600 to-amber-700'
    }
  }
];

/** Real Client Brand Image Renderer */
const RealClientLogoImage: React.FC<{ item: TrustedClientItem }> = ({ item }) => {
  return (
    <div className="w-13 h-13 rounded-2xl bg-white dark:bg-slate-900 p-1 shadow-md shrink-0 border border-slate-200 dark:border-slate-700/80 flex items-center justify-center overflow-hidden relative group-hover:scale-105 transition-transform">
      <img
        src={item.logoUrl}
        alt={item.nameEn}
        referrerPolicy="no-referrer"
        className="w-full h-full object-contain filter contrast-105"
        loading="lazy"
      />
    </div>
  );
};

interface TrustedClientsBannerProps {
  showHeading?: boolean;
  className?: string;
  variant?: 'full' | 'compact' | 'bottom-dock';
}

export const TrustedClientsBanner: React.FC<TrustedClientsBannerProps> = ({
  showHeading = true,
  className = '',
  variant = 'full'
}) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const [hoveredClient, setHoveredClient] = useState<TrustedClientItem | null>(null);

  // Duplicate items twice to ensure a perfectly seamless loop without blank pauses
  const marqueeItems = [...TRUSTED_CLIENTS_LIST, ...TRUSTED_CLIENTS_LIST, ...TRUSTED_CLIENTS_LIST];

  return (
    <section className={`w-full overflow-hidden relative ${className}`}>
      {showHeading && (
        <div className="max-w-7xl mx-auto px-4 sm:px-8 mb-6 text-center space-y-2.5">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-black uppercase tracking-wider bg-indigo-500/10 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shadow-2xs">
            <Award className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>{isAr ? 'كبار شركاء النجاح المعتمدين' : 'TRUSTED BY UAE\'S LEADING F&B GROUPS'}</span>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
          </div>

          <h3 className="text-xl sm:text-2xl md:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
            {isAr
              ? 'شريك الخدمات المعتمد لكبرى مجموعات المطاعم والكافتيريات في الإمارات'
              : "Powering Service for UAE's Top Cafeteria & Restaurant Groups"}
          </h3>

          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-3xl mx-auto font-medium leading-relaxed">
            {isAr
              ? 'نقدم خدمات معتمدة لتنظيف وصيانة مصائد الدهون، جرعات بكتيرية حيوية، الغسيل بالضغط العالي (Jet Cleaning)، وإصدار شهادات فورية برمز QR لكبرى شبكات المطاعم.'
              : 'Providing certified grease trap services, eco-dosing biological enzymes, jet cleaning, and instant QR municipal compliance certificates for premier commercial networks.'}
          </p>
        </div>
      )}

      {/* Marquee Outer Container with Gradient Masking Edges */}
      <div className="relative w-full overflow-hidden py-3 bg-gradient-to-b from-transparent via-slate-100/60 dark:via-slate-900/60 to-transparent border-y border-slate-200/80 dark:border-slate-800/80">
        
        {/* Left Fade Gradient */}
        <div className="absolute left-0 top-0 bottom-0 w-16 sm:w-32 z-20 pointer-events-none bg-gradient-to-r from-slate-50 dark:from-slate-950 to-transparent" />
        
        {/* Right Fade Gradient */}
        <div className="absolute right-0 top-0 bottom-0 w-16 sm:w-32 z-20 pointer-events-none bg-gradient-to-l from-slate-50 dark:from-slate-950 to-transparent" />

        {/* The Infinite Scrolling Track */}
        <div className="flex gap-4 animate-marquee hover:[animation-play-state:paused] cursor-grab active:cursor-grabbing select-none py-2">
          {marqueeItems.map((item, index) => {
            const isHovered = hoveredClient?.id === item.id;
            return (
              <div
                key={`${item.id}-${index}`}
                onMouseEnter={() => setHoveredClient(item)}
                onMouseLeave={() => setHoveredClient(null)}
                className={`flex-shrink-0 w-72 sm:w-80 bg-white dark:bg-slate-900/90 border ${
                  item.accentColor.border
                } rounded-2xl p-4 shadow-sm hover:shadow-md transition-all duration-300 transform hover:-translate-y-1 relative group overflow-hidden`}
              >
                {/* Top Subtle Glow */}
                <div className={`absolute top-0 right-0 w-24 h-24 bg-gradient-to-br ${item.accentColor.gradient} opacity-5 group-hover:opacity-15 rounded-full blur-xl transition-opacity`} />

                <div className="flex items-start gap-3.5 relative z-10">
                  {/* Real Authentic Brand Logo Image */}
                  <RealClientLogoImage item={item} />

                  {/* Brand Names and Categorization */}
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[9.5px] font-mono font-extrabold uppercase tracking-widest px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                        {item.branchesCount} {isAr ? 'فروع' : 'Units'}
                      </span>
                      <span className="flex items-center gap-1 text-[9.5px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                        <CheckCircle2 className="w-2.5 h-2.5" />
                        <span>{isAr ? 'معتمد' : 'Verified'}</span>
                      </span>
                    </div>

                    <h4 className="text-sm font-black text-slate-900 dark:text-white truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                      {isAr ? item.nameAr : item.nameEn}
                    </h4>
                    
                    <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
                      {isAr ? item.nameEn : item.nameAr}
                    </p>

                    <div className="pt-1.5 flex items-center justify-between border-t border-slate-100 dark:border-slate-800/80 mt-1.5 text-[10px]">
                      <span className="text-slate-500 dark:text-slate-400 font-medium truncate">
                        {isAr ? item.categoryAr : item.categoryEn}
                      </span>
                      <span className="font-bold text-indigo-600 dark:text-indigo-400 shrink-0 flex items-center gap-0.5 font-mono">
                        <ShieldCheck className="w-3 h-3 text-emerald-500" />
                        <span>SLA</span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Trust Badges Strip Under Banner */}
      <div className="max-w-7xl mx-auto px-4 sm:px-8 mt-5">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-center">
          <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex items-center justify-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 shadow-2xs">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>{isAr ? 'امتثال 100% لاشتراطات البلدية' : '100% Municipal Compliance'}</span>
          </div>

          <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex items-center justify-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 shadow-2xs">
            <Sparkles className="w-4 h-4 text-indigo-500 shrink-0" />
            <span>{isAr ? 'جرعات بكتيرية حيوية للقضاء على الروائح' : 'Bio-Enzymatic Odor Elimination'}</span>
          </div>

          <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex items-center justify-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 shadow-2xs">
            <Award className="w-4 h-4 text-cyan-500 shrink-0" />
            <span>{isAr ? 'شهادات فورية برمز QR معتمد' : 'Instant QR Inspection Certs'}</span>
          </div>

          <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex items-center justify-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 shadow-2xs">
            <CheckCircle2 className="w-4 h-4 text-amber-500 shrink-0" />
            <span>{isAr ? 'عقود سنوية وتغطية شاملة SLA' : 'Fixed Annual SLA Coverage'}</span>
          </div>
        </div>
      </div>
    </section>
  );
};

export default TrustedClientsBanner;
