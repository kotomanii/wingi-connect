import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  MessageSquare, 
  Send, 
  Paperclip, 
  Image as ImageIcon, 
  CheckCheck, 
  Clock, 
  Radio, 
  Megaphone, 
  AlertTriangle, 
  CheckCircle2, 
  Sparkles, 
  ShieldCheck, 
  User, 
  Building2, 
  RefreshCw, 
  X, 
  Volume2, 
  VolumeX, 
  Smartphone, 
  ChevronRight,
  Headphones,
  Info,
  Maximize2,
  Minimize2
} from 'lucide-react';
import { db, collection, addDoc, onSnapshot, query, where, orderBy, limit } from '../firebase';
import { Client, EmployeeChatMessage, BroadcastRecord } from '../types';
import { compressImage } from '../utils/imageUtils';
import { 
  dispatchPushForMessage, 
  isPushSupported, 
  getNotificationPermission, 
  subscribeDeviceToPush 
} from '../utils/pushNotifications';

interface ClientChatAndAnnouncementsProps {
  client: Client;
  language: 'en' | 'ar';
  isFloating?: boolean;
  onClose?: () => void;
  defaultSubTab?: 'chat' | 'announcements';
}

export default function ClientChatAndAnnouncements({
  client,
  language,
  isFloating = false,
  onClose,
  defaultSubTab = 'chat'
}: ClientChatAndAnnouncementsProps) {
  const isAr = language === 'ar';

  const [activeTab, setActiveTab] = useState<'chat' | 'announcements'>(defaultSubTab);
  const [messages, setMessages] = useState<EmployeeChatMessage[]>([]);
  const [announcements, setAnnouncements] = useState<BroadcastRecord[]>([]);
  const [inputText, setInputText] = useState('');
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [selectedTag, setSelectedTag] = useState<'urgent' | 'info' | undefined>(undefined);
  const [previewMedia, setPreviewMedia] = useState<string | null>(null);
  const [readAnnouncementIds, setReadAnnouncementIds] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem(`wingi_client_read_announcements_${client.id}`);
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch {
      return new Set();
    }
  });

  const [pushStatus, setPushStatus] = useState<string>('default');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Auto-subscribe client device for background push notifications
  useEffect(() => {
    if (isPushSupported() && client.id) {
      setPushStatus(getNotificationPermission());
      subscribeDeviceToPush({
        role: 'client',
        clientId: client.id,
        clientName: client.name,
        userId: client.id
      }).then(res => {
        setPushStatus(res.permission);
      }).catch(err => console.warn('[Client Push] Auto-subscribe error:', err));
    }
  }, [client.id, client.name]);

  // Play audio chime for incoming messages
  const playChime = () => {
    if (!soundEnabled) return;
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
    } catch (_) {}
  };

  // 1. Listen to real-time chat messages scoped strictly to this client
  useEffect(() => {
    if (!client.id) return;

    const chatColl = collection(db, 'chat_messages');
    const msgMap = new Map<string, EmployeeChatMessage>();

    const rebuildMessages = () => {
      const list = Array.from(msgMap.values()).sort((a, b) =>
        (a.timestamp || '').localeCompare(b.timestamp || '')
      );
      setMessages(prev => {
        if (list.length > prev.length) {
          const lastMsg = list[list.length - 1];
          if (lastMsg && lastMsg.senderId !== client.id && lastMsg.senderRole !== 'client') {
            playChime();
          }
        }
        return list;
      });
      try {
        localStorage.setItem(`wingi_client_last_read_chat_${client.id}`, new Date().toISOString());
      } catch (_) {}
    };

    const handleSnap = (snapshot: any) => {
      snapshot.forEach((docSnap: any) => {
        msgMap.set(docSnap.id, { id: docSnap.id, ...(docSnap.data() as EmployeeChatMessage) });
      });
      rebuildMessages();
    };

    const unsubChannel = onSnapshot(
      query(chatColl, where('channelId', '==', client.id), limit(150)),
      handleSnap,
      (err) => console.warn('Client chat channel subscription warning:', err)
    );
    const unsubRecipient = onSnapshot(
      query(chatColl, where('recipientId', '==', client.id), limit(150)),
      handleSnap,
      (err) => console.warn('Client chat recipient subscription warning:', err)
    );
    const unsubSender = onSnapshot(
      query(chatColl, where('senderId', '==', client.id), limit(150)),
      handleSnap,
      (err) => console.warn('Client chat sender subscription warning:', err)
    );

    return () => {
      unsubChannel();
      unsubRecipient();
      unsubSender();
    };
  }, [client.id, client.email, client.name]);

  // 2. Listen to official company announcements (broadcasts)
  useEffect(() => {
    const handleBroadcastEvent = () => {
      try {
        const cached = localStorage.getItem('wingi_cached_broadcasts');
        if (cached) {
          const list = JSON.parse(cached);
          if (Array.isArray(list)) {
            const clientList = list.filter((b: BroadcastRecord) => {
              if (b.audienceType === 'all_employees') return false;
              if (b.audienceType === 'selected_contacts') {
                const ids = b.recipientIds || [];
                const names = b.recipientNames || [];
                return ids.includes(client.id || '') || ids.includes(client.email || '') || names.includes(client.name || '');
              }
              return true;
            });
            setAnnouncements(clientList);
          }
        }
      } catch (_) {}
    };

    window.addEventListener('wingi-new-broadcast', handleBroadcastEvent);

    // Initial load from cache
    handleBroadcastEvent();

    let unsubscribe = () => {};
    try {
      const broadColl = collection(db, 'broadcasts');
      unsubscribe = onSnapshot(broadColl, (snapshot) => {
        const list: BroadcastRecord[] = [];
        snapshot.forEach((docSnap) => {
          const data = { id: docSnap.id, ...(docSnap.data() as BroadcastRecord) };

          // Exclude staff-only broadcasts
          if (data.audienceType === 'all_employees') return;

          // If selected contacts, ensure client is in recipient list
          if (data.audienceType === 'selected_contacts') {
            const ids = data.recipientIds || [];
            const names = data.recipientNames || [];
            const isTarget = 
              ids.includes(client.id || '') || 
              ids.includes(client.email || '') || 
              names.includes(client.name || '');
            if (!isTarget) return;
          }

          list.push(data);
        });

        // Safely sort newest first in memory
        list.sort((a, b) => new Date(b.timestamp || b.createdAt || 0).getTime() - new Date(a.timestamp || a.createdAt || 0).getTime());
        setAnnouncements(list);
      }, (err) => {
        console.warn('Client announcements listener warning:', err);
      });
    } catch (e) {
      console.warn('Failed to listen to broadcasts:', e);
    }

    return () => {
      unsubscribe();
      window.removeEventListener('wingi-new-broadcast', handleBroadcastEvent);
    };
  }, [client.id, client.email, client.name]);

  // Scroll to bottom on new messages
  useEffect(() => {
    if (activeTab === 'chat') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, activeTab]);

  // Send message from client to operations
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = inputText.trim();
    if (!text && !attachedImage) return;

    setIsSending(true);

    const newMsg: EmployeeChatMessage = {
      channelId: client.id || 'general',
      senderId: client.id || 'client_user',
      senderName: client.name || 'Commercial Client',
      senderRole: 'client' as any,
      senderAvatarColor: 'bg-emerald-600',
      content: text,
      timestamp: new Date().toISOString(),
      tag: selectedTag,
      mediaUrl: attachedImage || undefined,
      mediaType: attachedImage ? 'image' : undefined,
      recipientId: 'operations',
      recipientName: 'Wingi Operations Team'
    };

    // Optimistic UI update
    const optimisticMsg: EmployeeChatMessage = { ...newMsg, id: `local_${Date.now()}` };
    setMessages(prev => [...prev, optimisticMsg]);
    setInputText('');
    setAttachedImage(null);
    setSelectedTag(undefined);

    try {
      await addDoc(collection(db, 'chat_messages'), newMsg);

      // Dispatch background push notification to wake staff devices even if app is closed
      await dispatchPushForMessage({
        senderName: client.name,
        senderId: client.id,
        content: text || (attachedImage ? 'Photo attached' : 'New message'),
        channelId: client.id,
        recipientName: 'Wingi Operations Team',
        mediaType: attachedImage ? 'image' : undefined
      });
    } catch (err) {
      console.warn('Failed to send client message to Firestore:', err);
    } finally {
      setIsSending(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const compressed = await compressImage(reader.result as string, 1200, 0.75);
        setAttachedImage(compressed);
      } catch (err) {
        setAttachedImage(reader.result as string);
      }
    };
    reader.readAsDataURL(file);
  };

  const markAnnouncementRead = (id: string) => {
    const next = new Set(readAnnouncementIds);
    next.add(id);
    setReadAnnouncementIds(next);
    try {
      localStorage.setItem(`wingi_client_read_announcements_${client.id}`, JSON.stringify(Array.from(next)));
    } catch (_) {}
  };

  const unreadAnnouncementsCount = announcements.filter(a => a.id && !readAnnouncementIds.has(a.id)).length;

  return (
    <div className={`flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xl overflow-hidden ${
      isFloating ? 'h-[520px] w-full max-w-lg' : 'h-[720px] w-full max-w-5xl mx-auto'
    }`}>
      {/* Top Header Bar */}
      <div className="p-4 bg-slate-900 dark:bg-slate-950 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-indigo-600 to-indigo-500 flex items-center justify-center font-black text-white shadow-md shadow-indigo-900/40 shrink-0">
            <Building2 className="w-5 h-5 text-indigo-100" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-extrabold text-sm sm:text-base text-white truncate">
                {language === 'ar' ? (client.nameAr || client.name) : client.name}
              </h3>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 whitespace-nowrap">
                {isAr ? 'مباشر' : 'Live Sync'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 truncate">
              {isAr ? 'خدمة العملاء والعمليات الميدانية على مدار 24 ساعة' : '24/7 Operations & Municipal Compliance Desk'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Sound Toggle */}
          <button
            type="button"
            onClick={() => setSoundEnabled(!soundEnabled)}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer"
            title={soundEnabled ? (isAr ? 'كتم الصوت' : 'Mute sound') : (isAr ? 'تفعيل الصوت' : 'Enable sound')}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
          </button>

          {/* Close button if modal */}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-800 hover:bg-rose-900 text-slate-400 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Primary Sub-Tab Switcher: 💬 Chat vs 📢 Announcements */}
      <div className="flex items-center bg-slate-100 dark:bg-slate-950 p-1.5 border-b border-slate-200 dark:border-slate-800 shrink-0 gap-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('chat')}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-black transition flex items-center justify-center gap-2 cursor-pointer ${
            activeTab === 'chat'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-200/60 dark:hover:bg-slate-900'
          }`}
        >
          <MessageSquare className="w-4 h-4" />
          <span>{isAr ? 'محادثة العمليات المباشرة' : 'Live Operations Chat'}</span>
          {messages.length > 0 && (
            <span className="text-[10px] font-mono opacity-80">({messages.length})</span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('announcements')}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-black transition flex items-center justify-center gap-2 cursor-pointer relative ${
            activeTab === 'announcements'
              ? 'bg-amber-600 text-white shadow-md shadow-amber-600/30'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-200/60 dark:hover:bg-slate-900'
          }`}
        >
          <Radio className="w-4 h-4" />
          <span>{isAr ? 'التعاميم والإعلانات الرسمية' : 'Official Announcements'}</span>
          {unreadAnnouncementsCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-mono tabular-nums font-black bg-rose-500 text-white whitespace-nowrap">
              {unreadAnnouncementsCount}
            </span>
          )}
        </button>
      </div>

      {/* VIEW 1: LIVE CHAT AREA */}
      {activeTab === 'chat' && (
        <div className="flex-1 flex flex-col min-h-0 bg-slate-50 dark:bg-slate-900/60">
          {/* Messages Stream */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-3 text-slate-400">
                <div className="w-14 h-14 rounded-3xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/40 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                  <Headphones className="w-7 h-7" />
                </div>
                <div>
                  <h4 className="text-sm font-extrabold text-slate-800 dark:text-slate-200">
                    {isAr ? 'مرحباً بك في المحادثة المباشرة مع وينجي' : 'Welcome to Wingi Direct Support'}
                  </h4>
                  <p className="text-xs text-slate-500 max-w-xs mt-1">
                    {isAr 
                      ? 'يمكنك التواصل مباشرة مع فريق العمليات والمشرف الميداني المخصص لمصيدة الدهون الخاصة بك في أي وقت.'
                      : 'Send direct messages, emergency alerts, or attach photos to your assigned operations technician.'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5 justify-center max-w-sm pt-2">
                  <button
                    type="button"
                    onClick={() => setInputText(isAr ? 'نرجو تحديد موعد شفط طارئ لمصيدة الدهون اليوم' : 'Request emergency suction visit today')}
                    className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-500 text-slate-700 dark:text-slate-300 transition cursor-pointer"
                  >
                    🚨 {isAr ? 'طلب شفط طارئ' : 'Emergency Suction'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputText(isAr ? 'نرجو إرسال شهادة المطابقة الرسمية للبلدية' : 'Please issue official municipality certificate')}
                    className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-500 text-slate-700 dark:text-slate-300 transition cursor-pointer"
                  >
                    📄 {isAr ? 'شهادة البلدية' : 'Municipality Certificate'}
                  </button>
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isClient = msg.senderRole === 'client' || msg.senderId === client.id;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isClient ? 'items-end' : 'items-start'} space-y-1 animate-fade-in`}
                  >
                    {/* Sender Tag Header */}
                    <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-bold px-1">
                      <span>{isClient ? (isAr ? 'أنت (العميل)' : 'You') : (msg.senderName || 'Wingi Support')}</span>
                      {!isClient && (
                        <span className="px-1.5 py-0.2 bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 rounded-sm text-[9px] uppercase font-mono">
                          {msg.senderRole || 'Staff'}
                        </span>
                      )}
                      <span>·</span>
                      <span className="font-mono text-slate-400">
                        {msg.timestamp ? new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                      </span>
                    </div>

                    {/* Speech Bubble */}
                    <div
                      className={`max-w-[85%] sm:max-w-[75%] rounded-2xl p-3 sm:p-3.5 shadow-xs text-xs sm:text-sm font-medium leading-relaxed ${
                        isClient
                          ? 'bg-indigo-600 text-white rounded-br-xs'
                          : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-bl-xs'
                      }`}
                    >
                      {/* Priority Tag if any */}
                      {msg.tag && (
                        <div className="mb-1.5">
                          <span className={`inline-block px-2 py-0.5 rounded-md text-[9.5px] font-black uppercase font-mono ${
                            msg.tag === 'urgent'
                              ? 'bg-rose-500 text-white'
                              : 'bg-indigo-700 text-white'
                          }`}>
                            {msg.tag === 'urgent' ? '🚨 URGENT' : 'ℹ️ INFO'}
                          </span>
                        </div>
                      )}

                      {/* Text content */}
                      {msg.content && (
                        <p className="whitespace-pre-wrap select-text">{msg.content}</p>
                      )}

                      {/* Attached media */}
                      {msg.mediaUrl && (
                        <div className="mt-2 rounded-xl overflow-hidden border border-black/10 cursor-pointer">
                          <img
                            src={msg.mediaUrl}
                            alt="Attached"
                            className="w-full max-h-56 object-cover hover:scale-105 transition"
                            onClick={() => setPreviewMedia(msg.mediaUrl || null)}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Image Preview Thumb before sending */}
          {attachedImage && (
            <div className="p-2 px-4 bg-indigo-50/80 dark:bg-indigo-950/40 border-t border-indigo-200 dark:border-indigo-900/60 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <img src={attachedImage} alt="Preview" className="w-10 h-10 rounded-lg object-cover border border-indigo-300" />
                <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
                  {isAr ? 'صورة جاهزة للإرسال' : 'Photo ready to send'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAttachedImage(null)}
                className="p-1 rounded-lg text-rose-600 hover:bg-rose-100 dark:hover:bg-rose-950 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Message Input Bar */}
          <form
            onSubmit={handleSendMessage}
            className="p-3 bg-white dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 space-y-2 shrink-0"
          >
            {/* Quick action tags */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <span className="text-[10px] font-mono text-slate-400 font-bold uppercase shrink-0">
                {isAr ? 'وسم:' : 'Tag:'}
              </span>
              <button
                type="button"
                onClick={() => setSelectedTag(selectedTag === 'urgent' ? undefined : 'urgent')}
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition cursor-pointer shrink-0 ${
                  selectedTag === 'urgent'
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                🚨 {isAr ? 'طارئ' : 'Urgent'}
              </button>
              <button
                type="button"
                onClick={() => setSelectedTag(selectedTag === 'info' ? undefined : 'info')}
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition cursor-pointer shrink-0 ${
                  selectedTag === 'info'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                ℹ️ {isAr ? 'استفسار' : 'Inquiry'}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="file"
                ref={fileInputRef}
                accept="image/*"
                onChange={handleImageUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-indigo-600 hover:border-indigo-400 bg-slate-50 dark:bg-slate-900 transition cursor-pointer shrink-0"
                title={isAr ? 'إرفاق صورة للمصيدة' : 'Attach trap photo'}
              >
                <ImageIcon className="w-4 h-4" />
              </button>

              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={isAr ? 'اكتب رسالتك لفريق الدعم والعمليات...' : 'Type message to Wingi Operations...'}
                className="flex-1 py-2.5 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs sm:text-sm placeholder:text-slate-400 focus:outline-none focus:border-indigo-600 transition font-medium"
              />

              <button
                type="submit"
                disabled={isSending || (!inputText.trim() && !attachedImage)}
                className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-md shadow-indigo-600/30 transition cursor-pointer shrink-0"
              >
                {isSending ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>{isAr ? 'إرسال' : 'Send'}</span>
                    <Send className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* VIEW 2: ANNOUNCEMENTS FEED */}
      {activeTab === 'announcements' && (
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-50 dark:bg-slate-900/60 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                {isAr ? 'التعاميم والإعلانات المعتمدة' : 'Official Operations Bulletins'}
              </h4>
              <p className="text-xs text-slate-500">
                {isAr ? 'إشعارات الصيانة، تعليمات البلدية، والقرارات الإدارية الخاصة بفرعك' : 'Municipal standards, scheduled maintenance warnings & compliance directives'}
              </p>
            </div>
            <span className="text-xs font-mono font-bold text-slate-400">
              {announcements.length} {isAr ? 'تعميم' : 'Bulletins'}
            </span>
          </div>

          {announcements.length === 0 ? (
            <div className="text-center p-12 text-slate-400 space-y-2">
              <Megaphone className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-700" />
              <p className="text-xs font-bold">
                {isAr ? 'لا توجد تعاميم جديدة حالياً' : 'No active announcements at present.'}
              </p>
            </div>
          ) : (
            announcements.map((item) => {
              const isRead = item.id ? readAnnouncementIds.has(item.id) : true;
              const isUrgent = item.priority === 'urgent';

              return (
                <div
                  key={item.id}
                  onClick={() => item.id && markAnnouncementRead(item.id)}
                  className={`p-4 sm:p-5 rounded-2xl border transition shadow-xs ${
                    isUrgent
                      ? 'bg-rose-50/60 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/50'
                      : !isRead
                      ? 'bg-white dark:bg-slate-800 border-indigo-300 dark:border-indigo-800 shadow-indigo-100 dark:shadow-none'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase font-mono whitespace-nowrap ${
                        isUrgent
                          ? 'bg-rose-600 text-white'
                          : 'bg-indigo-600 text-white'
                      }`}>
                        {isUrgent ? '🚨 URGENT NOTICE' : '📢 ANNOUNCEMENT'}
                      </span>

                      {!isRead && (
                        <span className="px-2 py-0.5 rounded-md text-[9px] font-mono font-bold bg-amber-400 text-slate-950">
                          NEW
                        </span>
                      )}
                    </div>

                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {item.timestamp ? new Date(item.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
                    </span>
                  </div>

                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white mt-2">
                    {isAr ? (item.titleAr || item.title) : item.title}
                  </h3>

                  <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 font-medium leading-relaxed mt-2 whitespace-pre-wrap select-text">
                    {isAr ? (item.messageAr || item.message) : item.message}
                  </p>

                  {item.mediaUrl && (
                    <div className="mt-3 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 max-w-md cursor-pointer">
                      <img
                        src={item.mediaUrl}
                        alt="Announcement Attachment"
                        className="w-full max-h-64 object-cover hover:scale-102 transition"
                        onClick={() => setPreviewMedia(item.mediaUrl || null)}
                      />
                    </div>
                  )}

                  <div className="mt-3 pt-3 border-t border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between text-[11px] text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                      <span>{item.senderName || 'Wingi Operations Management'}</span>
                    </span>

                    <button
                      type="button"
                      onClick={() => item.id && markAnnouncementRead(item.id)}
                      className="text-indigo-600 dark:text-indigo-400 font-bold hover:underline cursor-pointer"
                    >
                      {isAr ? 'تم الاطلاع والاعتماد' : 'Acknowledge'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Lightbox for Image Preview */}
      {previewMedia && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setPreviewMedia(null)}
        >
          <div className="relative max-w-4xl max-h-[90vh] bg-transparent">
            <button
              type="button"
              onClick={() => setPreviewMedia(null)}
              className="absolute top-2 right-2 p-2 rounded-full bg-black/60 text-white hover:bg-black/80 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <img src={previewMedia} alt="Full Preview" className="max-w-full max-h-[85vh] rounded-2xl object-contain shadow-2xl" />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Persistent Floating Chat Bubble widget for Client Portal
 */
export function ClientFloatingChatBubble({
  client,
  language,
  onOpenFullTab
}: {
  client: Client;
  language: 'en' | 'ar';
  onOpenFullTab: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const isAr = language === 'ar';

  // Listen to unread messages count (scoped to this client)
  useEffect(() => {
    if (!client.id) return;
    const chatColl = collection(db, 'chat_messages');
    const unreadMap = new Map<string, EmployeeChatMessage>();

    const recalcUnread = () => {
      let count = 0;
      const lastRead = localStorage.getItem(`wingi_client_last_read_chat_${client.id}`) || '';
      unreadMap.forEach((data) => {
        const isFromStaff = data.senderRole !== 'client' && data.senderId !== client.id;
        if (isFromStaff && (!lastRead || (data.timestamp || '') > lastRead)) {
          count++;
        }
      });
      setUnreadCount(count);
    };

    const handleSnap = (snapshot: any) => {
      snapshot.forEach((docSnap: any) => {
        unreadMap.set(docSnap.id, docSnap.data() as EmployeeChatMessage);
      });
      recalcUnread();
    };

    const unsubChannel = onSnapshot(
      query(chatColl, where('channelId', '==', client.id), limit(50)),
      handleSnap
    );
    const unsubDirect = onSnapshot(
      query(chatColl, where('recipientId', '==', client.id), limit(50)),
      handleSnap
    );

    return () => {
      unsubChannel();
      unsubDirect();
    };
  }, [client.id]);

  return (
    <>
      {/* Floating Messenger Modal Drawer */}
      {isOpen && (
        <div className="fixed bottom-20 right-4 sm:right-6 z-50 animate-slide-up">
          <ClientChatAndAnnouncements
            client={client}
            language={language}
            isFloating={true}
            onClose={() => setIsOpen(false)}
          />
        </div>
      )}

      {/* Floating Action Circle Button */}
      <div className="fixed bottom-5 right-5 sm:right-6 z-40 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="relative p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 text-white shadow-xl shadow-indigo-600/40 hover:scale-105 active:scale-95 transition cursor-pointer flex items-center justify-center border border-indigo-400/40"
          title={isAr ? 'محادثة العمليات والتعاميم المباشرة' : 'Live Chat & Announcements'}
        >
          {isOpen ? (
            <X className="w-6 h-6 text-white" />
          ) : (
            <MessageSquare className="w-6 h-6 text-white" />
          )}

          {unreadCount > 0 && !isOpen && (
            <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-500 text-white font-mono font-black text-[10px] flex items-center justify-center border-2 border-white shadow-md animate-bounce">
              {unreadCount}
            </span>
          )}
        </button>
      </div>
    </>
  );
}
