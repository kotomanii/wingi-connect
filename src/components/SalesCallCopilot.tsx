import React, { useState, useEffect, useRef } from 'react';
import { Lead, Client, LeadActivity, SalesCallSession, TranscriptLine, UserProfile } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { motion, AnimatePresence } from 'motion/react';
import { WingiInlineLoader } from './WingiLoader';
import { 
  Phone, 
  PhoneCall, 
  PhoneOff, 
  Mic, 
  MicOff, 
  Volume2, 
  Sparkles, 
  TrendingUp, 
  Target, 
  ShieldAlert, 
  CheckCircle2, 
  MessageSquare, 
  Send, 
  Copy, 
  RotateCcw, 
  FileText, 
  Brain, 
  Zap, 
  User, 
  Building, 
  Clock, 
  Play, 
  Pause, 
  Check, 
  AlertTriangle, 
  Bot, 
  Award, 
  Languages, 
  BarChart3, 
  ListOrdered, 
  FileCheck, 
  ExternalLink,
  ChevronRight,
  Plus,
  RefreshCw,
  Search,
  Sliders,
  DollarSign,
  Radio
} from 'lucide-react';
import { db, collection, addDoc, onSnapshot, handleFirestoreError, OperationType } from '../firebase';

interface SalesCallCopilotProps {
  leads: Lead[];
  clients: Client[];
  currentUser?: UserProfile | any;
  onUpdateLead?: (updatedLead: Lead) => void;
  onAddActivity?: (activity: Omit<LeadActivity, 'id'>) => void;
}

export default function SalesCallCopilot({
  leads,
  clients,
  currentUser,
  onUpdateLead,
  onAddActivity
}: SalesCallCopilotProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  const actorName = currentUser?.name || 'Sales Team';
  const actorId = currentUser?.id || '';
  const actorRole = currentUser?.role || 'sales';

  const [copilotNotice, setCopilotNotice] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);
  const showCopilotNotice = (text: string, type: 'success' | 'error' | 'info' = 'info') => {
    setCopilotNotice({ text, type });
    setTimeout(() => {
      setCopilotNotice(prev => (prev?.text === text ? null : prev));
    }, 4500);
  };

  // Selected Lead / Client
  const [selectedLeadId, setSelectedLeadId] = useState<string>('');
  const [customPhone, setCustomPhone] = useState<string>('');
  const [customCompany, setCustomCompany] = useState<string>('');
  const [customContact, setCustomContact] = useState<string>('');

  // Call State
  const [isCallActive, setIsCallActive] = useState<boolean>(false);
  const [isMicMuted, setIsMicMuted] = useState<boolean>(false);
  const [callDuration, setCallDuration] = useState<number>(0);
  const [callLanguage, setCallLanguage] = useState<'ar' | 'en'>('ar');

  // Active Speaker Attribution for Speech & Transcript ('salesperson' | 'client')
  const [activeSpeaker, setActiveSpeaker] = useState<'salesperson' | 'client'>('salesperson');
  const activeSpeakerRef = useRef<'salesperson' | 'client'>('salesperson');

  useEffect(() => {
    activeSpeakerRef.current = activeSpeaker;
  }, [activeSpeaker]);

  // Live Speech & Audio Recording
  const [isListening, setIsListening] = useState<boolean>(false);
  const [micVolume, setMicVolume] = useState<number>(0);
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [interimSpeechText, setInterimSpeechText] = useState<string>('');
  const [manualInputText, setManualInputText] = useState<string>('');
  const isCallActiveRef = useRef<boolean>(false);

  useEffect(() => {
    isCallActiveRef.current = isCallActive;
  }, [isCallActive]);

  // Live AI Copilot Suggestions
  const [liveSuggestions, setLiveSuggestions] = useState<string[]>([]);
  const [clientSentiment, setClientSentiment] = useState<'enthusiastic' | 'neutral' | 'skeptical' | 'price_sensitive' | 'ready_to_close'>('neutral');
  const [detectedObjection, setDetectedObjection] = useState<string | null>(null);
  const [winningTactic, setWinningTactic] = useState<string>('');
  const [liveWinProb, setLiveWinProb] = useState<number>(65);
  const [isCopilotLoading, setIsCopilotLoading] = useState<boolean>(false);

  // Post-Call AI Report
  const [postCallReport, setPostCallReport] = useState<SalesCallSession | null>(null);
  const [isAnalyzingPostCall, setIsAnalyzingPostCall] = useState<boolean>(false);

  // Call History Archive
  const [callHistory, setCallHistory] = useState<SalesCallSession[]>([]);
  const [activeTab, setActiveTab] = useState<'copilot' | 'history'>('copilot');

  // Audio Recording Blobs & MediaRecorder
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const timerIntervalRef = useRef<any>(null);
  const speechRecognitionRef = useRef<any>(null);

  // Active selected lead object
  const activeLead = leads.find(l => l.id === selectedLeadId) || null;

  // Sync / Load Saved Call History from Firestore or localStorage
  useEffect(() => {
    try {
      const q = collection(db, 'sales_call_sessions');
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const list: SalesCallSession[] = [];
        snapshot.forEach((doc) => {
          list.push({ id: doc.id, ...doc.data() } as SalesCallSession);
        });
        list.sort((a, b) => new Date(b.createdAt || b.date).getTime() - new Date(a.createdAt || a.date).getTime());
        setCallHistory(list);
      }, (err) => {
        handleFirestoreError(err, OperationType.LIST, 'sales_call_sessions');
        // Fallback to localStorage
        const saved = localStorage.getItem('wingi_sales_calls');
        if (saved) {
          try { setCallHistory(JSON.parse(saved)); } catch (_) {}
        }
      });
      return () => unsubscribe();
    } catch (_) {
      const saved = localStorage.getItem('wingi_sales_calls');
      if (saved) {
        try { setCallHistory(JSON.parse(saved)); } catch (_) {}
      }
    }
  }, []);

  // Update company/contact when lead selected
  useEffect(() => {
    if (activeLead) {
      setCustomCompany(activeLead.companyName);
      setCustomContact(activeLead.contactPerson);
      setCustomPhone(activeLead.phone);
    }
  }, [selectedLeadId]);

  // Call Duration Timer
  useEffect(() => {
    if (isCallActive) {
      timerIntervalRef.current = setInterval(() => {
        setCallDuration(prev => prev + 1);
      }, 1000);
    } else {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    }
    return () => {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    };
  }, [isCallActive]);

  // Start Call Function
  const handleStartCall = async () => {
    if (!customCompany && !activeLead) {
      showCopilotNotice(isAr ? 'الرجاء اختيار عميل أو إدخال اسم الشركة لبدء المكالمة' : 'Please select a lead or enter company name', 'error');
      return;
    }

    setIsCallActive(true);
    setCallDuration(0);
    setTranscript([]);
    setPostCallReport(null);
    setLiveSuggestions([
      isAr ? 'مرحباً أستاذ! يسعدنا جداً تواصلنا اليوم بخصوص صيانة وتنظيف مصائد الدهون لمؤسستكم.' : 'Hello! Glad to connect with you today regarding grease trap maintenance and municipal compliance.',
      isAr ? 'نضمن لكم عدم فرض أي مخالفات بلدية مع تقديم تقرير فحص مصور مجاني مع كل زيارة.' : 'We guarantee zero municipal fines with a free photo inspection report for every service.',
      isAr ? 'هل يمكننا الاتفاق على موعد الزيارة الميدانية الأولى لهذا الأسبوع؟' : 'Shall we schedule the initial field visit for this week?'
    ]);

    // Setup Web Audio Mic Stream for Visualizer & Recording
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (typeof AudioCtx === 'function') {
          audioContextRef.current = new AudioCtx();
          analyserRef.current = audioContextRef.current.createAnalyser();
          const source = audioContextRef.current.createMediaStreamSource(stream);
          source.connect(analyserRef.current);
          analyserRef.current.fftSize = 64;
        }
      } catch (e) {
        console.warn('AudioContext creation failed:', e);
      }

      // Visualizer loop
      if (analyserRef.current) {
        const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
        const updateVolume = () => {
          if (analyserRef.current && isCallActive) {
            analyserRef.current.getByteFrequencyData(dataArray);
            const avg = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
            setMicVolume(avg);
            requestAnimationFrame(updateVolume);
          }
        };
        updateVolume();
      }

      // MediaRecorder
      try {
        if (typeof MediaRecorder === 'function') {
          audioChunksRef.current = [];
          const mediaRecorder = new MediaRecorder(stream);
          mediaRecorderRef.current = mediaRecorder;
          mediaRecorder.ondataavailable = (event) => {
            if (event.data.size > 0) {
              audioChunksRef.current.push(event.data);
            }
          };
          mediaRecorder.start(1000);
        }
      } catch (e) {
        console.warn('MediaRecorder creation failed:', e);
      }

      // Web Speech Recognition setup if supported
      try {
        const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (typeof SpeechRecognition === 'function') {
          const recognition = new SpeechRecognition();
          recognition.continuous = true;
          recognition.interimResults = true;
          recognition.lang = callLanguage === 'ar' ? 'ar-SA' : 'en-US';

          recognition.onresult = (event: any) => {
            let interim = '';
            for (let i = event.resultIndex; i < event.results.length; ++i) {
              const trans = event.results[i][0].transcript;
              if (event.results[i].isFinal) {
                if (trans.trim()) {
                  const currentSpk = activeSpeakerRef.current;
                  const currentSpkName = currentSpk === 'salesperson' ? 'Salesperson' : (customContact || 'Client');
                  addTranscriptLine(currentSpk, currentSpkName, trans.trim());
                  setInterimSpeechText('');
                }
              } else {
                interim += trans;
              }
            }
            if (interim) {
              setInterimSpeechText(interim);
            }
          };

          recognition.onerror = (err: any) => {
            console.warn('SpeechRecognition error:', err);
          };

          recognition.onend = () => {
            if (isCallActiveRef.current) {
              try {
                recognition.start();
              } catch (_) {}
            }
          };

          try {
            recognition.start();
            speechRecognitionRef.current = recognition;
            setIsListening(true);
          } catch (err) {
            console.warn("Recognition start failed:", err);
          }
        }
      } catch (e) {
        console.warn('SpeechRecognition initialization failed:', e);
      }
    } catch (err) {
      console.warn("Microphone access or SpeechRecognition not enabled:", err);
    }
  };

  // Add line to transcript and trigger live AI copilot
  const addTranscriptLine = async (speaker: 'salesperson' | 'client', speakerName: string, text: string) => {
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const newLine: TranscriptLine = {
      id: `line_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      speaker,
      speakerName,
      text,
      timestamp: timeStr,
      language: callLanguage
    };

    setTranscript(prev => {
      const updated = [...prev, newLine];
      // Fetch live AI suggestions asynchronously for all speech lines (Sales Rep & Client)
      fetchLiveCopilotSuggestions(updated, text, speaker);
      return updated;
    });
  };

  // Call Gemini Live Copilot Suggestion API
  const fetchLiveCopilotSuggestions = async (
    currentTranscript: TranscriptLine[],
    latestSpeech: string,
    speaker: 'salesperson' | 'client'
  ) => {
    setIsCopilotLoading(true);
    try {
      const res = await fetch('/api/sales/live-copilot-suggestion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript: currentTranscript,
          clientContext: {
            companyName: customCompany || activeLead?.companyName,
            contactPerson: customContact || activeLead?.contactPerson,
            estimatedValue: activeLead?.estimatedValue || 15000,
            location: activeLead?.location || 'Dubai'
          },
          language: callLanguage,
          latestClientSpeech: speaker === 'client' ? latestSpeech : ''
        })
      });
      const data = await res.json();
      if (data.success) {
        if (data.recommendedResponses && data.recommendedResponses.length > 0) {
          setLiveSuggestions(data.recommendedResponses);
        }
        if (data.clientSentiment) setClientSentiment(data.clientSentiment);
        if (data.objectionDetected) setDetectedObjection(data.objectionDetected);
        if (data.winningTactic) setWinningTactic(data.winningTactic);
        if (data.liveWinProbability) setLiveWinProb(data.liveWinProbability);
      }
    } catch (err) {
      console.error("Live Copilot Fetch Error:", err);
    } finally {
      setIsCopilotLoading(false);
    }
  };

  // Manual Send Message during call
  const handleSendManualSpeech = (speaker: 'salesperson' | 'client') => {
    if (!manualInputText.trim()) return;
    addTranscriptLine(speaker, speaker === 'salesperson' ? 'Salesperson' : (customContact || 'Client'), manualInputText.trim());
    setManualInputText('');
  };

  // End Call & Trigger AI Post-Call Analytics
  const handleEndCall = async () => {
    setIsCallActive(false);
    setIsListening(false);

    // Stop MediaRecorder & SpeechRecognition
    if (speechRecognitionRef.current) {
      try { speechRecognitionRef.current.stop(); } catch (_) {}
    }
    
    let audioUrl: string | undefined = undefined;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try { 
        mediaRecorderRef.current.stop(); 
      } catch (_) {}
    }

    if (audioChunksRef.current && audioChunksRef.current.length > 0) {
      try {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        audioUrl = URL.createObjectURL(audioBlob);
      } catch (err) {
        console.warn("Could not create audio URL from recorded chunks:", err);
      }
    }

    if (audioContextRef.current) {
      try { audioContextRef.current.close(); } catch (_) {}
    }

    setIsAnalyzingPostCall(true);

    try {
      const res = await fetch('/api/sales/call-summary-and-win-prob', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript,
          clientContext: {
            companyName: customCompany || activeLead?.companyName || 'Prospect Client',
            contactPerson: customContact || activeLead?.contactPerson || 'Decision Maker',
            phone: customPhone || activeLead?.phone || '+971 50 000 0000',
            estimatedValue: activeLead?.estimatedValue || 15000
          },
          durationSeconds: callDuration
        })
      });

      const data = await res.json();
      if (data.success) {
        const fullReport: SalesCallSession = {
          leadId: selectedLeadId || undefined,
          companyName: customCompany || activeLead?.companyName || 'Prospect Client',
          contactPerson: customContact || activeLead?.contactPerson || 'Decision Maker',
          phone: customPhone || activeLead?.phone || '+971 50 000 0000',
          salesperson: currentUser?.name || activeLead?.salesPerson || 'Sales Team',
          date: new Date().toISOString(),
          durationSeconds: callDuration,
          callType: 'real_call',
          recordingData: audioUrl,
          transcript,
          winProbability: data.winProbability || 80,
          probabilityTier: data.probabilityTier || 'High',
          winDrivers: data.winDrivers || [],
          dealRisks: data.dealRisks || [],
          executiveSummary: data.executiveSummary || '',
          agreedPoints: data.agreedPoints || [],
          unresolvedObjections: data.unresolvedObjections || [],
          nextSteps: data.nextSteps || [],
          suggestedFollowUpEmailAr: data.suggestedFollowUpEmailAr,
          suggestedFollowUpEmailEn: data.suggestedFollowUpEmailEn,
          suggestedFollowUpWhatsAppAr: data.suggestedFollowUpWhatsAppAr,
          suggestedFollowUpWhatsAppEn: data.suggestedFollowUpWhatsAppEn,
          recommendedDealStage: data.recommendedDealStage || 'negotiation',
          recommendedDealValue: data.recommendedDealValue || activeLead?.estimatedValue || 15000,
          createdAt: new Date().toISOString()
        };

        setPostCallReport(fullReport);

        // Auto Save to Firestore
        try {
          await addDoc(collection(db, 'sales_call_sessions'), fullReport);
        } catch (err) {
          // LocalStorage fallback
          const updatedHistory = [fullReport, ...callHistory];
          setCallHistory(updatedHistory);
          localStorage.setItem('wingi_sales_calls', JSON.stringify(updatedHistory));
        }
      }
    } catch (err) {
      console.error("Post call analysis error:", err);
    } finally {
      setIsAnalyzingPostCall(false);
    }
  };

  // Sync Post-Call Results to Sales Suite CRM
  const handleSyncToSalesSuite = async () => {
    if (!postCallReport) return;

    // Update existing Lead if selected
    if (activeLead && onUpdateLead) {
      const updatedLead: Lead = {
        ...activeLead,
        status: postCallReport.recommendedDealStage || 'negotiation',
        estimatedValue: postCallReport.recommendedDealValue || activeLead.estimatedValue,
        lastContact: new Date().toISOString().split('T')[0],
        nextAction: postCallReport.nextSteps?.[0] || 'Follow up on proposal call'
      };
      onUpdateLead(updatedLead);
    }

    // Add Lead Activity Log attributed to current employee
    if (onAddActivity) {
      onAddActivity({
        leadId: selectedLeadId || 'call_lead',
        companyName: postCallReport.companyName,
        date: new Date().toISOString().split('T')[0],
        type: 'Call',
        notes: `AI Call Copilot Session Logged (${actorName}). Win Probability: ${postCallReport.winProbability}%. Summary: ${postCallReport.executiveSummary}`,
        nextFollowUp: postCallReport.nextSteps?.[0] || 'Send follow-up quotation',
        createdBy: `${actorName} (AI Copilot)`,
        performedByName: actorName,
        performedById: actorId,
        performedByRole: actorRole
      });
    }

    showCopilotNotice(
      isAr
        ? `تم مزامنة نتائج المكالمة بنجاح مع منظومة المبيعات CRM بواسطة ${actorName}! (نسبة نجاح الصفقة: ${postCallReport.winProbability}%)`
        : `Call results synchronized with Sales Suite CRM by ${actorName}! (Deal Win Probability: ${postCallReport.winProbability}%)`,
      'success'
    );
  };

  // Speak suggestion aloud
  const handleReadAloud = (text: string) => {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance === 'function') {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = callLanguage === 'ar' ? 'ar-SA' : 'en-US';
        window.speechSynthesis.speak(utterance);
      }
    } catch (e) {
      console.warn('SpeechSynthesisUtterance failed:', e);
    }
  };

  // Copy text helper
  const handleCopyText = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    showCopilotNotice(isAr ? `تم نسخ ${label} إلى الحافظة!` : `Copied ${label} to clipboard!`, 'success');
  };

  // Format Duration seconds to MM:SS
  const formatDuration = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const remainder = secs % 60;
    return `${mins.toString().padStart(2, '0')}:${remainder.toString().padStart(2, '0')}`;
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-6 md:p-8 text-white shadow-2xl relative overflow-hidden border border-indigo-500/20">
        <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl -z-0"></div>
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 text-xs font-bold uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400 animate-pulse" />
              {isAr ? 'مساعد المبيعات الذكي المباشر' : 'AI Live Sales Call Copilot'}
            </div>
            <h1 className="text-2xl md:text-3xl font-black tracking-tight text-white flex items-center gap-3">
              <PhoneCall className="w-7 h-7 text-indigo-400" />
              {isAr ? 'استوديو مكالمات المبيعات وإغلاق صفقات Wingi' : 'Sales Call Studio & Deal Closing AI'}
            </h1>
            <p className="text-slate-300 text-sm max-w-2xl leading-relaxed">
              {isAr 
                ? 'تسجيل ومتابعة المكالمات مباشرة، تفريغ صوتي فوري باللغتين العربية والإنجليزية، اقتراحات ردود وتكتيكات إغلاق من الذكاء الاصطناعي مباشرة أثناء المكالمة، وتحليل احتمالية الفوز بالصفقة تلقائياً.'
                : 'Live audio call recording, real-time Arabic & English voice-to-text, live AI smart response battlecards, and post-call deal win probability analytics synced to CRM.'}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => setActiveTab('copilot')}
              className={`px-4 py-2.5 rounded-2xl font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${
                activeTab === 'copilot'
                  ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 border border-slate-700'
              }`}
            >
              <Zap className="w-4 h-4 text-amber-400" />
              {isAr ? 'مكالمة جديدة مباشرة' : 'Live Call Studio'}
            </button>
            <button
              onClick={() => setActiveTab('history')}
              className={`px-4 py-2.5 rounded-2xl font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${
                activeTab === 'history'
                  ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 border border-slate-700'
              }`}
            >
              <Clock className="w-4 h-4 text-sky-400" />
              {isAr ? 'أرشيف السجلات' : 'Call History'}
              {callHistory.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-indigo-500/30 text-indigo-200 text-[10px] font-black">
                  {callHistory.length}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {copilotNotice && (
        <div className={`px-4 py-3 rounded-2xl border text-xs font-bold flex items-center justify-between gap-3 ${
          copilotNotice.type === 'success'
            ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
            : copilotNotice.type === 'error'
            ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
            : 'bg-indigo-50 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-300'
        }`}>
          <span>{copilotNotice.text}</span>
          <button
            type="button"
            onClick={() => setCopilotNotice(null)}
            className="text-current opacity-60 hover:opacity-100 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {activeTab === 'copilot' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Call Setup & Dial Pad & Live Transcript */}
          <div className="lg:col-span-7 space-y-6">
            
            {/* How Call Recording & Live Copilot Works Info Banner */}
            <div className="p-4 rounded-3xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/60 text-xs text-indigo-950 dark:text-indigo-200 space-y-2">
              <div className="flex items-center justify-between font-extrabold text-indigo-900 dark:text-indigo-300">
                <span className="flex items-center gap-2">
                  <Bot className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  {isAr ? 'كيف يعمل التسجيل الصوتي والمساعد الذكي للمكالمات؟' : 'How Live Audio Recording & AI Copilot Works'}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-indigo-200/60 dark:bg-indigo-900/60 text-[10px] uppercase font-mono">
                  {isAr ? 'إرشاد الاستخدام' : 'User Guide'}
                </span>
              </div>
              <p className="leading-relaxed text-slate-700 dark:text-slate-300 text-[11px]">
                {isAr
                  ? 'عند الضغط على "بدء الاتصال والتسجيل الذكي"، يطلب المتصفح إذن الميكروفون. للربط مع مكالمة حقيقية: افتح مكالمة العميل على مكبر الصوت (Speaker) أو عبر الحاسوب، اضغط بدء الاتصال، وسيقوم النظام بتسجيل الصوت كاملاً، تحويله إلى نص فوراً، واقتراح تكتيكات إغلاق سريعة!'
                  : 'Upon clicking "Start Live Call", your browser requests Microphone access. For real phone calls, put your phone on speakerphone or use your meeting window, hit Start Live Call, and the app will capture audio via MediaRecorder, transcribe speech live, and output instant AI closing battlecards.'}
              </p>
            </div>

            {/* Setup & Dial Control Card */}
            {!isCallActive && (
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-xl space-y-5">
                <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <User className="w-5 h-5 text-indigo-600" />
                    {isAr ? 'تحديد العميل وإعدادات المكالمة' : 'Select Prospect & Call Setup'}
                  </h2>
                  <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl border border-slate-200 dark:border-slate-700">
                    <button
                      onClick={() => setCallLanguage('ar')}
                      className={`px-3 py-1 rounded-xl font-bold text-xs transition-all cursor-pointer ${
                        callLanguage === 'ar' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      🇸🇦 العربية
                    </button>
                    <button
                      onClick={() => setCallLanguage('en')}
                      className={`px-3 py-1 rounded-xl font-bold text-xs transition-all cursor-pointer ${
                        callLanguage === 'en' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      🇬🇧 English
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {/* Select Existing Lead from Sales Suite */}
                  <div className="md:col-span-3 space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Building className="w-3.5 h-3.5 text-indigo-500" />
                      {isAr ? 'ربط مع عميل من Sales Suite' : 'Connect to Sales Suite Lead'}
                    </label>
                    <select
                      value={selectedLeadId}
                      onChange={(e) => setSelectedLeadId(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-xs font-semibold focus:ring-2 focus:ring-indigo-500 outline-none"
                    >
                      <option value="">{isAr ? '-- إدخال عميل جديد/مباشر --' : '-- Direct Dial / New Lead --'}</option>
                      {leads.map(lead => (
                        <option key={lead.id} value={lead.id}>
                          {lead.companyName} - {lead.contactPerson} ({lead.phone})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Prospect Contact Inputs */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                  <div>
                    <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase">{isAr ? 'اسم الشركة / المطعم' : 'Company Name'}</label>
                    <input
                      type="text"
                      value={customCompany}
                      onChange={(e) => setCustomCompany(e.target.value)}
                      placeholder={isAr ? 'مطاعم السفا لاند' : 'Al Safa Restaurants'}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase">{isAr ? 'شخص الاتصال' : 'Contact Person'}</label>
                    <input
                      type="text"
                      value={customContact}
                      onChange={(e) => setCustomContact(e.target.value)}
                      placeholder={isAr ? 'طارق المنصور' : 'Tariq Mansoor'}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase">{isAr ? 'رقم الهاتف' : 'Phone Number'}</label>
                    <input
                      type="text"
                      value={customPhone}
                      onChange={(e) => setCustomPhone(e.target.value)}
                      placeholder="+971 50 123 4567"
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                </div>

                {/* Big Start Call Button */}
                <button
                  type="button"
                  onClick={handleStartCall}
                  className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm rounded-2xl shadow-xl shadow-emerald-600/30 flex items-center justify-center gap-3 transition-all cursor-pointer transform hover:-translate-y-0.5"
                >
                  <PhoneCall className="w-5 h-5 animate-bounce" />
                  {isAr ? 'بدء الاتصال والتسجيل الذكي المباشر' : 'Start Live Call & Real-Time Copilot'}
                </button>
              </div>
            )}

            {/* Active Call Live Control Console */}
            {isCallActive && (
              <div className="bg-slate-900 text-white rounded-3xl p-6 shadow-2xl border border-emerald-500/30 space-y-5 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-64 h-64 bg-emerald-500/10 rounded-full blur-3xl"></div>

                <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
                  <div className="flex items-center gap-3">
                    <div className="w-3 h-3 rounded-full bg-emerald-500 animate-ping"></div>
                    <div>
                      <h3 className="text-base font-extrabold text-white flex items-center gap-2">
                        {customCompany || 'Client Call'}
                        <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                          {formatDuration(callDuration)}
                        </span>
                      </h3>
                      <p className="text-xs text-slate-400 font-medium">
                        {customContact} ({customPhone}) • {callLanguage === 'ar' ? 'اللغة العربية' : 'English'}
                      </p>
                    </div>
                  </div>

                  {/* Audio Volume Indicator & Actions */}
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1 h-6 px-2 bg-slate-800 rounded-xl border border-slate-700">
                      {[1, 2, 3, 4, 5].map((i) => (
                        <div
                          key={i}
                          className="w-1 bg-emerald-400 rounded-full transition-all duration-75"
                          style={{
                            height: `${Math.min(100, Math.max(20, (micVolume / 10) * (i * 0.4)))}%`
                          }}
                        />
                      ))}
                    </div>

                    <button
                      onClick={() => setIsMicMuted(!isMicMuted)}
                      className={`p-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer ${
                        isMicMuted ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {isMicMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-emerald-400" />}
                      {isMicMuted ? (isAr ? 'كتم' : 'Muted') : (isAr ? 'الميكروفون يعمل' : 'Mic Active')}
                    </button>

                    <button
                      onClick={handleEndCall}
                      className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs rounded-xl shadow-lg shadow-rose-600/40 flex items-center gap-2 transition-all cursor-pointer"
                    >
                      <PhoneOff className="w-4 h-4" />
                      {isAr ? 'إنهاء المكالمة وتحليل النتيجة' : 'End Call & Analyze'}
                    </button>
                  </div>
                </div>
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1">
                    <h4 className="text-xs font-extrabold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                      <Radio className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
                      {isAr ? 'التفريغ الصوتي الفوري المباشر (Live Voice Transcript)' : 'Live Voice Transcript'}
                    </h4>
                    
                    {/* Speaker Selector Toggle */}
                    <div className="flex items-center gap-1.5 bg-slate-950 p-1.5 rounded-2xl border border-slate-800">
                      <span className="text-[10px] font-bold text-slate-400 uppercase px-1">
                        {isAr ? 'من يتحدث الآن؟' : 'Speaker:'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveSpeaker('salesperson')}
                        className={`px-2.5 py-1 rounded-xl font-bold text-xs flex items-center gap-1 transition-all cursor-pointer ${
                          activeSpeaker === 'salesperson'
                            ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/40'
                            : 'bg-slate-900 text-slate-400 hover:text-white'
                        }`}
                      >
                        👨‍💼 {isAr ? 'البائع (أنا)' : 'Sales Rep'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveSpeaker('client')}
                        className={`px-2.5 py-1 rounded-xl font-bold text-xs flex items-center gap-1 transition-all cursor-pointer ${
                          activeSpeaker === 'client'
                            ? 'bg-amber-600 text-white shadow-md shadow-amber-600/40'
                            : 'bg-slate-900 text-slate-400 hover:text-white'
                        }`}
                      >
                        👤 {isAr ? `العميل (${customContact || 'العميل'})` : `Client (${customContact || 'Customer'})`}
                      </button>
                    </div>
                  </div>

                  <div className="h-64 overflow-y-auto space-y-2.5 p-3.5 bg-slate-950/80 rounded-2xl border border-slate-800/80 scrollbar-thin">
                    {transcript.length === 0 && !interimSpeechText ? (
                      <div className="h-full flex flex-col items-center justify-center text-slate-500 text-xs space-y-2">
                        <Mic className="w-6 h-6 animate-bounce text-emerald-500" />
                        <p className="text-slate-300 font-semibold text-center">{isAr ? 'الميكروفون قيد الاستماع... سيتم تحويل الصوت إلى نص مباشرة في الدردشة' : 'Microphone listening... speech will convert to live transcript chat'}</p>
                        <p className="text-[11px] text-slate-400 text-center">
                          {isAr 
                            ? `المكالمة تسجل صوت البائع والعميل. اضغط على أزرار التبديل أعلاه لتحديد المتحدث الحالي (${activeSpeaker === 'salesperson' ? '👨‍💼 البائع' : '👤 العميل'})` 
                            : `Currently recording speech for: ${activeSpeaker === 'salesperson' ? 'Sales Rep' : 'Client'}`}
                        </p>
                      </div>
                    ) : (
                      <>
                        {transcript.map((line) => (
                          <div
                            key={line.id}
                            className={`p-3 rounded-2xl max-w-[88%] text-xs space-y-1 transition-all ${
                              line.speaker === 'salesperson'
                                ? 'bg-indigo-900/40 border border-indigo-500/30 text-indigo-100 ml-auto'
                                : 'bg-amber-950/40 border border-amber-600/30 text-amber-100 mr-auto'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[10px] font-bold opacity-80">
                              <span className="flex items-center gap-1">
                                {line.speaker === 'salesperson' ? '👨‍💼 Sales Rep' : `👤 ${line.speakerName}`}
                              </span>
                              <span className="text-slate-400">{line.timestamp}</span>
                            </div>
                            <p className="font-medium leading-relaxed">{line.text}</p>
                          </div>
                        ))}

                        {/* Real-time Interim Speech Indicator */}
                        {interimSpeechText && (
                          <div className={`p-3 rounded-2xl max-w-[88%] text-xs space-y-1 animate-pulse ${
                            activeSpeaker === 'salesperson'
                              ? 'bg-indigo-950/60 border border-indigo-500/40 text-indigo-200 ml-auto'
                              : 'bg-amber-950/60 border border-amber-500/40 text-amber-200 mr-auto'
                          }`}>
                            <div className="flex items-center gap-1.5 text-[10px] font-bold">
                              <Mic className="w-3 h-3 animate-ping" />
                              <span>
                                {activeSpeaker === 'salesperson'
                                  ? (isAr ? 'جاري تحويل صوت البائع لنص...' : 'Transcribing Sales Rep live...')
                                  : (isAr ? 'جاري تحويل صوت العميل لنص...' : 'Transcribing Client live...')}
                              </span>
                            </div>
                            <p className="italic">{interimSpeechText}</p>
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Quick Speech Test Chips */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase">{isAr ? 'عبارات سريعة:' : 'Quick Voice Chips:'}</span>
                    <button
                      type="button"
                      onClick={() => addTranscriptLine('salesperson', 'Salesperson', isAr ? 'نود الاستفسار عن أسعار العقود السنوية لتنظيف مصائد الدهون لديكم.' : 'We want to inquire about annual grease trap cleaning contract prices.')}
                      className="px-2.5 py-1 bg-indigo-950/80 hover:bg-indigo-900 text-indigo-200 rounded-lg text-[10px] font-semibold transition-all cursor-pointer border border-indigo-800"
                    >
                      👨‍💼 {isAr ? 'عرض خدماتنا (بائع)' : 'Offer Services (Rep)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => addTranscriptLine('salesperson', 'Salesperson', isAr ? 'هل تقدمون ضمانًا معتمدًا وشهادات ملائمة لااشتراطات البلدية؟' : 'Do you provide municipal compliance guarantees and certificates?')}
                      className="px-2.5 py-1 bg-indigo-950/80 hover:bg-indigo-900 text-indigo-200 rounded-lg text-[10px] font-semibold transition-all cursor-pointer border border-indigo-800"
                    >
                      🛡️ {isAr ? 'ضمان البلدية (بائع)' : 'Municipal Guarantee (Rep)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => addTranscriptLine('client', customContact || 'Client', isAr ? 'السعر مرتفع مقارنة بالسوق، هل يوجد خصم إضافي؟' : 'Your price is a bit high compared to competitors, can you offer a discount?')}
                      className="px-2.5 py-1 bg-amber-950/80 hover:bg-amber-900 text-amber-200 rounded-lg text-[10px] font-semibold transition-all cursor-pointer border border-amber-800"
                    >
                      ⚠️ {isAr ? 'اعتراض السعر (عميل)' : 'Price Objection (Client)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => addTranscriptLine('client', customContact || 'Client', isAr ? 'كم الوقت المستغرق لإرسال الفريق الفني وإصدار الشهادة؟' : 'How long does it take to dispatch technical team and issue compliance cert?')}
                      className="px-2.5 py-1 bg-amber-950/80 hover:bg-amber-900 text-amber-200 rounded-lg text-[10px] font-semibold transition-all cursor-pointer border border-amber-800"
                    >
                      ❓ {isAr ? 'سؤال موعد الخدمة (عميل)' : 'Service Delivery Timing (Client)'}
                    </button>
                  </div>

                  {/* Manual Speech Input / Override during call */}
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={manualInputText}
                      onChange={(e) => setManualInputText(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') handleSendManualSpeech(activeSpeaker); }}
                      placeholder={isAr ? 'اكتب أو أضف نص الكلام يدويًا إذا لم يلتقطه الميكروفون...' : 'Type spoken text manually if needed...'}
                      className="flex-1 px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:outline-none focus:border-indigo-500"
                    />
                    <button
                      onClick={() => handleSendManualSpeech('salesperson')}
                      className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                    >
                      👨‍💼 {isAr ? 'إضافة للبائع' : 'Log Rep'}
                    </button>
                    <button
                      onClick={() => handleSendManualSpeech('client')}
                      className="px-3 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                    >
                      👤 {isAr ? 'إضافة للعميل' : 'Log Client'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Post Call Detailed Report Card */}
            {postCallReport && (
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-emerald-500/30 shadow-2xl space-y-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <span className="px-3 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold uppercase">
                      {isAr ? 'تقرير الذكاء الاصطناعي ما بعد المكالمة' : 'AI Post-Call Intelligence Report'}
                    </span>
                    <h2 className="text-xl font-black text-slate-900 dark:text-white mt-1">
                      {postCallReport.companyName} ({postCallReport.contactPerson})
                    </h2>
                  </div>

                  <button
                    onClick={handleSyncToSalesSuite}
                    className="px-5 py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-extrabold text-xs rounded-2xl shadow-xl shadow-emerald-600/30 flex items-center gap-2 cursor-pointer transition-all transform hover:-translate-y-0.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {isAr ? 'تحديث وتزامن مع Sales Suite CRM' : 'Sync Deal & Log to Sales Suite'}
                  </button>
                </div>

                {/* Recorded Call Audio Playback Player */}
                {postCallReport.recordingData && (
                  <div className="p-4 bg-slate-900 text-white rounded-2xl border border-indigo-500/30 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Volume2 className="w-5 h-5 text-indigo-400" />
                        <span className="text-xs font-extrabold text-white">
                          {isAr ? 'التسجيل الصوتي المحفوظ للمكالمة' : 'Call Audio Recording File'}
                        </span>
                      </div>
                      <a
                        href={postCallReport.recordingData}
                        download={`call_recording_${postCallReport.companyName.replace(/\s+/g, '_')}.webm`}
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold rounded-xl flex items-center gap-1.5 transition-all cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        {isAr ? 'تحميل ملف الصوت (.webm)' : 'Download Audio (.webm)'}
                      </a>
                    </div>
                    <audio controls src={postCallReport.recordingData} className="w-full h-10 rounded-xl" />
                  </div>
                )}

                {/* Win Probability Dial / Metric */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="bg-gradient-to-br from-indigo-50 to-slate-50 dark:from-slate-800 dark:to-slate-900 p-5 rounded-2xl border border-indigo-100 dark:border-slate-800 text-center space-y-2">
                    <span className="text-xs font-bold text-indigo-700 dark:text-indigo-400 uppercase tracking-wider">
                      {isAr ? 'احتمالية الفوز بالصفقة' : 'Deal Win Probability'}
                    </span>
                    <div className="text-4xl font-black text-indigo-600 dark:text-indigo-400">
                      {postCallReport.winProbability}%
                    </div>
                    <span className={`inline-block px-3 py-0.5 rounded-full text-[11px] font-extrabold ${
                      postCallReport.winProbability >= 75
                        ? 'bg-emerald-100 text-emerald-800'
                        : postCallReport.winProbability >= 50
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}>
                      {postCallReport.probabilityTier}
                    </span>
                  </div>

                  <div className="p-4 bg-emerald-50/50 dark:bg-emerald-950/20 rounded-2xl border border-emerald-100 dark:border-emerald-900/50 space-y-1.5">
                    <h4 className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                      <TrendingUp className="w-4 h-4 text-emerald-600" />
                      {isAr ? 'عوامل الفوز بالصفقة' : 'Deal Win Drivers'}
                    </h4>
                    <ul className="text-xs text-slate-700 dark:text-slate-300 space-y-1 list-disc list-inside">
                      {postCallReport.winDrivers.map((driver, idx) => (
                        <li key={idx}>{driver}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="p-4 bg-rose-50/50 dark:bg-rose-950/20 rounded-2xl border border-rose-100 dark:border-rose-900/50 space-y-1.5">
                    <h4 className="text-xs font-extrabold text-rose-800 dark:text-rose-300 flex items-center gap-1.5">
                      <ShieldAlert className="w-4 h-4 text-rose-600" />
                      {isAr ? 'المخاطر والتحديات' : 'Risk Factors'}
                    </h4>
                    <ul className="text-xs text-slate-700 dark:text-slate-300 space-y-1 list-disc list-inside">
                      {postCallReport.dealRisks.map((risk, idx) => (
                        <li key={idx}>{risk}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Executive Summary & Agreed Points */}
                <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl space-y-2 border border-slate-200 dark:border-slate-700">
                  <h4 className="text-xs font-extrabold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                    <FileText className="w-4 h-4 text-indigo-600" />
                    {isAr ? 'ملخص المكالمة والنقاط المتفق عليها' : 'Executive Summary & Agreed Terms'}
                  </h4>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed font-medium">
                    {postCallReport.executiveSummary}
                  </p>
                </div>

                {/* Suggested Follow-Ups Center */}
                <div className="space-y-3">
                  <h4 className="text-xs font-extrabold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-emerald-600" />
                    {isAr ? 'رسائل المتابعة المقترحة من AI (جاهزة للإرسال)' : 'AI Auto-Generated Follow-Up Center'}
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* WhatsApp Draft */}
                    <div className="p-4 bg-emerald-50/40 dark:bg-emerald-950/20 rounded-2xl border border-emerald-200 dark:border-emerald-800 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                          💬 WhatsApp ({callLanguage === 'ar' ? 'العربية' : 'English'})
                        </span>
                        <button
                          onClick={() => {
                            const text = callLanguage === 'ar' ? postCallReport.suggestedFollowUpWhatsAppAr : postCallReport.suggestedFollowUpWhatsAppEn;
                            const url = `https://wa.me/${postCallReport.phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(text || '')}`;
                            window.open(url, '_blank');
                          }}
                          className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] rounded-xl flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3 h-3" />
                          {isAr ? 'إرسال عبر WhatsApp' : 'Send via WhatsApp'}
                        </button>
                      </div>
                      <p className="text-xs text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 p-3 rounded-xl border border-emerald-100 dark:border-emerald-900 font-medium whitespace-pre-wrap">
                        {callLanguage === 'ar' ? postCallReport.suggestedFollowUpWhatsAppAr : postCallReport.suggestedFollowUpWhatsAppEn}
                      </p>
                    </div>

                    {/* Email Draft */}
                    <div className="p-4 bg-indigo-50/40 dark:bg-indigo-950/20 rounded-2xl border border-indigo-200 dark:border-indigo-800 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-indigo-800 dark:text-indigo-300 flex items-center gap-1.5">
                          ✉️ Email Follow-Up
                        </span>
                        <button
                          onClick={() => {
                            const text = callLanguage === 'ar' ? postCallReport.suggestedFollowUpEmailAr : postCallReport.suggestedFollowUpEmailEn;
                            handleCopyText(text || '', 'إيميل المتابعة');
                          }}
                          className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] rounded-xl flex items-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          {isAr ? 'نسخ الإيميل' : 'Copy Email'}
                        </button>
                      </div>
                      <p className="text-xs text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 p-3 rounded-xl border border-indigo-100 dark:border-indigo-900 font-medium whitespace-pre-wrap max-h-32 overflow-y-auto">
                        {callLanguage === 'ar' ? postCallReport.suggestedFollowUpEmailAr : postCallReport.suggestedFollowUpEmailEn}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Live AI Copilot Suggestions & Battlecards */}
          <div className="lg:col-span-5 space-y-6">
            
            {/* Live AI Copilot Smart Cards */}
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-xl space-y-5 sticky top-6">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Brain className="w-5 h-5 text-amber-500 animate-pulse" />
                  {isAr ? 'تكتيكات وردود AI المباشرة' : 'Live AI Copilot Recommended Responses'}
                </h3>
                {isCopilotLoading && (
                  <WingiInlineLoader className="w-5 h-5" />
                )}
              </div>

              {/* Live Win Likelihood Meter */}
              <div className="p-4 bg-gradient-to-r from-slate-900 to-indigo-950 text-white rounded-2xl flex items-center justify-between shadow-lg">
                <div>
                  <span className="text-[11px] text-slate-400 font-extrabold uppercase">{isAr ? 'احتمالية إغلاق الصفقة الأن' : 'Live Deal Close Score'}</span>
                  <div className="text-2xl font-black text-amber-400 flex items-center gap-1">
                    {liveWinProb}%
                    <span className="text-xs text-slate-300 font-normal">
                      ({clientSentiment})
                    </span>
                  </div>
                </div>

                <div className="text-right">
                  <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-extrabold border border-emerald-500/30">
                    {winningTactic ? winningTactic.substring(0, 25) + '...' : 'Highlight Municipal Fine Safety'}
                  </span>
                </div>
              </div>

              {/* Detected Objection Alert if any */}
              {detectedObjection && (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/40 rounded-2xl border border-amber-200 dark:border-amber-900/60 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                  <div>
                    <span className="font-extrabold block">{isAr ? 'اعتراض من العميل:' : 'Detected Client Objection:'}</span>
                    <span className="font-medium">{detectedObjection}</span>
                  </div>
                </div>
              )}

              {/* 3 Recommended Response Battlecards */}
              <div className="space-y-3">
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
                  {isAr ? 'ما الذي يجب أن تقوله الآن للعميل:' : 'Say This Now (Recommended Scripts):'}
                </span>

                {liveSuggestions.map((scriptText, index) => (
                  <motion.div
                    key={index}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 space-y-2 hover:border-indigo-400 transition-all group"
                  >
                    <div className="flex items-center justify-between">
                      <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                        index === 0
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                          : index === 1
                          ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                      }`}>
                        {index === 0 ? '🎯 Direct Close' : index === 1 ? '🛡️ Value Anchor' : '⚡ Commitment Hook'}
                      </span>

                      <div className="flex items-center gap-1.5 opacity-80 group-hover:opacity-100">
                        <button
                          onClick={() => handleReadAloud(scriptText)}
                          title="Read Aloud"
                          className="p-1 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleCopyText(scriptText, 'النص')}
                          title="Copy Script"
                          className="p-1 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-slate-800 dark:text-slate-100 font-semibold leading-relaxed">
                      "{scriptText}"
                    </p>
                  </motion.div>
                ))}
              </div>

              {/* Fast Objection Handling Cheat Sheet */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <span className="text-[11px] font-bold text-slate-500 uppercase">{isAr ? 'بطاقات التعامل مع الاعتراضات السريعة' : 'Quick Objection Battlecards'}</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => {
                      const ans = callLanguage === 'ar'
                        ? 'نحن لا نقدم مجرد تنظيف عادي، بل ضمان 100% لتجنب غرامات البلدية التراكمية التي قد تتجاوز 15,000 درهم.'
                        : 'We do not just clean; we provide a 100% municipal compliance guarantee avoiding AED 15k+ fines.';
                      addTranscriptLine('salesperson', 'Salesperson', ans);
                    }}
                    className="p-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-xl text-[11px] font-bold text-slate-700 dark:text-slate-300 text-left cursor-pointer"
                  >
                    💰 {isAr ? 'السعر مرتفع' : 'Price Too High'}
                  </button>
                  <button
                    onClick={() => {
                      const ans = callLanguage === 'ar'
                        ? 'يمكننا إتاحة شهر تجريبي بدون التزام طويل الأجل لتقييم جودة الخدمة مباشرة.'
                        : 'We offer a 1-month trial with no long-term commitment to prove our service quality.';
                      addTranscriptLine('salesperson', 'Salesperson', ans);
                    }}
                    className="p-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-xl text-[11px] font-bold text-slate-700 dark:text-slate-300 text-left cursor-pointer"
                  >
                    📝 {isAr ? 'طلب عقد قصير' : 'Contract Length'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* History Archive View */}
      {activeTab === 'history' && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-xl space-y-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Clock className="w-5 h-5 text-indigo-600" />
              {isAr ? 'أرشيف مكالمات وتفريغ صفقات المبيعات' : 'Sales Call Archive & Transcripts'}
            </h2>
            <span className="text-xs text-slate-500 font-semibold">
              {callHistory.length} {isAr ? 'مكالمة مسجلة' : 'Recorded Calls'}
            </span>
          </div>

          {callHistory.length === 0 ? (
            <div className="text-center py-12 text-slate-400 space-y-2">
              <PhoneOff className="w-8 h-8 mx-auto text-slate-300" />
              <p className="text-xs font-semibold">{isAr ? 'لا توجد مكالمات مسجلة سابقاً.' : 'No recorded sales calls found yet.'}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {callHistory.map((session, idx) => (
                <div
                  key={session.id || idx}
                  className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                        {session.companyName}
                      </h3>
                      <p className="text-xs text-slate-500">
                        {session.contactPerson} • {session.phone}
                      </p>
                    </div>

                    <div className="text-right">
                      <span className="text-lg font-black text-indigo-600 dark:text-indigo-400 block">
                        {session.winProbability}%
                      </span>
                      <span className="text-[10px] text-slate-400 font-medium">
                        {new Date(session.date).toLocaleDateString()}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-slate-700 dark:text-slate-300 line-clamp-2 bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 font-medium">
                    {session.executiveSummary}
                  </p>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 font-bold pt-1">
                    <span>⏱️ {formatDuration(session.durationSeconds)}</span>
                    <span>👤 {session.salesperson || actorName}</span>
                    <span>📝 {session.transcript?.length || 0} transcript lines</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
