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
  PanelLeft,
  ArrowLeft,
  Smartphone,
  Check,
  Radio,
  Megaphone,
  Plus,
  PlusCircle,
  UsersRound,
  UserCheck,
  Shield,
  Award,
  Trash2,
  LogOut,
  FolderPlus,
  Building2
} from 'lucide-react';
import { db, collection, onSnapshot, addDoc, setDoc, updateDoc, deleteDoc, doc, query, orderBy, limit } from '../firebase';
import { EmployeeChatMessage, UserProfile, UserRole, Client, BroadcastRecord, ChatGroup } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { compressImage } from '../utils/imageUtils';
import { isPushSupported, getNotificationPermission, subscribeDeviceToPush, dispatchPushForMessage, dispatchPushForBroadcast } from '../utils/pushNotifications';
import BroadcastModal from './BroadcastModal';

interface EmployeeChatProps {
  currentUser: UserProfile;
  userProfiles: UserProfile[];
  clients?: Client[];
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
    id: 'broadcasts',
    nameEn: 'Broadcasts Hub',
    nameAr: 'مركز البث والتعاميم',
    icon: Radio,
    color: 'text-rose-500 bg-rose-50 dark:bg-rose-950/50',
    descriptionEn: 'Official management broadcasts & priority notices',
    descriptionAr: 'التعاميم والبلاغات الرسمية المعتمدة من الإدارة والمالك',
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

const MEMBER_COLORS = [
  'text-emerald-500 dark:text-emerald-400',
  'text-sky-500 dark:text-sky-400',
  'text-purple-500 dark:text-purple-400',
  'text-amber-500 dark:text-amber-400',
  'text-rose-500 dark:text-rose-400',
  'text-cyan-500 dark:text-cyan-400',
  'text-pink-500 dark:text-pink-400',
  'text-indigo-500 dark:text-indigo-400'
];

export default function EmployeeChat({ currentUser, userProfiles, clients = [], isFloating = false, onClose }: EmployeeChatProps) {
  const { language, isRtl } = useLanguage();
  const isAr = language === 'ar';

  const [mainViewMode, setMainViewMode] = useState<'chats' | 'announcements'>('chats');
  const [activeChannelId, setActiveChannelId] = useState<string>('general');
  const [selectedDmUser, setSelectedDmUser] = useState<UserProfile | null>(null);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<ChatGroup | null>(null);
  const [chatGroups, setChatGroups] = useState<ChatGroup[]>([]);
  const [broadcastsList, setBroadcastsList] = useState<BroadcastRecord[]>([]);
  const [sidebarFilterTab, setSidebarFilterTab] = useState<'all' | 'clients' | 'direct' | 'groups' | 'channels'>('all');
  const [announcementFilter, setAnnouncementFilter] = useState<'all' | 'urgent' | 'employees' | 'clients'>('all');

  const [messages, setMessages] = useState<EmployeeChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [selectedTag, setSelectedTag] = useState<'urgent' | 'completed' | 'info' | 'en_route' | undefined>(undefined);
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isBroadcastModalOpen, setIsBroadcastModalOpen] = useState(false);

  // Active Broadcast banner state
  const [activeBroadcastBanner, setActiveBroadcastBanner] = useState<BroadcastRecord | null>(null);

  // Group creation modal state
  const [isCreateGroupModalOpen, setIsCreateGroupModalOpen] = useState(false);
  const [isGroupInfoModalOpen, setIsGroupInfoModalOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupNameAr, setNewGroupNameAr] = useState('');
  const [newGroupEmoji, setNewGroupEmoji] = useState('🚛');
  const [newGroupColor, setNewGroupColor] = useState('bg-indigo-600');
  const [newGroupSelectedMembers, setNewGroupSelectedMembers] = useState<Set<string>>(new Set());
  const [newGroupSearch, setNewGroupSearch] = useState('');
  const [isSavingGroup, setIsSavingGroup] = useState(false);

  // Permission check for Manager, Owner, and IT Manager
  const canBroadcast = useMemo(() => {
    if (!currentUser) return false;
    const role = (currentUser.role || '').toLowerCase();
    const email = (currentUser.email || '').toLowerCase();
    return (
      role === 'owner' ||
      role === 'manager' ||
      role === 'it' ||
      role === 'it_manager' ||
      role === 'admin' ||
      email.includes('itzjustahmed@gmail.com') ||
      email.includes('itsjustahmed@gmail.com') ||
      email === 'it@wingico.com'
    );
  }, [currentUser]);

  const [searchQuery, setSearchQuery] = useState('');
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [floatingWidth, setFloatingWidth] = useState<'half' | 'wide' | 'full'>('half');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [mobileView, setMobileView] = useState<'rooms' | 'chat'>('chat');
  const [pushPermission, setPushPermission] = useState<string>('default');
  const [isPushActive, setIsPushActive] = useState<boolean>(false);

  useEffect(() => {
    if (isPushSupported()) {
      const perm = getNotificationPermission();
      setPushPermission(perm);
      setIsPushActive(perm === 'granted');
    }
  }, []);

  const handleTogglePush = async () => {
    const res = await subscribeDeviceToPush({
      role: currentUser.role as any,
      userId: currentUser.id,
      userName: currentUser.name
    });
    setPushPermission(res.permission);
    setIsPushActive(res.success);
  };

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

  // Compute DM channel ID, Client ID, or Group channel ID deterministically
  const currentChannelKey = useMemo(() => {
    if (selectedClient && selectedClient.id) {
      return selectedClient.id;
    }
    if (selectedGroup) {
      return `group_${selectedGroup.id}`;
    }
    if (selectedDmUser) {
      const ids = [currentUser.id || currentUser.email, selectedDmUser.id || selectedDmUser.email].sort();
      return `dm_${ids[0]}_${ids[1]}`;
    }
    return activeChannelId;
  }, [selectedClient, selectedGroup, selectedDmUser, activeChannelId, currentUser]);

  // 1. Real-time Firestore sync with local fallback for chat_messages
  useEffect(() => {
    const chatColl = collection(db, 'chat_messages');
    const q = query(chatColl, orderBy('timestamp', 'asc'), limit(400));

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

  // 2. Real-time Firestore sync for WhatsApp-like chat_groups
  useEffect(() => {
    const defaultSeedGroups: ChatGroup[] = [
      {
        id: 'ops_fleet_al_ain',
        name: 'Al Ain Operations Fleet',
        nameAr: 'أسطول العمليات الميدانية - العين',
        description: 'Daily grease trap suction routes, tanker updates, and site dispatches',
        avatarEmoji: '🚛',
        avatarColor: 'bg-emerald-600',
        createdBy: 'system',
        createdByName: 'Operations Dispatch',
        createdAt: new Date().toISOString(),
        memberIds: allEmployees.map(e => e.id || e.email),
        memberNames: allEmployees.map(e => e.name),
        lastMessage: 'Ready for today\'s scheduled runs in Al Ain Industrial & Hili.',
        lastMessageTime: new Date().toISOString(),
        lastMessageSender: 'Operations Dispatch'
      },
      {
        id: 'emergency_rapid_response',
        name: 'Emergency & Rapid Response 24/7',
        nameAr: 'الطوارئ والتدخل السريع 24/7',
        description: 'Urgent trap blockages, overflow suction, and municipal emergency calls',
        avatarEmoji: '🚨',
        avatarColor: 'bg-rose-600',
        createdBy: 'system',
        createdByName: 'IT Dispatch',
        createdAt: new Date().toISOString(),
        memberIds: allEmployees.map(e => e.id || e.email),
        memberNames: allEmployees.map(e => e.name),
        lastMessage: 'Emergency standby active across all Al Ain sectors.',
        lastMessageTime: new Date().toISOString(),
        lastMessageSender: 'IT Dispatch'
      },
      {
        id: 'management_quality_desk',
        name: 'Management & Quality Desk',
        nameAr: 'الإدارة وضبط الجودة والشهادات',
        description: 'Contract reviews, municipal audit certificates, and manager approvals',
        avatarEmoji: '📋',
        avatarColor: 'bg-purple-600',
        createdBy: 'system',
        createdByName: 'Management',
        createdAt: new Date().toISOString(),
        memberIds: allEmployees.filter(e => ['owner', 'manager', 'it', 'it_manager', 'admin'].includes((e.role || '').toLowerCase())).map(e => e.id || e.email),
        memberNames: allEmployees.filter(e => ['owner', 'manager', 'it', 'it_manager', 'admin'].includes((e.role || '').toLowerCase())).map(e => e.name),
        lastMessage: 'All municipal compliance records synchronized.',
        lastMessageTime: new Date().toISOString(),
        lastMessageSender: 'Management'
      }
    ];

    const groupsColl = collection(db, 'chat_groups');
    const q = query(groupsColl, orderBy('createdAt', 'desc'));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        if (!snapshot.empty) {
          const list: ChatGroup[] = [];
          snapshot.forEach((doc) => {
            list.push({ id: doc.id, ...(doc.data() as ChatGroup) });
          });
          setChatGroups(list);
          try {
            localStorage.setItem('wingi_chat_groups', JSON.stringify(list));
          } catch (e) {}
        } else {
          // If empty in Firestore, load seeds
          setChatGroups(defaultSeedGroups);
          try {
            localStorage.setItem('wingi_chat_groups', JSON.stringify(defaultSeedGroups));
          } catch (e) {}
        }
      },
      (err) => {
        console.warn('Firestore chat_groups error, loading local/seed:', err);
        const cached = localStorage.getItem('wingi_chat_groups');
        if (cached) {
          try {
            setChatGroups(JSON.parse(cached));
          } catch (e) {
            setChatGroups(defaultSeedGroups);
          }
        } else {
          setChatGroups(defaultSeedGroups);
        }
      }
    );

    return () => unsubscribe();
  }, [allEmployees]);

  // 3. Listen to broadcasts to populate full broadcastsList and display active banner
  useEffect(() => {
    const q = query(collection(db, 'broadcasts'), orderBy('timestamp', 'desc'), limit(50));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: BroadcastRecord[] = [];
        snapshot.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...(docSnap.data() as BroadcastRecord) });
        });
        setBroadcastsList(list);

        if (list.length > 0) {
          const latestDoc = list[0];
          const ageHours = (Date.now() - new Date(latestDoc.timestamp).getTime()) / (1000 * 60 * 60);
          if (ageHours <= 48 && (latestDoc.audienceType === 'all_employees' || latestDoc.audienceType === 'selected_contacts')) {
            setActiveBroadcastBanner(latestDoc);
          } else {
            setActiveBroadcastBanner(null);
          }
        } else {
          setActiveBroadcastBanner(null);
        }
      },
      (err) => {
        console.warn('Broadcast listener error in EmployeeChat:', err);
      }
    );

    return () => unsubscribe();
  }, []);

  // Filter messages for current channel, Client, DM or Group
  const channelMessages = useMemo(() => {
    return messages.filter((m) => {
      if (selectedClient) {
        const cId = selectedClient.id || '';
        const cEmail = selectedClient.email || '';
        const cName = (selectedClient.name || '').toLowerCase();
        return (
          m.channelId === cId ||
          m.recipientId === cId ||
          m.senderId === cId ||
          m.recipientId === cEmail ||
          m.senderId === cEmail ||
          (m.recipientName && m.recipientName.toLowerCase() === cName) ||
          (m.channelId && m.channelId.includes(cId))
        );
      }
      if (selectedGroup) {
        return m.channelId === currentChannelKey || m.groupId === selectedGroup.id;
      }
      if (selectedDmUser) {
        return m.channelId === currentChannelKey;
      }
      if (activeChannelId === 'broadcasts') {
        return m.isBroadcast === true;
      }
      return m.channelId === activeChannelId;
    });
  }, [messages, selectedClient, selectedGroup, selectedDmUser, currentChannelKey, activeChannelId]);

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

  // Send Message (Direct, Channel, or WhatsApp Group)
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = inputText.trim();
    if (!text && !attachedImage) return;

    setIsSending(true);

    const recipientId = selectedClient?.id || selectedDmUser?.id;
    const recipientName = selectedClient?.name || selectedDmUser?.name;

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
      recipientId,
      recipientName,
      groupId: selectedGroup?.id,
      groupName: selectedGroup?.name
    };

    // Optimistic local update with immediate local persistence
    const optimisticMsg: EmployeeChatMessage = { ...newMsg, id: `local_${Date.now()}` };
    setMessages((prev) => {
      const next = [...prev, optimisticMsg];
      try {
        localStorage.setItem('wingi_cached_chat_messages', JSON.stringify(next));
      } catch (e) {}
      return next;
    });
    playChime();
    setInputText('');
    setAttachedImage(null);
    setSelectedTag(undefined);

    try {
      await addDoc(collection(db, 'chat_messages'), newMsg);

      // Dispatch background push notification to wake offline devices even if app is closed
      try {
        await dispatchPushForMessage({
          senderName: currentUser.name,
          senderId: currentUser.id || currentUser.email,
          content: text || (attachedImage ? 'Photo attached' : 'New message'),
          recipientId,
          recipientName,
          channelId: currentChannelKey,
          groupId: selectedGroup?.id,
          groupName: selectedGroup?.name,
          mediaType: attachedImage ? 'image' : undefined
        });
      } catch (pushErr) {
        console.warn('Background push dispatch error:', pushErr);
      }

      // If sending to a group, update group's last message
      if (selectedGroup) {
        try {
          const groupRef = doc(db, 'chat_groups', selectedGroup.id);
          await updateDoc(groupRef, {
            lastMessage: text || (attachedImage ? (isAr ? '📷 صورة مرفقة' : '📷 Photo') : ''),
            lastMessageTime: new Date().toISOString(),
            lastMessageSender: currentUser.name
          });
        } catch (err) {
          // Local fallback for group last message
          setChatGroups(prev => prev.map(g => g.id === selectedGroup.id ? {
            ...g,
            lastMessage: text || (isAr ? '📷 صورة مرفقة' : '📷 Photo'),
            lastMessageTime: new Date().toISOString(),
            lastMessageSender: currentUser.name
          } : g));
        }
      }
    } catch (err) {
      console.warn('Direct Firestore write failed, stored locally:', err);
    } finally {
      setIsSending(false);
    }
  };

  // Quick preset messages
  const sendQuickReply = (text: string, tag?: 'urgent' | 'completed' | 'info' | 'en_route') => {
    setInputText(text);
    if (tag) setSelectedTag(tag);
  };

  // Create WhatsApp-like Team Group
  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) {
      alert(isAr ? 'يرجى كتابة اسم المجموعة' : 'Please provide a group name.');
      return;
    }

    setIsSavingGroup(true);
    const groupId = `grp_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const selectedMembersList = allEmployees.filter(e => newGroupSelectedMembers.has(e.id || e.email));
    
    // Always include current user in members
    const memberIds = Array.from(new Set([
      currentUser.id || currentUser.email,
      ...selectedMembersList.map(m => m.id || m.email)
    ]));
    const memberNames = Array.from(new Set([
      currentUser.name,
      ...selectedMembersList.map(m => m.name)
    ]));

    const newGroup: ChatGroup = {
      id: groupId,
      name: newGroupName.trim(),
      nameAr: newGroupNameAr.trim() || newGroupName.trim(),
      description: isAr ? 'مجموعة تواصل ميداني رسمية' : 'Official operational field group',
      avatarEmoji: newGroupEmoji || '💬',
      avatarColor: newGroupColor || 'bg-indigo-600',
      createdBy: currentUser.id || currentUser.email,
      createdByName: currentUser.name,
      createdAt: new Date().toISOString(),
      memberIds,
      memberNames,
      lastMessage: isAr ? `أنشأ ${currentUser.name} هذه المجموعة` : `Group created by ${currentUser.name}`,
      lastMessageTime: new Date().toISOString(),
      lastMessageSender: currentUser.name
    };

    try {
      await setDoc(doc(db, 'chat_groups', groupId), newGroup);
      
      // Inject welcome message in chat_messages
      const welcomeMsg: EmployeeChatMessage = {
        channelId: `group_${groupId}`,
        senderId: currentUser.id || currentUser.email,
        senderName: currentUser.name,
        senderRole: currentUser.role,
        senderAvatarColor: currentUser.avatarColor || 'bg-indigo-600',
        content: `🎉 ${isAr ? 'مرحباً بالجميع! تم إنشاء هذه المجموعة للتنسيق والمتابعة الفورية.' : 'Welcome team! This WhatsApp group is active for instant coordination and updates.'}`,
        timestamp: new Date().toISOString(),
        groupId,
        groupName: newGroup.name,
        tag: 'info'
      };
      await addDoc(collection(db, 'chat_messages'), welcomeMsg);

      // Local update
      setChatGroups(prev => [newGroup, ...prev]);
      try {
        localStorage.setItem('wingi_chat_groups', JSON.stringify([newGroup, ...chatGroups]));
      } catch (err) {}

      // Select newly created group
      setSelectedGroup(newGroup);
      setSelectedDmUser(null);
      setIsCreateGroupModalOpen(false);
      setNewGroupName('');
      setNewGroupNameAr('');
      setNewGroupSelectedMembers(new Set());
      setMobileView('chat');
    } catch (err) {
      console.warn('Failed to save group to Firestore, saving locally:', err);
      setChatGroups(prev => [newGroup, ...prev]);
      setSelectedGroup(newGroup);
      setSelectedDmUser(null);
      setIsCreateGroupModalOpen(false);
      setMobileView('chat');
    } finally {
      setIsSavingGroup(false);
    }
  };

  // Member Color by Name Hash
  const getSenderColor = (name: string) => {
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    const idx = Math.abs(hash) % MEMBER_COLORS.length;
    return MEMBER_COLORS[idx];
  };

  const renderInnerContent = () => (
    <>
      {/* Top Header Bar */}
      <div className="px-3.5 sm:px-5 py-3 sm:py-3.5 bg-slate-900 dark:bg-slate-950 text-white flex items-center justify-between gap-2.5 sm:gap-3 border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          {/* Mobile Back Button when in Chat View */}
          {mobileView === 'chat' && (
            <button
              type="button"
              onClick={() => setMobileView('rooms')}
              className="sm:hidden p-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black flex items-center gap-1 shadow-sm active:scale-95 shrink-0 cursor-pointer"
              title={isAr ? 'الرجوع للقنوات والمجموعات' : 'Back to Rooms & Groups'}
            >
              <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
              <span>{isAr ? 'المحادثات' : 'Chats'}</span>
            </button>
          )}

          <div className="p-2 sm:p-2.5 rounded-2xl bg-indigo-600 text-white shadow-md shadow-indigo-900/40 shrink-0">
            <MessageSquare className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <h3 className="text-sm sm:text-base font-black tracking-tight text-white truncate">
                {isAr ? 'الرسائل والمجموعات' : 'Team Messages & WhatsApp Groups'}
              </h3>
              <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[8.5px] sm:text-[9px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse mr-1" />
                Live Sync
              </span>
            </div>
            <p className="text-[10px] sm:text-[11px] text-slate-400 font-medium truncate">
              {selectedGroup ? (
                <span className="flex items-center gap-1">
                  <span>{selectedGroup.avatarEmoji || '👥'}</span>
                  <strong className="text-white">{isAr && selectedGroup.nameAr ? selectedGroup.nameAr : selectedGroup.name}</strong>
                  <span className="text-indigo-400 font-bold">({selectedGroup.memberNames?.length || 2} {isAr ? 'أعضاء' : 'members'})</span>
                </span>
              ) : selectedDmUser ? (
                isAr ? `محادثة خاصة: ${selectedDmUser.name}` : `Direct: ${selectedDmUser.name}`
              ) : (
                isAr ? (CHANNELS.find(c => c.id === activeChannelId)?.nameAr || 'القناة العامة') : (CHANNELS.find(c => c.id === activeChannelId)?.nameEn || 'General Team')
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* New WhatsApp Group Button */}
          <button
            type="button"
            onClick={() => setIsCreateGroupModalOpen(true)}
            className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] sm:text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-md shadow-emerald-900/30 hover:scale-105 active:scale-95 transition cursor-pointer border border-emerald-400/40 shrink-0"
            title={isAr ? 'إنشاء مجموعة عمل جديدة كواتساب' : 'Create new WhatsApp-style team group'}
          >
            <UsersRound className="w-3.5 h-3.5 text-emerald-200" />
            <span className="hidden xs:inline">
              {isAr ? 'مجموعة جديدة' : 'New Group'}
            </span>
          </button>

          {/* Broadcasting Feature for Manager, Owner, and IT Manager */}
          {canBroadcast && (
            <button
              type="button"
              onClick={() => setIsBroadcastModalOpen(true)}
              className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 via-rose-500 to-indigo-600 hover:from-amber-400 hover:to-indigo-500 text-white text-[11px] sm:text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-md shadow-rose-900/30 hover:scale-105 active:scale-95 transition cursor-pointer border border-rose-400/40 shrink-0"
              title={isAr ? 'بث رسالة للموظفين، العملاء أو جهات محددة' : 'Broadcast to employees, clients, or selected contacts'}
            >
              <Radio className="w-3.5 h-3.5 text-amber-200 animate-pulse" />
              <span className="hidden xs:inline">
                {isAr ? 'بث رسالة' : 'Broadcast'}
              </span>
            </button>
          )}

          {/* Quick Push Notification Indicator & Toggle */}
          <button
            type="button"
            onClick={handleTogglePush}
            className={`p-1.5 px-2 sm:px-2.5 rounded-xl text-[10px] sm:text-xs font-bold border transition flex items-center gap-1 cursor-pointer ${
              isPushActive
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-amber-500/20 text-amber-300 border-amber-500/40 hover:bg-amber-500/30'
            }`}
            title={isPushActive ? (isAr ? 'إشعارات الهاتف مفعّلة في الخلفية' : 'Push notifications active') : (isAr ? 'انقر لتفعيل إشعارات الهاتف' : 'Enable device push')}
          >
            <Smartphone className="w-3.5 h-3.5 text-amber-300" />
            <span className="hidden md:inline">
              {isPushActive ? (isAr ? 'إشعارات الهاتف: مفعّلة' : 'Push: Active') : (isAr ? 'تفعيل الإشعارات' : 'Enable Push')}
            </span>
          </button>

          {/* Sound Toggle */}
          <button
            type="button"
            onClick={() => setSoundEnabled(!soundEnabled)}
            className={`p-1.5 sm:p-2 rounded-xl border transition cursor-pointer flex items-center justify-center ${
              soundEnabled
                ? 'bg-slate-800 border-slate-700 text-emerald-400 hover:bg-slate-750'
                : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
            }`}
            title={soundEnabled ? (isAr ? 'صوت التنبيهات مفعّل' : 'Message sounds active') : (isAr ? 'كتم الصوت' : 'Mute sounds')}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          {/* Width Mode Toggle (Half 50%, Wide 75%, Full 100%) */}
          {isFloating && (
            <button
              type="button"
              onClick={() => {
                setFloatingWidth(prev => prev === 'half' ? 'wide' : prev === 'wide' ? 'full' : 'half');
              }}
              className="px-2.5 py-1.5 rounded-xl text-xs font-bold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-750 transition cursor-pointer flex items-center gap-1.5 border border-slate-700 shadow-xs"
              title={
                floatingWidth === 'half' ? (isAr ? 'توسيع إلى 75%' : 'Expand to 75% width') :
                floatingWidth === 'wide' ? (isAr ? 'تكبير لشاشة كاملة' : 'Maximize to full width') :
                (isAr ? 'استعادة إلى نصف الشاشة' : 'Restore half screen')
              }
            >
              {floatingWidth === 'full' ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5 text-amber-400" />
                  <span className="text-[10.5px] font-mono font-black text-amber-300">100%</span>
                </>
              ) : floatingWidth === 'wide' ? (
                <>
                  <Maximize2 className="w-3.5 h-3.5 text-indigo-400" />
                  <span className="text-[10.5px] font-mono font-black text-indigo-300">75%</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5 text-slate-400" />
                  <span className="text-[10.5px] font-mono font-black text-slate-300">50%</span>
                </>
              )}
            </button>
          )}

          {/* Close button if floating */}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 sm:p-2 rounded-xl text-slate-400 hover:text-white bg-slate-800 hover:bg-rose-900/60 border border-slate-700 hover:border-rose-700 transition cursor-pointer"
              title={isAr ? 'إغلاق نافذة الرسائل' : 'Close Messages'}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Primary Mode Tabs: 💬 Chats vs 📢 Official Announcements */}
      <div className="flex items-center bg-slate-950 px-3 py-1.5 border-b border-slate-800 gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setMainViewMode('chats')}
          className={`py-1.5 px-3 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer ${
            mainViewMode === 'chats'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
              : 'text-slate-400 hover:text-white hover:bg-slate-800'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span>{isAr ? 'المحادثات والرسائل' : 'Chats & Messages'}</span>
        </button>

        <button
          type="button"
          onClick={() => setMainViewMode('announcements')}
          className={`py-1.5 px-3 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer relative ${
            mainViewMode === 'announcements'
              ? 'bg-amber-600 text-white shadow-md shadow-amber-600/30'
              : 'text-slate-400 hover:text-white hover:bg-slate-800'
          }`}
        >
          <Radio className="w-3.5 h-3.5 text-amber-300" />
          <span>{isAr ? 'التعاميم الرسمية' : 'Official Announcements'}</span>
          {broadcastsList.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full text-[9px] font-mono font-bold bg-amber-500/20 text-amber-300">
              {broadcastsList.length}
            </span>
          )}
        </button>
      </div>

      {/* Mobile Mode Switcher Bar */}
      <div className="sm:hidden flex items-center border-b border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 p-1 gap-1 shrink-0">
        <button
          type="button"
          onClick={() => setMobileView('rooms')}
          className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-black transition flex items-center justify-center gap-1.5 cursor-pointer ${
            mobileView === 'rooms'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>{isAr ? 'المجموعات والقنوات' : 'Rooms & Groups'}</span>
          <span className="text-[10px] opacity-80 font-mono">({chatGroups.length + CHANNELS.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileView('chat')}
          className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-black transition flex items-center justify-center gap-1.5 cursor-pointer ${
            mobileView === 'chat'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span className="truncate">
            {selectedGroup ? (isAr && selectedGroup.nameAr ? selectedGroup.nameAr : selectedGroup.name) : selectedDmUser ? selectedDmUser.name.split(' ')[0] : (isAr ? 'المحادثة' : 'Active Chat')}
          </span>
        </button>
      </div>

      {/* Main Workspace Layout */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Sidebar: Channels, Groups & Direct Messages */}
        <div
          className={`${
            mobileView === 'rooms' ? 'flex w-full' : 'hidden'
          } sm:flex ${
            isSidebarOpen ? 'sm:w-64 md:w-72' : 'sm:hidden'
          } bg-slate-50 dark:bg-slate-950/70 border-r border-slate-200 dark:border-slate-800 flex-col shrink-0 overflow-y-auto animate-fade-in`}
        >
          {/* Quick Filter Tabs (All, Clients, Direct, Groups, Channels) */}
          <div className="p-2 border-b border-slate-200 dark:border-slate-800/80 bg-slate-100/60 dark:bg-slate-900/60 flex items-center gap-1 text-[10px] font-black uppercase tracking-wider overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setSidebarFilterTab('all')}
              className={`py-1 px-2 rounded-lg text-center transition cursor-pointer shrink-0 ${
                sidebarFilterTab === 'all'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {isAr ? 'الكل' : 'All'}
            </button>
            <button
              type="button"
              onClick={() => setSidebarFilterTab('clients')}
              className={`py-1 px-2 rounded-lg text-center transition cursor-pointer flex items-center gap-1 shrink-0 ${
                sidebarFilterTab === 'clients'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Building2 className="w-2.5 h-2.5" />
              <span>{isAr ? 'العملاء' : 'Clients'}</span>
              {clients.length > 0 && (
                <span className="text-[9px] px-1 rounded-full bg-white/20">{clients.length}</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSidebarFilterTab('direct')}
              className={`py-1 px-2 rounded-lg text-center transition cursor-pointer shrink-0 ${
                sidebarFilterTab === 'direct'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>{isAr ? 'الفريق' : 'Team'}</span>
              <span className="text-[9px] px-1 rounded-full bg-white/20">{allEmployees.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setSidebarFilterTab('groups')}
              className={`py-1 px-2 rounded-lg text-center transition cursor-pointer flex items-center justify-center gap-1 shrink-0 ${
                sidebarFilterTab === 'groups'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>{isAr ? 'مجموعات' : 'Groups'}</span>
              <span className="text-[9px] px-1 rounded-full bg-emerald-500/20 text-emerald-300">{chatGroups.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setSidebarFilterTab('channels')}
              className={`py-1 px-2 rounded-lg text-center transition cursor-pointer shrink-0 ${
                sidebarFilterTab === 'channels'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {isAr ? 'القنوات' : 'Channels'}
            </button>
          </div>

          {/* 0. CLIENT DIRECT CHATS SECTION */}
          {(sidebarFilterTab === 'all' || sidebarFilterTab === 'clients') && clients.length > 0 && (
            <div className="p-2.5 space-y-1">
              <div className="flex items-center justify-between px-2 mb-1">
                <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-1">
                  <Building2 className="w-3 h-3" />
                  <span>{isAr ? 'محادثات العملاء المباشرة' : 'Client Conversations'}</span>
                </span>
                <span className="text-[9px] font-mono text-slate-400">
                  {clients.length}
                </span>
              </div>

              {clients.map((c) => {
                const isSelected = selectedClient?.id === c.id;
                const clientMessages = messages.filter(m => 
                  m.channelId === c.id || 
                  m.recipientId === c.id || 
                  m.senderId === c.id
                );
                const lastMsg = clientMessages[clientMessages.length - 1];

                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedClient(c);
                      setSelectedDmUser(null);
                      setSelectedGroup(null);
                      setActiveChannelId('');
                      setMobileView('chat');
                    }}
                    className={`w-full p-2.5 rounded-xl flex items-center gap-2.5 text-xs font-bold transition text-left cursor-pointer min-h-[44px] ${
                      isSelected
                        ? 'bg-indigo-600 text-white shadow-md font-black'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 border border-transparent'
                    }`}
                  >
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-black text-white shrink-0 shadow-xs ${isSelected ? 'bg-indigo-800' : 'bg-gradient-to-tr from-emerald-600 to-indigo-600'}`}>
                      {c.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate font-black text-xs">
                          {isAr ? (c.nameAr || c.name) : c.name}
                        </span>
                        {lastMsg?.timestamp && (
                          <span className={`text-[8.5px] font-mono shrink-0 ${isSelected ? 'text-indigo-200' : 'text-slate-400'}`}>
                            {new Date(lastMsg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        )}
                      </div>
                      <p className={`text-[10px] truncate ${isSelected ? 'text-indigo-100 font-medium' : 'text-slate-400'}`}>
                        {lastMsg?.content || (c.location || (isAr ? 'عميل نشط' : 'Active Client'))}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* 1. WHATSAPP-LIKE TEAM GROUPS SECTION */}
          {(sidebarFilterTab === 'all' || sidebarFilterTab === 'groups') && (
            <div className="p-2.5 space-y-1">
              <div className="flex items-center justify-between px-2 mb-1">
                <span className="text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                  <UsersRound className="w-3 h-3" />
                  <span>{isAr ? 'مجموعات العمل (واتساب)' : 'WhatsApp Team Groups'}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setIsCreateGroupModalOpen(true)}
                  className="p-1 rounded-md text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950 text-[10px] font-black flex items-center gap-0.5 cursor-pointer"
                  title={isAr ? 'إنشاء مجموعة جديدة' : 'Create Group'}
                >
                  <Plus className="w-3 h-3" />
                  <span>{isAr ? 'إنشاء' : 'New'}</span>
                </button>
              </div>

              {chatGroups.map((grp) => {
                const isActive = selectedGroup?.id === grp.id;
                return (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() => {
                      setSelectedGroup(grp);
                      setSelectedDmUser(null);
                      setActiveChannelId('');
                      setMobileView('chat');
                    }}
                    className={`w-full p-2 rounded-xl flex items-center gap-2.5 text-xs font-bold transition text-left cursor-pointer min-h-[44px] ${
                      isActive
                        ? 'bg-emerald-600 text-white shadow-md shadow-emerald-900/30 font-black'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 border border-transparent hover:border-slate-200 dark:hover:border-slate-800'
                    }`}
                  >
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-base shrink-0 shadow-xs ${grp.avatarColor || 'bg-emerald-700'} text-white`}>
                      {grp.avatarEmoji || '👥'}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate font-black text-xs">
                          {isAr && grp.nameAr ? grp.nameAr : grp.name}
                        </span>
                        <span className={`text-[9px] font-mono shrink-0 ${isActive ? 'text-emerald-200' : 'text-slate-400'}`}>
                          {grp.memberNames?.length || 2}p
                        </span>
                      </div>
                      <p className={`text-[10px] truncate ${isActive ? 'text-emerald-100 font-medium' : 'text-slate-400'}`}>
                        {grp.lastMessage || (isAr ? 'مجموعة نشطة' : 'Active group')}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* 2. CHANNELS SECTION */}
          {(sidebarFilterTab === 'all' || sidebarFilterTab === 'channels') && (
            <div className="p-2.5 space-y-1">
              <span className="px-2 text-[10px] font-black uppercase tracking-wider text-slate-400">
                {isAr ? 'قنوات الرسائل والعمليات' : 'Message Channels'}
              </span>
              {CHANNELS.map((ch) => {
                const Icon = ch.icon;
                const isActive = !selectedGroup && !selectedDmUser && activeChannelId === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      setSelectedGroup(null);
                      setSelectedDmUser(null);
                      setActiveChannelId(ch.id);
                      setMobileView('chat');
                    }}
                    className={`w-full p-2.5 sm:p-2 rounded-xl flex items-center gap-2 text-xs font-bold transition text-left cursor-pointer min-h-[44px] ${
                      isActive
                        ? ch.id === 'broadcasts'
                          ? 'bg-gradient-to-r from-rose-600 to-amber-600 text-white shadow-md font-black'
                          : 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/30 font-black'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <div className={`p-1.5 rounded-lg shrink-0 ${isActive ? 'bg-black/20 text-white' : ch.color}`}>
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="flex-1 truncate">
                      <div className="flex items-center justify-between">
                        <span className="truncate font-semibold">{isAr ? ch.nameAr : ch.nameEn}</span>
                        {ch.id === 'broadcasts' && (
                          <span className="text-[8px] font-mono px-1 py-0.2 rounded-full bg-rose-500/20 text-rose-300 font-bold uppercase">
                            HUB
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <div className="h-px bg-slate-200 dark:bg-slate-800 mx-3 my-1" />

          {/* 3. DIRECT MESSAGES SECTION */}
          {(sidebarFilterTab === 'all' || sidebarFilterTab === 'direct') && (
            <div className="p-2.5 space-y-1 flex-1">
              <div className="flex items-center justify-between px-2 mb-1">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  {isAr ? 'رسائل مباشرة (1-على-1)' : 'Direct Messages'}
                </span>
                <span className="text-[9px] font-mono text-slate-400">
                  {allEmployees.length}
                </span>
              </div>

              {allEmployees.map((emp) => {
                const isSelected = !selectedGroup && (selectedDmUser?.id === emp.id || selectedDmUser?.email === emp.email);
                const isSelf = emp.id === currentUser.id || emp.email === currentUser.email;
                return (
                  <button
                    key={emp.id || emp.email}
                    type="button"
                    onClick={() => {
                      setSelectedGroup(null);
                      setSelectedDmUser(emp);
                      setMobileView('chat');
                    }}
                    className={`w-full p-2 rounded-xl flex items-center gap-2 text-xs font-bold transition text-left cursor-pointer min-h-[44px] ${
                      isSelected
                        ? 'bg-indigo-600 text-white shadow-sm font-black'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <div className={`w-7 h-7 sm:w-6 sm:h-6 rounded-full flex items-center justify-center text-[11px] sm:text-[10px] font-black text-white shrink-0 shadow-2xs ${emp.avatarColor || 'bg-slate-600'}`}>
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
          )}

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

        {/* Right Pane: Message Feed & Input */}
        <div
          className={`${
            mobileView === 'chat' ? 'flex' : 'hidden'
          } sm:flex flex-1 flex-col bg-white dark:bg-slate-900 min-w-0 h-full`}
        >
          {/* Active Broadcast Announcement Banner (Top Highlight) */}
          {activeBroadcastBanner && (
            <div className="bg-gradient-to-r from-amber-500 via-rose-600 to-indigo-600 text-white px-3.5 py-2 flex items-center justify-between gap-2 shadow-md shrink-0 animate-fade-in">
              <div className="flex items-center gap-2 min-w-0">
                <div className="p-1 rounded-lg bg-black/20 shrink-0">
                  <Megaphone className="w-3.5 h-3.5 text-amber-200 animate-bounce" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-black uppercase tracking-wider font-mono mr-1 text-amber-200">
                    [{isAr ? 'إعلان بث رسمي' : 'OFFICIAL BROADCAST'}]:
                  </span>
                  <span className="text-xs font-black truncate">{activeBroadcastBanner.title}</span>
                  <span className="text-[11px] text-white/80 ml-2 hidden md:inline truncate">— {activeBroadcastBanner.message}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedGroup(null);
                  setSelectedDmUser(null);
                  setActiveChannelId('broadcasts');
                }}
                className="px-2.5 py-1 rounded-lg bg-black/40 hover:bg-black/60 text-white text-[10px] font-black uppercase tracking-wider shrink-0 transition cursor-pointer"
              >
                {isAr ? 'عرض الإعلان' : 'View Broadcast'}
              </button>
            </div>
          )}

          {/* Channel / Group Subheader & Search */}
          <div className="px-3.5 py-2.5 bg-slate-50/90 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {/* Mobile Back Button in subheader */}
              <button
                type="button"
                onClick={() => setMobileView('rooms')}
                className="sm:hidden p-1.5 px-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1 shadow-sm active:scale-95 shrink-0 cursor-pointer"
                title={isAr ? 'الرجوع للقنوات' : 'Back to Rooms'}
              >
                <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                <span>{isAr ? 'القوائم' : 'Rooms'}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsSidebarOpen(prev => !prev)}
                className="hidden sm:inline-flex p-1.5 px-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 text-xs font-bold items-center gap-1.5 hover:bg-indigo-100 cursor-pointer shrink-0"
                title={isSidebarOpen ? (isAr ? 'إخفاء القنوات لتوسيع الدردشة' : 'Collapse rooms') : (isAr ? 'عرض القنوات والزملاء' : 'View rooms')}
              >
                {isSidebarOpen ? <PanelLeftClose className="w-3.5 h-3.5" /> : <PanelLeft className="w-3.5 h-3.5" />}
                <span>{isSidebarOpen ? (isAr ? 'إخفاء' : 'Collapse') : (isAr ? 'القوائم' : 'Rooms')}</span>
              </button>

              {/* Group View Subheader */}
              {selectedGroup ? (
                <div className="flex items-center gap-2 min-w-0">
                  <div className={`w-7 h-7 rounded-xl flex items-center justify-center text-sm shrink-0 shadow-xs ${selectedGroup.avatarColor || 'bg-emerald-600'} text-white`}>
                    {selectedGroup.avatarEmoji || '👥'}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                        {isAr && selectedGroup.nameAr ? selectedGroup.nameAr : selectedGroup.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsGroupInfoModalOpen(true)}
                        className="p-1 rounded-md text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950 transition cursor-pointer"
                        title={isAr ? 'تفاصيل المجموعة والأعضاء' : 'Group Info'}
                      >
                        <Info className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-[10px] text-slate-400 truncate max-w-xs sm:max-w-md">
                      {selectedGroup.memberNames?.slice(0, 4).join(', ')} {selectedGroup.memberNames?.length > 4 ? `+${selectedGroup.memberNames.length - 4}` : ''}
                    </p>
                  </div>
                </div>
              ) : selectedDmUser ? (
                <div className="flex items-center gap-1.5 min-w-0 truncate">
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black text-white shrink-0 shadow-2xs ${selectedDmUser.avatarColor || 'bg-indigo-600'}`}>
                    {selectedDmUser.name.charAt(0).toUpperCase()}
                  </div>
                  <span className="text-xs font-black text-slate-900 dark:text-white truncate">
                    {selectedDmUser.name}
                  </span>
                  <span className="text-[9px] font-mono text-slate-400 uppercase font-bold shrink-0 hidden sm:inline">
                    [{selectedDmUser.role}]
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 min-w-0 truncate">
                  <Hash className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span className="text-xs font-black text-slate-900 dark:text-white truncate">
                    {isAr ? (CHANNELS.find(c => c.id === activeChannelId)?.nameAr) : (CHANNELS.find(c => c.id === activeChannelId)?.nameEn)}
                  </span>
                  <span className="text-[10px] text-slate-400 truncate hidden md:inline">
                    — {isAr ? (CHANNELS.find(c => c.id === activeChannelId)?.descriptionAr) : (CHANNELS.find(c => c.id === activeChannelId)?.descriptionEn)}
                  </span>
                </div>
              )}
            </div>

            {/* Quick in-channel Search */}
            <div className="relative w-28 xs:w-36 sm:w-44 shrink-0">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isAr ? 'بحث...' : 'Search...'}
                className="w-full pl-8 pr-6 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-hidden focus:ring-1 focus:ring-indigo-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Messages Feed */}
          <div className="flex-1 p-3.5 sm:p-4 overflow-y-auto space-y-3.5">
            {displayedMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400 space-y-2">
                <div className="p-4 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400">
                  <MessageSquare className="w-8 h-8" />
                </div>
                <h4 className="text-sm font-black text-slate-700 dark:text-slate-300">
                  {selectedGroup 
                    ? (isAr ? `لا توجد رسائل في مجموعة (${selectedGroup.nameAr || selectedGroup.name}) بعد` : `No messages in ${selectedGroup.name} yet`)
                    : (isAr ? 'لا توجد رسائل هنا بعد' : 'No messages in this chat yet')}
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
                    className="px-2.5 py-1 text-[10px] font-bold rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950 text-slate-600 dark:text-slate-300 hover:text-indigo-600 transition cursor-pointer"
                  >
                    {isAr ? '👋 جاهز للميدان' : '👋 Ready for routes'}
                  </button>
                  <button
                    type="button"
                    onClick={() => sendQuickReply(isAr ? 'تم الانتهاء من تنظيف المصيدة وتسليم التقرير.' : 'Grease trap clean completed, report submitted.', 'completed')}
                    className="px-2.5 py-1 text-[10px] font-bold rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950 text-slate-600 dark:text-slate-300 hover:text-emerald-600 transition cursor-pointer"
                  >
                    {isAr ? '✅ تم إنجاز الخدمة' : '✅ Service completed'}
                  </button>
                </div>
              </div>
            ) : (
              displayedMessages.map((msg, idx) => {
                const isMe = msg.senderId === (currentUser.id || currentUser.email) || msg.senderName === currentUser.name;
                const timeStr = new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                const senderColorClass = getSenderColor(msg.senderName);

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
                    <div className={`max-w-[85%] sm:max-w-[75%] space-y-1 ${isMe ? 'items-end' : 'items-start'}`}>
                      {/* Sender Meta */}
                      <div className={`flex items-center gap-1.5 text-[10px] ${isMe ? 'flex-row-reverse' : 'flex-row'}`}>
                        <span className={`font-black ${isMe ? 'text-indigo-600 dark:text-indigo-400' : senderColorClass}`}>
                          {isMe ? (isAr ? 'أنت' : 'You') : msg.senderName}
                        </span>
                        <span className="font-mono text-[9px] px-1 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 uppercase font-semibold">
                          {msg.senderRole}
                        </span>
                        <span className="text-slate-400 text-[9px] font-mono">
                          {timeStr}
                        </span>
                        {isMe && (
                          <CheckCheck className="w-3.5 h-3.5 text-sky-400" />
                        )}
                      </div>

                      {/* Special Broadcast Card vs Standard Chat Bubble */}
                      {msg.isBroadcast ? (
                        <div className="p-4 rounded-2xl shadow-lg border-2 border-amber-500/80 bg-gradient-to-br from-amber-500/10 via-rose-500/10 to-indigo-950/80 backdrop-blur-md space-y-2.5 max-w-lg">
                          <div className="flex items-center justify-between gap-2 border-b border-amber-500/30 pb-2">
                            <div className="flex items-center gap-2">
                              <div className="p-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-rose-600 text-white shadow-xs">
                                <Radio className="w-3.5 h-3.5 animate-pulse" />
                              </div>
                              <span className="text-[10.5px] font-black uppercase tracking-wider text-amber-400 font-mono">
                                {isAr ? '📢 بث رسمي من الإدارة' : '📢 OFFICIAL MANAGEMENT BROADCAST'}
                              </span>
                            </div>
                            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${
                              msg.broadcastPriority === 'urgent'
                                ? 'bg-rose-500 text-white animate-pulse'
                                : 'bg-indigo-600 text-white'
                            }`}>
                              {msg.broadcastPriority || 'ANNOUNCEMENT'}
                            </span>
                          </div>

                          {msg.broadcastTitle && (
                            <h4 className="text-sm font-black text-slate-900 dark:text-white">
                              {msg.broadcastTitle}
                            </h4>
                          )}

                          <p className="text-xs leading-relaxed font-medium whitespace-pre-wrap select-text text-slate-800 dark:text-slate-100">
                            {msg.content.replace(/^\*\*\[BROADCAST.*?\]\*\*\n\n/, '')}
                          </p>

                          {msg.mediaUrl && (
                            <div className="pt-1">
                              <img
                                src={msg.mediaUrl}
                                alt="Attachment"
                                onClick={() => setPreviewImage(msg.mediaUrl || null)}
                                className="rounded-xl max-h-56 object-cover border border-amber-400/40 hover:opacity-95 transition cursor-pointer shadow-md"
                              />
                            </div>
                          )}

                          <div className="flex items-center justify-between pt-1 border-t border-slate-700/40 text-[9px] text-slate-400 font-mono">
                            <span>
                              {isAr ? 'الجمهور المستهدف:' : 'Audience:'}{' '}
                              {msg.broadcastAudience === 'all_employees' ? (isAr ? 'كافة الموظفين' : 'All Staff') :
                               msg.broadcastAudience === 'all_clients' ? (isAr ? 'كافة العملاء' : 'All Clients') :
                               (isAr ? 'جهات محددة' : 'Selected Contacts')}
                            </span>
                            <span>{timeStr}</span>
                          </div>
                        </div>
                      ) : (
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
                      )}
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
          <form 
            onSubmit={handleSendMessage} 
            data-chat-form="true"
            id="employee-chat-form"
            className="p-3 sm:p-3.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0 space-y-2.5 relative z-20"
          >
            {/* Tag Selection Row */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar shrink-0">
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider shrink-0">
                {isAr ? 'وسم الرسالة:' : 'Tag:'}
              </span>
              {QUICK_TAGS.map((t) => {
                const isSelected = selectedTag === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTag(isSelected ? undefined : (t.id as any))}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition border cursor-pointer shrink-0 active:scale-95 flex items-center gap-1 ${
                      isSelected
                        ? t.color + ' ring-2 ring-indigo-500 shadow-xs'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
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
                className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950 transition cursor-pointer shrink-0 active:scale-95 border border-slate-200 dark:border-slate-700 min-w-[44px] min-h-[44px] flex items-center justify-center"
                title={isAr ? 'إرفاق صورة ميدانية' : 'Attach field photo'}
              >
                <ImageIcon className="w-4 h-4" />
              </button>

              {/* Text Input */}
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={
                  selectedGroup
                    ? (isAr ? `اكتب رسالة إلى مجموعة (${selectedGroup.nameAr || selectedGroup.name})...` : `Message ${selectedGroup.name}...`)
                    : selectedDmUser
                    ? (isAr ? `رسالة خاصة إلى ${selectedDmUser.name}...` : `Direct message to ${selectedDmUser.name}...`)
                    : (isAr ? 'اكتب رسالتك لزملائك هنا... (اضغط Enter للإرسال)' : 'Type your message to the team... (Press Enter to send)')
                }
                className="flex-1 px-4 py-2.5 text-xs sm:text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-indigo-500 shadow-inner"
              />

              {/* Send Button */}
              <button
                type="submit"
                id="chat-send-btn"
                disabled={isSending || (!inputText.trim() && !attachedImage)}
                className="p-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold transition shadow-md shadow-indigo-600/30 cursor-pointer shrink-0 flex items-center justify-center active:scale-95 relative z-30 min-w-[46px] min-h-[46px]"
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
              className="absolute top-4 right-4 p-2 rounded-full bg-black/70 text-white hover:bg-black transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* Broadcast Transmission Modal */}
      <BroadcastModal
        isOpen={isBroadcastModalOpen}
        onClose={() => setIsBroadcastModalOpen(false)}
        currentUser={currentUser}
        userProfiles={userProfiles}
        clients={clients}
        onBroadcastSent={() => {
          setActiveChannelId('broadcasts');
          setSelectedGroup(null);
          setSelectedDmUser(null);
        }}
      />

      {/* CREATE NEW WHATSAPP GROUP MODAL */}
      {isCreateGroupModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 animate-fade-in">
          <div 
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh] animate-scale-up"
            dir={isRtl ? 'rtl' : 'ltr'}
          >
            {/* Modal Header */}
            <div className="p-4 sm:p-5 bg-gradient-to-r from-emerald-600 to-teal-700 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-white/20 text-white">
                  <UsersRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black">
                    {isAr ? 'إنشاء مجموعة واتساب للعمليات' : 'Create Team WhatsApp Group'}
                  </h3>
                  <p className="text-xs text-emerald-100">
                    {isAr ? 'اجمع زملاء الفريق في محادثة جماعية واحدة للتنسيق المباشر' : 'Group team members for live operational messaging'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateGroupModalOpen(false)}
                className="p-1.5 rounded-xl bg-black/20 hover:bg-black/40 text-white transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleCreateGroup} className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
              {/* Group Name & Icon */}
              <div className="space-y-1.5">
                <label className="text-xs font-black uppercase text-slate-700 dark:text-slate-300">
                  {isAr ? 'اسم المجموعة:' : 'Group Name:'}
                </label>
                <div className="flex items-center gap-2">
                  <select
                    value={newGroupEmoji}
                    onChange={(e) => setNewGroupEmoji(e.target.value)}
                    className="p-2.5 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-lg outline-none cursor-pointer"
                  >
                    <option value="🚛">🚛</option>
                    <option value="🚨">🚨</option>
                    <option value="🛢️">🛢️</option>
                    <option value="🔧">🔧</option>
                    <option value="⚡">⚡</option>
                    <option value="📋">📋</option>
                    <option value="💬">💬</option>
                    <option value="👥">👥</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    placeholder={isAr ? 'مثال: فريق طوارئ العين، مسار الشفط 3...' : 'e.g. Al Ain Tanker Fleet 2'}
                    className="flex-1 px-3.5 py-2.5 text-xs sm:text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500 font-bold"
                  />
                </div>
              </div>

              {/* Color Theme Selector */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  {isAr ? 'لون شارة المجموعة:' : 'Group Badge Color:'}
                </label>
                <div className="flex items-center gap-2">
                  {[
                    { bg: 'bg-emerald-600', name: 'Emerald' },
                    { bg: 'bg-indigo-600', name: 'Indigo' },
                    { bg: 'bg-purple-600', name: 'Purple' },
                    { bg: 'bg-rose-600', name: 'Rose' },
                    { bg: 'bg-amber-600', name: 'Amber' },
                    { bg: 'bg-cyan-600', name: 'Cyan' },
                  ].map((c) => (
                    <button
                      key={c.bg}
                      type="button"
                      onClick={() => setNewGroupColor(c.bg)}
                      className={`w-7 h-7 rounded-full ${c.bg} transition cursor-pointer border-2 ${
                        newGroupColor === c.bg ? 'border-white ring-2 ring-emerald-500 scale-110' : 'border-transparent'
                      }`}
                    />
                  ))}
                </div>
              </div>

              {/* Members Selection Checklist */}
              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black uppercase text-slate-700 dark:text-slate-300">
                    {isAr ? 'إضافة أعضاء الفريق للمجموعة:' : 'Add Team Members:'}
                  </label>
                  <span className="text-[11px] font-mono font-bold text-emerald-600">
                    {newGroupSelectedMembers.size} {isAr ? 'محدد' : 'selected'}
                  </span>
                </div>

                {/* Member Search Bar */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={newGroupSearch}
                    onChange={(e) => setNewGroupSearch(e.target.value)}
                    placeholder={isAr ? 'بحث عن زميل...' : 'Search employee...'}
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                  />
                </div>

                <div className="max-h-48 overflow-y-auto space-y-1 border border-slate-200 dark:border-slate-800 rounded-xl p-2 bg-slate-50/50 dark:bg-slate-950/30">
                  {allEmployees
                    .filter(e => !newGroupSearch.trim() || e.name.toLowerCase().includes(newGroupSearch.toLowerCase()))
                    .map((emp) => {
                      const empKey = emp.id || emp.email;
                      const isChecked = newGroupSelectedMembers.has(empKey);
                      const isSelf = emp.id === currentUser.id || emp.email === currentUser.email;

                      return (
                        <label
                          key={empKey}
                          className="flex items-center justify-between p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition select-none"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0 ${emp.avatarColor || 'bg-slate-600'}`}>
                              {emp.name.charAt(0)}
                            </div>
                            <div className="truncate">
                              <span className="text-xs font-bold block truncate text-slate-900 dark:text-white">
                                {emp.name} {isSelf && <span className="text-[9px] text-emerald-600">({isAr ? 'أنت' : 'You'})</span>}
                              </span>
                              <span className="text-[9px] text-slate-400 font-mono block uppercase">
                                {emp.role}
                              </span>
                            </div>
                          </div>
                          <input
                            type="checkbox"
                            checked={isChecked || isSelf}
                            disabled={isSelf}
                            onChange={() => {
                              if (isSelf) return;
                              setNewGroupSelectedMembers(prev => {
                                const next = new Set(prev);
                                if (next.has(empKey)) next.delete(empKey);
                                else next.add(empKey);
                                return next;
                              });
                            }}
                            className="rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4 cursor-pointer"
                          />
                        </label>
                      );
                    })}
                </div>
              </div>

              {/* Submit Buttons */}
              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsCreateGroupModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSavingGroup || !newGroupName.trim()}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black text-xs uppercase tracking-wider transition cursor-pointer shadow-md flex items-center gap-1.5"
                >
                  {isSavingGroup ? (
                    <>
                      <Clock className="w-3.5 h-3.5 animate-spin" />
                      <span>{isAr ? 'جاري الإنشاء...' : 'Creating...'}</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>{isAr ? 'إنشاء المجموعة وبدء الدردشة' : 'Create & Start Chat'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* GROUP INFO MODAL */}
      {isGroupInfoModalOpen && selectedGroup && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 animate-fade-in">
          <div 
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col max-h-[85vh] animate-scale-up"
            dir={isRtl ? 'rtl' : 'ltr'}
          >
            <div className="p-5 bg-gradient-to-r from-emerald-600 to-teal-700 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-2xl flex items-center justify-center text-xl shadow-md ${selectedGroup.avatarColor || 'bg-emerald-800'}`}>
                  {selectedGroup.avatarEmoji || '👥'}
                </div>
                <div>
                  <h3 className="text-base font-black">
                    {isAr && selectedGroup.nameAr ? selectedGroup.nameAr : selectedGroup.name}
                  </h3>
                  <p className="text-xs text-emerald-100">
                    {selectedGroup.memberNames?.length || 2} {isAr ? 'أعضاء مشاركون' : 'participants'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsGroupInfoModalOpen(false)}
                className="p-1.5 rounded-xl bg-black/20 hover:bg-black/40 text-white transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              <div className="space-y-1">
                <span className="text-[10px] font-mono text-slate-400 uppercase font-black">
                  {isAr ? 'وصف المجموعة:' : 'Group Description:'}
                </span>
                <p className="text-xs text-slate-700 dark:text-slate-300 font-medium">
                  {selectedGroup.description || (isAr ? 'مجموعة تواصل وتنسيق ميداني' : 'Operational communication group')}
                </p>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <span className="text-xs font-black uppercase text-slate-700 dark:text-slate-300 block">
                  {isAr ? 'قائمة الأعضاء المشاركين:' : 'Group Participants:'}
                </span>

                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {selectedGroup.memberNames?.map((name, i) => (
                    <div key={i} className="flex items-center justify-between p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
                      <div className="flex items-center gap-2">
                        <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-black text-white ${MEMBER_COLORS[i % MEMBER_COLORS.length].replace('text-', 'bg-').split(' ')[0]}`}>
                          {name.charAt(0)}
                        </div>
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          {name} {name === currentUser.name && <span className="text-[9px] text-emerald-500 font-mono">({isAr ? 'أنت' : 'You'})</span>}
                        </span>
                      </div>
                      <span className="text-[9px] font-mono uppercase bg-slate-200 dark:bg-slate-700 px-1.5 py-0.5 rounded text-slate-600 dark:text-slate-300">
                        Active
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-2 text-[10px] text-slate-400 font-mono flex items-center justify-between">
                <span>{isAr ? 'تم الإنشاء بواسطة:' : 'Created by:'} {selectedGroup.createdByName || 'Dispatch'}</span>
                <span>{new Date(selectedGroup.createdAt).toLocaleDateString()}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );

  if (isFloating) {
    const widthClass = 
      floatingWidth === 'full' 
        ? 'w-full' 
        : floatingWidth === 'wide' 
        ? 'w-full sm:w-[85vw] md:w-[80vw] lg:w-[75vw] max-w-full' 
        : 'w-full sm:w-[580px] md:w-[640px] lg:w-[700px] xl:w-1/2 max-w-full';

    return (
      <div 
        className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex justify-end rtl:justify-start animate-fade-in"
        onClick={onClose}
        data-chat-window="true"
        id="employee-chat-workspace"
      >
        <div 
          className={`h-full flex flex-col bg-white dark:bg-slate-900 shadow-2xl border-l rtl:border-l-0 rtl:border-r border-slate-200 dark:border-slate-800 overflow-hidden transition-all duration-300 ${widthClass}`}
          onClick={(e) => e.stopPropagation()}
          data-chat-window="true"
        >
          {renderInnerContent()}
        </div>
      </div>
    );
  }

  return (
    <div 
      className="w-full h-full flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl overflow-hidden shadow-2xl transition-all duration-200"
      data-chat-window="true"
      id="employee-chat-workspace"
    >
      {renderInnerContent()}
    </div>
  );
}
