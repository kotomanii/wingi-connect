import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  MessageSquare, 
  Send, 
  Paperclip, 
  Image as ImageIcon, 
  Smile, 
  Search, 
  Users, 
  Hash, 
  User as UserIcon, 
  ShieldAlert, 
  Clock, 
  CheckCheck, 
  X, 
  ChevronDown, 
  Bell, 
  Volume2, 
  VolumeX, 
  Sparkles, 
  AlertTriangle, 
  CheckCircle2, 
  Truck, 
  Maximize2, 
  Minimize2,
  PhoneCall,
  RefreshCw,
  Info,
  PanelLeftClose,
  PanelLeft
} from 'lucide-react';
import { db, collection, onSnapshot, addDoc, query, orderBy, limit } from '../firebase';
import { EmployeeChatMessage, UserProfile, UserRole } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { compressImage } from '../utils/imageUtils';

interface EmployeeChatProps {
  currentUser: UserProfile;
  userProfiles: UserProfile[];
  isFloating?: boolean;
  onClose?: () => void;
}

interface ChannelDef {
  id: string;
  nameEn: string;
  nameAr: string;
  icon: any;
  color: string;
  descriptionEn: string;
  descriptionAr: string;
}

const CHANNELS: ChannelDef[] = [
  {
    id: 'general',
    nameEn: 'General Team',
    nameAr: 'الفريق العام',
    icon: Hash,
    color: 'text-indigo-500 bg-indigo-50 dark:bg-indigo-950/50',
    descriptionEn: 'Company-wide announcements & general communication',
    descriptionAr: 'إعلانات وتواصل عام لجميع أفراد الشركة',
  },
  {
    id: 'operations',
    nameEn: 'Field Operations',
    nameAr: 'العمليات والميدان',
    icon: Truck,
    color: 'text-emerald-500 bg-emerald-50 dark:bg-emerald-950/50',
    descriptionEn: 'Daily routes, grease trap cleans, fleet updates',
    descriptionAr: 'مسارات العمل اليومية، تنظيف المصائد، حركة الأسطول',
  },
  {
    id: 'management',
    nameEn: 'Management & Finance',
    nameAr: 'الإدارة والمالية',
    icon: Users,
    color: 'text-violet-500 bg-violet-50 dark:bg-violet-950/50',
    descriptionEn: 'Contract approvals, payments, operational decisions',
    descriptionAr: 'اعتمادات العقود والمدفوعات والقرارات التشغيلية',
  },
  {
    id: 'urgent_alerts',
    nameEn: 'Urgent & Damage Alerts',
    nameAr: 'بلاغات الطوارئ والأعطال',
    icon: AlertTriangle,
    color: 'text-rose-500 bg-rose-50 dark:bg-rose-950/50',
    descriptionEn: 'Critical field issues, trap damages, client emergencies',
    descriptionAr: 'بلاغات الأعطال الحرجة، كسور المصائد، الحالات الطارئة',
  },
];

const QUICK_TAGS = [
  { id: 'urgent', labelEn: '🚨 Urgent', labelAr: '🚨 طارئ', color: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950 dark:text-rose-300 dark:border-rose-800' },
  { id: 'en_route', labelEn: '📍 En Route', labelAr: '📍 في الطريق', color: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950 dark:text-sky-300 dark:border-sky-800' },
  { id: 'completed', labelEn: '✅ Done', labelAr: '✅ تم الإنجاز', color: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800' },
  { id: 'info', labelEn: 'ℹ️ Info', labelAr: 'ℹ️ معلومة', color: 'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-950 dark:text-indigo-300 dark:border-indigo-800' },
];

export default function EmployeeChat({ currentUser, userProfiles, isFloating = false, onClose }: EmployeeChatProps) {
  const { language, isRtl } = useLanguage();
  const isAr = language === 'ar';

  const [activeChannelId, setActiveChannelId] = useState<string>('general');
  const [selectedDmUser, setSelectedDmUser] = useState<UserProfile | null>(null);
  const [messages, setMessages] = useState<EmployeeChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [selectedTag, setSelectedTag] = useState<'urgent' | 'completed' | 'info' | 'en_route' | undefined>(undefined);
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Derive all active team members (deduping by email/id)
  const allEmployees = useMemo(() => {
    const list: UserProfile[] = [];
    const seen = new Set<string>();

    const addSafe = (u: UserProfile) => {
      const key = (u.email || u.id || u.name).toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(u);
      }
    };

    userProfiles.forEach(addSafe);
    return list;
  }, [userProfiles]);

  // Compute DM channel ID deterministically
  const currentChannelKey = useMemo(() => {
    if (selectedDmUser) {
      const ids = [currentUser.id || currentUser.email, selectedDmUser.id || selectedDmUser.email].sort();
      return `dm_${ids[0]}_${ids[1]}`;
    }
    return activeChannelId;
  }, [selectedDmUser, activeChannelId, currentUser]);

  // Real-time Firestore sync with local fallback
  useEffect(() => {
    const chatColl = collection(db, 'chat_messages');
    const q = query(chatColl, orderBy('timestamp', 'asc'), limit(300));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: EmployeeChatMessage[] = [];
        snapshot.forEach((doc) => {
          list.push({ id: doc.id, ...(doc.data() as EmployeeChatMessage) });
        });
        setMessages(list);
        try {
          localStorage.setItem('wingi_cached_chat_messages', JSON.stringify(list));
        } catch (e) {}
      },
      (err) => {
        console.warn('Firestore chat onSnapshot error (using local cache):', err);
        const cached = localStorage.getItem('wingi_cached_chat_messages');
        if (cached) {
          try {
            setMessages(JSON.parse(cached));
          } catch (e) {}
        }
      }
    );

    return () => unsubscribe();
  }, []);

  // Filter messages for current channel or DM
  const channelMessages = useMemo(() => {
    return messages.filter((m) => {
      if (selectedDmUser) {
        return m.channelId === currentChannelKey;
      }
      return m.channelId === activeChannelId;
    });
  }, [messages, selectedDmUser, currentChannelKey, activeChannelId]);

  // Filter by search query if present
  const displayedMessages = useMemo(() => {
    if (!searchQuery.trim()) return channelMessages;
    const q = searchQuery.toLowerCase();
    return channelMessages.filter(
      (m) =>
        m.content.toLowerCase().includes(q) ||
        m.senderName.toLowerCase().includes(q) ||
        (m.tag && m.tag.toLowerCase().includes(q))
    );
  }, [channelMessages, searchQuery]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [displayedMessages]);

  // Handle Photo Attachment with compression
  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      alert(isAr ? 'حجم الصورة كبير جداً، يرجى اختيار صورة أصغر من 15 ميجابايت' : 'Image is too large. Please select an image under 15MB');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const compressed = await compressImage(reader.result as string, 900, 0.65);
        setAttachedImage(compressed);
      } catch (err) {
        setAttachedImage(reader.result as string);
      }
    };
    reader.readAsDataURL(file);
  };

  // Play subtle chime on outgoing/incoming message
  const playChime = () => {
    if (!soundEnabled) return;
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.1); // A5
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
    } catch (e) {}
  };

  // Send Message
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = inputText.trim();
    if (!text && !attachedImage) return;

    setIsSending(true);

    const newMsg: EmployeeChatMessage = {
      channelId: currentChannelKey,
      senderId: currentUser.id || currentUser.email || 'emp_user',
      senderName: currentUser.name || 'Team Member',
      senderRole: currentUser.role || 'technician',
      senderAvatarColor: currentUser.avatarColor || 'bg-indigo-600',
      senderPhoto: currentUser.photo,
      content: text,
      timestamp: new Date().toISOString(),
      tag: selectedTag,
      mediaUrl: attachedImage || undefined,
      mediaType: attachedImage ? 'image' : undefined,
      mediaName: attachedImage ? `photo_${Date.now()}.jpg` : undefined,
      recipientId: selectedDmUser?.id,
      recipientName: selectedDmUser?.name,
    };

    try {
      await addDoc(collection(db, 'chat_messages'), newMsg);
      playChime();
      setInputText('');
      setAttachedImage(null);
      setSelectedTag(undefined);
    } catch (err) {
      console.warn('Direct Firestore write failed, writing locally:', err);
      // Local optimistic update
      setMessages((prev) => [...prev, { ...newMsg, id: `local_${Date.now()}` }]);
      playChime();
      setInputText('');
      setAttachedImage(null);
      setSelectedTag(undefined);
    } finally {
      setIsSending(false);
    }
  };

  // Quick preset messages
  const sendQuickReply = (text: string, tag?: 'urgent' | 'completed' | 'info' | 'en_route') => {
    setInputText(text);
    if (tag) setSelectedTag(tag);
  };

  const renderInnerContent = () => (
    <>
      {/* Header Bar */}
      <div className="px-5 py-3.5 bg-slate-900 dark:bg-slate-950 text-white flex items-center justify-between gap-3 border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-2xl bg-indigo-600 text-white shadow-md shadow-indigo-900/40">
            <MessageSquare className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-black tracking-tight text-white">
                {isAr ? 'الرسائل' : 'Messages'}
              </h3>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse mr-1" />
                Live Sync
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-medium">
              {selectedDmUser 
                ? (isAr ? `محادثة خاصة مع ${selectedDmUser.name}` : `Direct message with ${selectedDmUser.name}`)
                : (isAr ? (CHANNELS.find(c => c.id === activeChannelId)?.nameAr || 'القناة العامة') : (CHANNELS.find(c => c.id === activeChannelId)?.nameEn || 'General Team'))
              }
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Toggle Channels & DMs Sidebar */}
          <button
            type="button"
            onClick={() => setIsSidebarOpen(prev => !prev)}
            className={`p-2 rounded-xl transition cursor-pointer flex items-center gap-1 ${
              isSidebarOpen 
                ? 'text-indigo-400 bg-slate-800' 
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
            title={isSidebarOpen ? (isAr ? 'إخفاء القنوات والجهات لتوسيع الدردشة' : 'Hide channels sidebar for wide chat') : (isAr ? 'إظهار القنوات وجهات الاتصال' : 'Show channels & team members')}
          >
            {isSidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeft className="w-4 h-4" />}
          </button>

          {/* Sound Toggle */}
          <button
            type="button"
            onClick={() => setSoundEnabled(!soundEnabled)}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            title={soundEnabled ? (isAr ? 'كتم صوت الرسائل' : 'Mute message sounds') : (isAr ? 'تفعيل الصوت' : 'Enable sounds')}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4" />}
          </button>

          {/* Maximize / Half-screen Toggle */}
          {isFloating && (
            <button
              type="button"
              onClick={() => setIsMaximized(prev => !prev)}
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              title={isMaximized ? (isAr ? 'استعادة إلى نصف الشاشة' : 'Restore half screen') : (isAr ? 'تكبير لشاشة كاملة' : 'Maximize window')}
            >
              {isMaximized ? <Minimize2 className="w-4 h-4 text-amber-400" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}

          {/* Close button if floating */}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              title={isAr ? 'إغلاق نافذة الرسائل' : 'Close Messages'}
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Workspace Layout */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Sidebar: Channels & Team Members */}
        {isSidebarOpen && (
          <div className="w-44 sm:w-52 bg-slate-50 dark:bg-slate-950/70 border-r border-slate-200 dark:border-slate-800 flex flex-col shrink-0 overflow-y-auto animate-fade-in">
            {/* Channels Section */}
            <div className="p-2.5 space-y-1">
              <span className="px-2 text-[10px] font-black uppercase tracking-wider text-slate-400">
                {isAr ? 'قنوات الرسائل' : 'Message Channels'}
              </span>
              {CHANNELS.map((ch) => {
                const Icon = ch.icon;
                const isActive = !selectedDmUser && activeChannelId === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      setSelectedDmUser(null);
                      setActiveChannelId(ch.id);
                    }}
                    className={`w-full p-2 rounded-xl flex items-center gap-2 text-xs font-bold transition text-left cursor-pointer ${
                      isActive
                        ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/30 font-black'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <div className={`p-1.5 rounded-lg shrink-0 ${isActive ? 'bg-indigo-700 text-white' : ch.color}`}>
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <span className="truncate">{isAr ? ch.nameAr : ch.nameEn}</span>
                  </button>
                );
              })}
            </div>

            <div className="h-px bg-slate-200 dark:bg-slate-800 mx-3 my-1" />

            {/* Direct Messages Section */}
            <div className="p-2.5 space-y-1 flex-1">
              <div className="flex items-center justify-between px-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  {isAr ? 'رسائل مباشرة' : 'Direct Messages'}
                </span>
                <span className="text-[9px] font-mono text-slate-400">
                  {allEmployees.length}
                </span>
              </div>

              {allEmployees.map((emp) => {
                const isSelected = selectedDmUser?.id === emp.id || selectedDmUser?.email === emp.email;
                const isSelf = emp.id === currentUser.id || emp.email === currentUser.email;
                return (
                  <button
                    key={emp.id || emp.email}
                    type="button"
                    onClick={() => {
                      setSelectedDmUser(emp);
                    }}
                    className={`w-full p-2 rounded-xl flex items-center gap-2 text-xs font-bold transition text-left cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-600 text-white shadow-sm font-black'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black text-white shrink-0 shadow-2xs ${emp.avatarColor || 'bg-slate-600'}`}>
                      {emp.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 truncate">
                      <div className="flex items-center gap-1">
                        <span className="truncate">{emp.name}</span>
                        {isSelf && (
                          <span className="text-[8px] opacity-75">({isAr ? 'أنت' : 'You'})</span>
                        )}
                      </div>
                      <span className="text-[9px] font-mono opacity-70 block capitalize truncate">
                        {emp.role}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Current User Info Card */}
            <div className="p-2.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 shrink-0">
              <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-black text-white shrink-0 ${currentUser.avatarColor || 'bg-indigo-600'}`}>
                {currentUser.name.charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 truncate">
                <h5 className="text-[11px] font-black text-slate-800 dark:text-white truncate">
                  {currentUser.name}
                </h5>
                <span className="text-[9px] font-mono text-indigo-600 dark:text-indigo-400 font-bold uppercase truncate block">
                  {currentUser.role}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Right Pane: Message Feed & Input */}
        <div className="flex-1 flex flex-col bg-white dark:bg-slate-900 min-w-0">
          {/* Channel Info Subheader & Search */}
          <div className="px-3.5 py-2 bg-slate-50/80 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 flex-wrap">
            <div className="flex items-center gap-2 truncate min-w-0">
              {!isSidebarOpen && (
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(true)}
                  className="p-1 px-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 text-[10px] font-bold inline-flex items-center gap-1 hover:bg-indigo-100 cursor-pointer shrink-0"
                  title={isAr ? 'إظهار القنوات وجهات الاتصال' : 'Show channels'}
                >
                  <PanelLeft className="w-3.5 h-3.5" />
                  <span className="hidden xs:inline">{isAr ? 'القنوات' : 'Rooms'}</span>
                </button>
              )}
              {selectedDmUser ? (
                <>
                  <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-black text-white shrink-0 ${selectedDmUser.avatarColor || 'bg-indigo-600'}`}>
                    {selectedDmUser.name.charAt(0).toUpperCase()}
                  </div>
                  <span className="text-xs font-black text-slate-900 dark:text-white truncate">
                    {selectedDmUser.name}
                  </span>
                  <span className="text-[9px] font-mono text-slate-400 uppercase font-bold shrink-0">
                    [{selectedDmUser.role}]
                  </span>
                </>
              ) : (
                <>
                  <Hash className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span className="text-xs font-black text-slate-900 dark:text-white truncate">
                    {isAr ? (CHANNELS.find(c => c.id === activeChannelId)?.nameAr) : (CHANNELS.find(c => c.id === activeChannelId)?.nameEn)}
                  </span>
                  <span className="text-[10px] text-slate-400 truncate hidden md:inline">
                    — {isAr ? (CHANNELS.find(c => c.id === activeChannelId)?.descriptionAr) : (CHANNELS.find(c => c.id === activeChannelId)?.descriptionEn)}
                  </span>
                </>
              )}
            </div>

            {/* Quick in-channel Search */}
            <div className="relative w-32 sm:w-44 shrink-0">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isAr ? 'بحث في الرسائل...' : 'Search...'}
                className="w-full pl-8 pr-2.5 py-1 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-hidden focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Messages Feed */}
          <div className="flex-1 p-4 overflow-y-auto space-y-3.5">
            {displayedMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400 space-y-2">
                <div className="p-4 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400">
                  <MessageSquare className="w-8 h-8" />
                </div>
                <h4 className="text-sm font-black text-slate-700 dark:text-slate-300">
                  {isAr ? 'لا توجد رسائل هنا بعد' : 'No messages in this channel yet'}
                </h4>
                <p className="text-xs text-slate-500 max-w-xs">
                  {isAr 
                    ? 'ابدأ المحادثة مع زملائك في الفريق لمشاركة التحديثات والصور الميدانية.' 
                    : 'Start the conversation with your team members to share field updates and photos.'}
                </p>
                {/* Suggested Starters */}
                <div className="pt-3 flex flex-wrap justify-center gap-1.5 max-w-sm">
                  <button
                    type="button"
                    onClick={() => sendQuickReply(isAr ? 'السلام عليكم فريق العمل، جاهز للميدان.' : 'Good morning team, ready for today\'s routes.', 'info')}
                    className="px-2.5 py-1 text-[10px] font-bold rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950 text-slate-600 dark:text-slate-300 hover:text-indigo-600 transition"
                  >
                    {isAr ? '👋 جاهز للميدان' : '👋 Ready for routes'}
                  </button>
                  <button
                    type="button"
                    onClick={() => sendQuickReply(isAr ? 'تم الانتهاء من تنظيف المصيدة وتسليم التقرير.' : 'Grease trap clean completed, report submitted.', 'completed')}
                    className="px-2.5 py-1 text-[10px] font-bold rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950 text-slate-600 dark:text-slate-300 hover:text-emerald-600 transition"
                  >
                    {isAr ? '✅ تم إنجاز الخدمة' : '✅ Service completed'}
                  </button>
                </div>
              </div>
            ) : (
              displayedMessages.map((msg, idx) => {
                const isMe = msg.senderId === (currentUser.id || currentUser.email) || msg.senderName === currentUser.name;
                const timeStr = new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

                return (
                  <div
                    key={msg.id || idx}
                    className={`flex items-start gap-2.5 ${isMe ? 'flex-row-reverse' : 'flex-row'}`}
                  >
                    {/* Avatar */}
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-black text-white shrink-0 shadow-xs ${msg.senderAvatarColor || 'bg-slate-600'}`}
                      title={`${msg.senderName} (${msg.senderRole})`}
                    >
                      {msg.senderName.charAt(0).toUpperCase()}
                    </div>

                    {/* Bubble Content */}
                    <div className={`max-w-[80%] space-y-1 ${isMe ? 'items-end' : 'items-start'}`}>
                      {/* Sender Meta */}
                      <div className={`flex items-center gap-1.5 text-[10px] ${isMe ? 'flex-row-reverse' : 'flex-row'}`}>
                        <span className="font-bold text-slate-700 dark:text-slate-300">
                          {isMe ? (isAr ? 'أنت' : 'You') : msg.senderName}
                        </span>
                        <span className="font-mono text-[9px] px-1 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 uppercase font-semibold">
                          {msg.senderRole}
                        </span>
                        <span className="text-slate-400 text-[9px] font-mono">
                          {timeStr}
                        </span>
                      </div>

                      {/* Bubble */}
                      <div className={`p-3 rounded-2xl shadow-xs space-y-1.5 ${
                        isMe
                          ? 'bg-indigo-600 text-white rounded-tr-xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-tl-xs'
                      }`}>
                        {/* Status Tag Pill if present */}
                        {msg.tag && (
                          <div>
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider border ${
                              msg.tag === 'urgent'
                                ? 'bg-rose-500/20 text-rose-100 border-rose-300'
                                : msg.tag === 'completed'
                                ? 'bg-emerald-500/20 text-emerald-100 border-emerald-300'
                                : msg.tag === 'en_route'
                                ? 'bg-sky-500/20 text-sky-100 border-sky-300'
                                : 'bg-indigo-500/20 text-indigo-100 border-indigo-300'
                            }`}>
                              {QUICK_TAGS.find(t => t.id === msg.tag)?.labelEn || msg.tag}
                            </span>
                          </div>
                        )}

                        {/* Text Message */}
                        {msg.content && (
                          <p className="text-xs leading-relaxed font-medium whitespace-pre-wrap select-text">
                            {msg.content}
                          </p>
                        )}

                        {/* Media Attachment */}
                        {msg.mediaUrl && (
                          <div className="pt-1">
                            <img
                              src={msg.mediaUrl}
                              alt="Attachment"
                              onClick={() => setPreviewImage(msg.mediaUrl || null)}
                              className="rounded-xl max-h-48 object-cover border border-white/20 hover:opacity-95 transition cursor-pointer shadow-sm"
                            />
                            <span className="text-[9px] opacity-75 block mt-0.5">
                              {isAr ? 'اضغط لتكبير الصورة' : 'Click to enlarge'}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Quick Reply Bar */}
          <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-950/40 border-t border-slate-200 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto shrink-0">
            <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider shrink-0">
              {isAr ? 'ردود سريعة:' : 'Quick:'}
            </span>
            {[
              { text: isAr ? 'في الطريق للموقع 📍' : 'On my way to location 📍', tag: 'en_route' as const },
              { text: isAr ? 'تم الانتهاء ورفع التقرير ✅' : 'Completed & report submitted ✅', tag: 'completed' as const },
              { text: isAr ? 'يوجد انسداد / عطل طارئ 🚨' : 'Emergency blockage / damage 🚨', tag: 'urgent' as const },
              { text: isAr ? 'تم استلام الدفعة 💰' : 'Payment received 💰', tag: 'info' as const },
            ].map((q, i) => (
              <button
                key={i}
                type="button"
                onClick={() => sendQuickReply(q.text, q.tag)}
                className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-indigo-950 hover:text-indigo-600 transition shrink-0 cursor-pointer"
              >
                {q.text}
              </button>
            ))}
          </div>

          {/* Attached Image Preview */}
          {attachedImage && (
            <div className="p-2.5 bg-indigo-50/70 dark:bg-indigo-950/40 border-t border-indigo-200 dark:border-indigo-800 flex items-center justify-between gap-2 shrink-0 animate-fade-in">
              <div className="flex items-center gap-2">
                <img src={attachedImage} alt="Preview" className="w-10 h-10 rounded-lg object-cover border border-indigo-300" />
                <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                  {isAr ? 'صورة مرفقة جاهزة للإرسال' : 'Photo attachment ready to send'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAttachedImage(null)}
                className="p-1 rounded-lg text-rose-600 hover:bg-rose-100 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Input & Action Bar */}
          <form onSubmit={handleSendMessage} className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0 space-y-2">
            {/* Tag Selection Row */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar shrink-0">
              <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider shrink-0">
                {isAr ? 'وسم الرسالة:' : 'Tag:'}
              </span>
              {QUICK_TAGS.map((t) => {
                const isSelected = selectedTag === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTag(isSelected ? undefined : (t.id as any))}
                    className={`px-2 py-0.5 rounded-md text-[9px] font-bold transition border cursor-pointer shrink-0 ${
                      isSelected
                        ? t.color + ' ring-1 ring-offset-1'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {isAr ? t.labelAr : t.labelEn}
                  </button>
                );
              })}
            </div>

            {/* Input Row */}
            <div className="flex items-center gap-2">
              {/* Photo Upload Button */}
              <input
                type="file"
                ref={fileInputRef}
                onChange={handlePhotoSelect}
                accept="image/*"
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950 transition cursor-pointer shrink-0"
                title={isAr ? 'إرفاق صورة ميدانية' : 'Attach field photo'}
              >
                <ImageIcon className="w-4 h-4" />
              </button>

              {/* Text Input */}
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={isAr ? 'اكتب رسالتك لزملائك هنا... (اضغط Enter للإرسال)' : 'Type your message to the team... (Press Enter to send)'}
                className="flex-1 px-3.5 py-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              />

              {/* Send Button */}
              <button
                type="submit"
                disabled={isSending || (!inputText.trim() && !attachedImage)}
                className="p-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold transition shadow-md shadow-indigo-600/30 cursor-pointer shrink-0 flex items-center justify-center"
                title={isAr ? 'إرسال' : 'Send'}
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Lightbox Modal for Photo Preview */}
      {previewImage && (
        <div 
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 backdrop-blur-xs cursor-pointer animate-fade-in"
        >
          <div className="relative max-w-2xl max-h-[85vh] bg-slate-900 p-2 rounded-2xl border border-slate-700">
            <img src={previewImage} alt="Enlarged" className="max-w-full max-h-[80vh] rounded-xl object-contain" />
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              className="absolute top-4 right-4 p-2 rounded-full bg-black/70 text-white hover:bg-black transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}
    </>
  );

  if (isFloating) {
    return (
      <div 
        className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-xs flex justify-end rtl:justify-start animate-fade-in"
        onClick={onClose}
      >
        <div 
          className={`h-full flex flex-col bg-white dark:bg-slate-900 shadow-2xl border-l rtl:border-l-0 rtl:border-r border-slate-200 dark:border-slate-800 overflow-hidden transition-all duration-300 ${
            isMaximized 
              ? 'w-full' 
              : 'w-full sm:w-[560px] md:w-[620px] lg:w-[680px] xl:w-1/2 max-w-full'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {renderInnerContent()}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-2xl transition-all duration-200">
      {renderInnerContent()}
    </div>
  );
}
