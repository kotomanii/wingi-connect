import React, { useEffect, useMemo, useRef, useState } from 'react';
import { WingiInlineLoader } from './WingiLoader';
import {
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Database,
  Download,
  FileCheck2,
  FileJson,
  FileText,
  Filter,
  Image as ImageIcon,
  Lock,
  Mail,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Server,
  ShieldAlert,
  ShieldCheck,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { db, collection, doc, onSnapshot, setDoc } from '../firebase';
import { BillingRecord, Client, ServiceLog, UserProfile } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { formatInvoiceRef } from '../utils/invoiceUtils';
import { getEffectiveServiceLogDate } from '../utils/serviceLogUtils';
import {
  buildArchiveEmailHtml,
  buildClientMonthArchiveGroups,
  buildRfc2822MultipartMime,
  ClientMonthBundle,
  computeInvoiceStateHash,
  computeServiceLogStateHash,
  EmailArchiveRecord,
  EmailArchiveSettings,
  EmailAttachmentPayload,
  sanitizeEmailHeader,
  sendMimeViaGmailApi,
  splitAttachmentsIntoEmailParts,
  uint8ArrayToBase64,
} from '../utils/emailArchiveEngine';
import { buildExactAttachmentsForBundle } from '../utils/exactDocumentPdfRenderer';
import { mergePreserveMediaLogs } from '../utils/portalFastStorage';
import {
  connectGmailAccount,
  clearGmailAccessToken,
  GmailAuthState,
  subscribeGmailAuthState,
} from '../utils/gmailOAuth';
import {
  collectLocalDeviceCacheRecords,
  executeDatabaseRestore,
  exportFullSystemSnapshot,
  ParsedRecoveryPayload,
  parseRecoveryJsonPayload,
  uploadLocalDeviceCacheToCloud,
} from '../utils/disasterRecovery';

interface EmailBackupManagerProps {
  clients: Client[];
  serviceLogs: ServiceLog[];
  billingRecords: BillingRecord[];
  currentUser?: UserProfile;
}

interface SmtpServerStatus {
  smtpConfigured: boolean;
  smtpHost: string | null;
  smtpPort: number | null;
  fromEmailMasked: string | null;
  defaultRecipient: string;
}

type ConfirmDispatchPayload =
  | {
      kind: 'bundles';
      title: string;
      bundles: ClientMonthBundle[];
      onlyUnsynced: boolean;
    }
  | {
      kind: 'snapshot';
      title: string;
      includeMedia: boolean;
    }
  | {
      kind: 'enable_auto_sync';
      title: string;
      pendingCount: number;
    };

function formatMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb < 0.1 ? '0.1' : mb.toFixed(1);
}

export default function EmailBackupManager({
  clients,
  serviceLogs,
  billingRecords,
  currentUser,
}: EmailBackupManagerProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  // Channel & Settings State
  const [gmailState, setGmailState] = useState<GmailAuthState>({
    connected: false,
    email: null,
    displayName: null,
    accessToken: null,
    connectedAt: null,
  });
  const [smtpStatus, setSmtpStatus] = useState<SmtpServerStatus>({
    smtpConfigured: false,
    smtpHost: null,
    smtpPort: null,
    fromEmailMasked: null,
    defaultRecipient: 'itzjustahmed@gmail.com',
  });
  const [preferredChannel, setPreferredChannel] = useState<'gmail_oauth' | 'smtp'>('gmail_oauth');
  const [showSmtpGuide, setShowSmtpGuide] = useState(false);

  const [archiveRecords, setArchiveRecords] = useState<EmailArchiveRecord[]>([]);
  const [settings, setSettings] = useState<EmailArchiveSettings>({
    recipientEmail: currentUser?.email || 'itzjustahmed@gmail.com',
    autoArchiveSmtpNewVisits: true,
    autoArchiveSmtpInvoices: true,
    updatedAt: '',
  });
  const [recipientDraft, setRecipientDraft] = useState(currentUser?.email || 'itzjustahmed@gmail.com');
  const [savingSettings, setSavingSettings] = useState(false);

  // Filters & Table Expansion
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'has_invoices' | 'archived'>('all');
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  // Auth & Dispatch Confirmation State
  const [isConnectingGmail, setIsConnectingGmail] = useState(false);
  const [gmailAutoSyncEnabled, setGmailAutoSyncEnabled] = useState(false);
  const [confirmPayload, setConfirmPayload] = useState<ConfirmDispatchPayload | null>(null);
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  // Batch Progress State
  const [batchState, setBatchState] = useState<{
    active: boolean;
    paused: boolean;
    currentLabel: string;
    completedBundles: number;
    totalBundles: number;
    emailsSent: number;
    errors: string[];
  }>({
    active: false,
    paused: false,
    currentLabel: '',
    completedBundles: 0,
    totalBundles: 0,
    emailsSent: 0,
    errors: [],
  });
  const pauseRef = useRef(false);
  const cancelRef = useRef(false);
  const syncLockRef = useRef(false);
  const autoRetryCooldownUntilRef = useRef(0);

  // Disaster Recovery & Restore Modal State
  const [showDrModal, setShowDrModal] = useState(false);
  const [drTab, setDrTab] = useState<'snapshot' | 'restore'>('snapshot');
  const [snapshotIncludeMedia, setSnapshotIncludeMedia] = useState(false);
  const [snapshotBusy, setSnapshotBusy] = useState(false);
  const [snapshotProgressText, setSnapshotProgressText] = useState('');

  const [restoreParsed, setRestoreParsed] = useState<ParsedRecoveryPayload | null>(null);
  const [restoreParseError, setRestoreParseError] = useState<string | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge_missing' | 'upsert_all'>('merge_missing');
  const [restorePasscode, setRestorePasscode] = useState('');
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreProgressText, setRestoreProgressText] = useState('');
  const [restoreResultText, setRestoreResultText] = useState<string | null>(null);
  const [localCacheCounts, setLocalCacheCounts] = useState<{
    clients: number;
    service_logs: number;
    billing_records: number;
    off_days: number;
  } | null>(null);
  const [isScanningLocalCache, setIsScanningLocalCache] = useState(false);

  useEffect(() => {
    const unsubGmail = subscribeGmailAuthState((nextState) => {
      setGmailState(nextState);
      if (!nextState.connected || !nextState.accessToken) {
        setGmailAutoSyncEnabled(false);
      }
    });
    return () => unsubGmail();
  }, []);

  useEffect(() => {
    fetch('/api/email-archive/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) {
          setSmtpStatus(data);
          if (data.smtpConfigured && !gmailState.connected) {
            setPreferredChannel('smtp');
          }
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const unsubRecords = onSnapshot(
      collection(db, 'email_archive_records'),
      (snap) => {
        const list: EmailArchiveRecord[] = [];
        snap.forEach((d: any) => list.push({ id: d.id, ...d.data() }));
        setArchiveRecords(list);
      },
      (err) => console.warn('email_archive_records listener error:', err)
    );

    const unsubSettings = onSnapshot(
      doc(db, 'email_archive_settings', 'default'),
      (snap) => {
        if (snap.exists && snap.exists()) {
          const data = snap.data() as EmailArchiveSettings;
          setSettings(data);
          if (data.recipientEmail) setRecipientDraft(data.recipientEmail);
        }
      },
      (err) => console.warn('email_archive_settings listener error:', err)
    );

    return () => {
      unsubRecords();
      unsubSettings();
    };
  }, []);

  const [hydratedServiceLogs, setHydratedServiceLogs] = useState<ServiceLog[]>(serviceLogs);

  useEffect(() => {
    let cancelled = false;
    setHydratedServiceLogs(serviceLogs);
    mergePreserveMediaLogs(serviceLogs)
      .then((merged) => {
        if (!cancelled) setHydratedServiceLogs(merged);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [serviceLogs]);

  // Build Client + Month bundles
  const allBundles = useMemo(
    () => buildClientMonthArchiveGroups(clients, hydratedServiceLogs, billingRecords, archiveRecords),
    [clients, hydratedServiceLogs, billingRecords, archiveRecords]
  );

  const distinctMonths = useMemo(() => {
    const set = new Set<string>();
    allBundles.forEach((b) => set.add(b.monthKey));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [allBundles]);

  const filteredBundles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allBundles.filter((b) => {
      if (monthFilter !== 'all' && b.monthKey !== monthFilter) return false;
      if (statusFilter === 'pending' && b.syncStatus === 'archived') return false;
      if (statusFilter === 'archived' && b.syncStatus !== 'archived') return false;
      if (statusFilter === 'has_invoices' && b.invoices.length === 0) return false;
      if (q) {
        const matchesName = b.clientName.toLowerCase().includes(q);
        const matchesId = b.clientId.toLowerCase().includes(q);
        const matchesCode = (b.clientUniqueCode || '').toLowerCase().includes(q);
        if (!matchesName && !matchesId && !matchesCode) return false;
      }
      return true;
    });
  }, [allBundles, monthFilter, statusFilter, searchQuery]);

  const summaryStats = useMemo(() => {
    let pendingBundles = 0;
    let pendingInvoices = 0;
    let pendingCerts = 0;
    let totalPhotos = 0;
    let totalInvoices = 0;
    let totalCerts = 0;
    let pendingBytes = 0;

    for (const b of allBundles) {
      totalInvoices += b.invoices.length;
      totalCerts += b.logs.length;
      totalPhotos += b.imageCount;
      const unsyncedInv = b.pendingInvoiceIds.length + b.updatedInvoiceIds.length;
      const unsyncedLog = b.pendingLogIds.length;
      if (unsyncedInv > 0 || unsyncedLog > 0) {
        pendingBundles++;
        pendingInvoices += unsyncedInv;
        pendingCerts += unsyncedLog;
        pendingBytes += b.estimatedBytes;
      }
    }
    return {
      pendingBundles,
      pendingInvoices,
      pendingCerts,
      totalPhotos,
      totalInvoices,
      totalCerts,
      pendingBytes,
    };
  }, [allBundles]);

  const pendingBundlesList = useMemo(
    () => allBundles.filter((b) => b.syncStatus !== 'archived'),
    [allBundles]
  );

  const archivedBundlesList = useMemo(
    () => allBundles.filter((b) => b.syncStatus === 'archived'),
    [allBundles]
  );

  const handleSaveSettings = async (patch?: Partial<EmailArchiveSettings>) => {
    const emailClean = sanitizeEmailHeader(patch?.recipientEmail ?? recipientDraft);
    if (!emailClean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailClean)) {
      setStatusBanner({
        type: 'error',
        text: isAr ? 'يرجى إدخال بريد إلكتروني صحيح.' : 'Please enter a valid personal recipient email address.',
      });
      return;
    }
    setSavingSettings(true);
    try {
      const next: EmailArchiveSettings = {
        ...settings,
        ...patch,
        recipientEmail: emailClean,
        updatedAt: new Date().toISOString(),
        updatedBy: currentUser?.name || currentUser?.email || 'Admin',
      };
      await setDoc(doc(db, 'email_archive_settings', 'default'), next, { merge: true });
      setSettings(next);
      setStatusBanner({
        type: 'success',
        text: isAr ? 'تم حفظ إعدادات الأرشيف الإلكتروني بنجاح.' : `Archive target updated to ${emailClean}.`,
      });
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err?.message || 'Failed to save archive settings.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleConnectGmail = async () => {
    setIsConnectingGmail(true);
    setStatusBanner(null);
    try {
      const state = await connectGmailAccount();
      setPreferredChannel('gmail_oauth');
      setStatusBanner({
        type: 'success',
        text: `Gmail connected cleanly as ${state.email}. You can now sync historical and new archives.`,
      });
    } catch (err: any) {
      setStatusBanner({
        type: 'error',
        text: err?.message || 'Google sign-in was cancelled or Gmail permission was not granted.',
      });
    } finally {
      setIsConnectingGmail(false);
    }
  };

  async function dispatchSingleEmailPart(params: {
    to: string;
    subject: string;
    htmlBody: string;
    attachments: EmailAttachmentPayload[];
    channel: 'gmail_oauth' | 'smtp';
  }): Promise<string> {
    if (params.channel === 'smtp') {
      const res = await fetch('/api/email-archive/send-smtp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: params.to,
          subject: params.subject,
          htmlBody: params.htmlBody,
          attachments: params.attachments.map((att) => ({
            filename: att.filename,
            mimeType: att.mimeType,
            contentBase64: uint8ArrayToBase64(att.data),
          })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `SMTP server error (${res.status})`);
      }
      return json.messageId || `smtp_${Date.now()}`;
    }

    const token = gmailState.accessToken;
    if (!token) {
      throw new Error('Gmail session expired or not connected. Click "Sign in with Google" to reconnect.');
    }

    const rawMimeBytes = buildRfc2822MultipartMime({
      to: params.to,
      subject: params.subject,
      htmlBody: params.htmlBody,
      attachments: params.attachments,
    });
    const result = await sendMimeViaGmailApi({ accessToken: token, rawMimeBytes });
    return result.id || `gmail_${Date.now()}`;
  }

  async function runBundleSyncBatch(
    queue: ClientMonthBundle[],
    onlyUnsynced: boolean,
    activeChannel: 'gmail_oauth' | 'smtp',
    options?: { isAuto?: boolean }
  ) {
    if (syncLockRef.current || queue.length === 0) return;
    syncLockRef.current = true;

    const to = sanitizeEmailHeader(recipientDraft || settings.recipientEmail || 'itzjustahmed@gmail.com');
    pauseRef.current = false;
    cancelRef.current = false;

    setBatchState({
      active: true,
      paused: false,
      currentLabel: options?.isAuto ? 'Auto-Sync starting...' : 'Initializing archive packager...',
      completedBundles: 0,
      totalBundles: queue.length,
      emailsSent: 0,
      errors: [],
    });

    let completedBundles = 0;
    let emailsSent = 0;
    const errors: string[] = [];
    let authFailed = false;

    try {
      for (const bundle of queue) {
        if (cancelRef.current) break;

        while (pauseRef.current && !cancelRef.current) {
          await new Promise((r) => setTimeout(r, 300));
        }
        if (cancelRef.current) break;

        setBatchState((prev) => ({
          ...prev,
          currentLabel: `${bundle.clientName} (${bundle.monthKey})`,
        }));

        try {
          const built = await buildExactAttachmentsForBundle(bundle, {
            onlyUnsynced,
            onProgress: (detail) => setBatchState((prev) => ({ ...prev, currentLabel: detail })),
          });
          const hasRealDocs = built.invoiceCount > 0 || built.certificateCount > 0;
          if (!hasRealDocs) {
            completedBundles++;
            setBatchState((prev) => ({ ...prev, completedBundles }));
            continue;
          }

          const parts = splitAttachmentsIntoEmailParts(built.attachments);
          const syncedInvoices = onlyUnsynced
            ? bundle.invoices.filter(
                (inv) =>
                  inv.id &&
                  (bundle.pendingInvoiceIds.includes(inv.id) || bundle.updatedInvoiceIds.includes(inv.id))
              )
            : bundle.invoices;

          const syncedLogs = onlyUnsynced
            ? bundle.logs.filter((log) => log.id && bundle.pendingLogIds.includes(log.id))
            : bundle.logs;

          let lastMessageId = '';
          for (let p = 0; p < parts.length; p++) {
            if (cancelRef.current) break;
            const partSuffix = parts.length > 1 ? ` — Part ${p + 1}/${parts.length}` : '';
            const subject = `[Wingi Archive] ${bundle.clientName} — ${bundle.monthKey} (${built.invoiceCount} Inv, ${built.certificateCount} Cert, ${built.imageCount} Img)${partSuffix}`;
            const htmlBody = buildArchiveEmailHtml({
              clientName: bundle.clientName,
              clientUniqueCode: bundle.clientUniqueCode,
              monthKey: bundle.monthKey,
              partNumber: p + 1,
              totalParts: parts.length,
              invoices: syncedInvoices,
              logs: syncedLogs,
              partAttachments: parts[p],
            });

            lastMessageId = await dispatchSingleEmailPart({
              to,
              subject,
              htmlBody,
              attachments: parts[p],
              channel: activeChannel,
            });
            emailsSent++;
            setBatchState((prev) => ({ ...prev, emailsSent }));

            if (activeChannel === 'gmail_oauth') {
              await new Promise((r) => setTimeout(r, 350));
            }
          }

          const nowIso = new Date().toISOString();
          for (const inv of syncedInvoices) {
            if (!inv.id) continue;
            await setDoc(doc(db, 'email_archive_records', `inv_${inv.id}`), {
              recordId: `inv_${inv.id}`,
              recordType: 'invoice',
              clientId: bundle.clientId,
              clientName: bundle.clientName,
              monthKey: bundle.monthKey,
              stateHash: computeInvoiceStateHash(inv),
              recipientEmail: to,
              transport: activeChannel,
              messageId: lastMessageId,
              pdfCount: 1,
              imageCount: 0,
              archivedAt: nowIso,
              archivedBy: currentUser?.name || gmailState.email || 'Admin',
            });
          }

          for (const log of syncedLogs) {
            if (!log.id) continue;
            const imgCount = built.attachments.filter(
              (a) => a.category === 'photo' && a.sourceRecordId === `log_${log.id}`
            ).length;
            await setDoc(doc(db, 'email_archive_records', `log_${log.id}`), {
              recordId: `log_${log.id}`,
              recordType: 'service_log',
              clientId: bundle.clientId,
              clientName: bundle.clientName,
              monthKey: bundle.monthKey,
              stateHash: computeServiceLogStateHash(log),
              recipientEmail: to,
              transport: activeChannel,
              messageId: lastMessageId,
              pdfCount: 1,
              imageCount: imgCount,
              archivedAt: nowIso,
              archivedBy: currentUser?.name || gmailState.email || 'Admin',
            });
          }
        } catch (err: any) {
          const rawMsg = String(err?.message || 'Send failed');
          const msg = `${bundle.clientName} (${bundle.monthKey}): ${rawMsg}`;
          errors.push(msg);
          setBatchState((prev) => ({ ...prev, errors: [...prev.errors, msg] }));
          if (/401|expired|reconnect|unauthorized|invalid credentials/i.test(rawMsg)) {
            authFailed = true;
            break;
          }
        }

        completedBundles++;
        setBatchState((prev) => ({ ...prev, completedBundles }));
      }
    } finally {
      syncLockRef.current = false;
      setBatchState((prev) => ({
        ...prev,
        active: false,
        paused: false,
        currentLabel: cancelRef.current ? 'Stopped by user' : 'Archive sync finished',
      }));
    }

    if (authFailed) {
      setGmailAutoSyncEnabled(false);
      clearGmailAccessToken();
      setStatusBanner({
        type: 'error',
        text: 'Gmail session expired (~55 min limit). Auto-Sync paused — click "Sign in with Google" to reconnect.',
      });
      return;
    }

    if (cancelRef.current && options?.isAuto) {
      setGmailAutoSyncEnabled(false);
    }

    if (errors.length === 0) {
      setStatusBanner({
        type: 'success',
        text: cancelRef.current
          ? `Stopped cleanly after ${emailsSent} email(s). Completed bundles are saved.`
          : options?.isAuto
          ? `Auto-Sync complete: sent ${emailsSent} email(s) across ${completedBundles} bundle(s) to ${to}. Watching for new records.`
          : `Successfully sent ${emailsSent} email(s) across ${completedBundles} client-month bundle(s) to ${to}.`,
      });
    } else {
      autoRetryCooldownUntilRef.current = Date.now() + 20_000;
      setStatusBanner({
        type: 'error',
        text: `Sent ${emailsSent} email(s), with ${errors.length} error(s). Check batch error details below.`,
      });
    }
  }

  useEffect(() => {
    if (!gmailAutoSyncEnabled) return;
    if (!gmailState.connected || !gmailState.accessToken) return;
    if (batchState.active || syncLockRef.current) return;
    if (pendingBundlesList.length === 0) return;

    const waitMs = Math.max(1500, autoRetryCooldownUntilRef.current - Date.now());
    const timer = window.setTimeout(() => {
      if (!syncLockRef.current && gmailAutoSyncEnabled && gmailState.connected && gmailState.accessToken) {
        void runBundleSyncBatch(pendingBundlesList, true, 'gmail_oauth', { isAuto: true });
      }
    }, waitMs);

    return () => window.clearTimeout(timer);
  }, [gmailAutoSyncEnabled, gmailState.connected, gmailState.accessToken, batchState.active, pendingBundlesList]);

  const executeConfirmedDispatch = async () => {
    if (!confirmPayload) return;
    const payload = confirmPayload;
    setConfirmPayload(null);

    if (payload.kind === 'enable_auto_sync') {
      if (!gmailState.connected || !gmailState.accessToken) {
        setStatusBanner({
          type: 'error',
          text: 'Connect your Google Account first before enabling In-App Gmail Auto-Sync.',
        });
        return;
      }
      setPreferredChannel('gmail_oauth');
      autoRetryCooldownUntilRef.current = 0;
      setGmailAutoSyncEnabled(true);
      setStatusBanner({
        type: 'info',
        text:
          payload.pendingCount > 0
            ? `In-App Auto-Sync enabled — syncing ${payload.pendingCount} pending bundle(s) and watching for new records.`
            : 'In-App Auto-Sync enabled — watching for newly completed visits and invoices while this tab stays open.',
      });
      return;
    }

    const activeChannel =
      preferredChannel === 'smtp' && smtpStatus.smtpConfigured
        ? 'smtp'
        : gmailState.connected
        ? 'gmail_oauth'
        : smtpStatus.smtpConfigured
        ? 'smtp'
        : null;

    if (!activeChannel) {
      setStatusBanner({
        type: 'error',
        text: 'Please connect your Google Account (Gmail) or configure Server SMTP first.',
      });
      return;
    }

    const to = sanitizeEmailHeader(recipientDraft || settings.recipientEmail || 'itzjustahmed@gmail.com');

    // Case 1: Full System Disaster Recovery Snapshot Email
    if (payload.kind === 'snapshot') {
      setSnapshotBusy(true);
      setSnapshotProgressText('Collecting all database collections...');
      try {
        const snapshot = await exportFullSystemSnapshot({
          exportedBy: currentUser?.name || currentUser?.email || 'Admin',
          includeMedia: payload.includeMedia,
          onProgress: (label) => setSnapshotProgressText(label),
        });
        const jsonBytes = new TextEncoder().encode(JSON.stringify(snapshot, null, 2));
        const filename = `wingi_full_backup_${snapshot.exportedAt.slice(0, 10)}.json`;
        const parts = splitAttachmentsIntoEmailParts([
          {
            filename,
            mimeType: 'application/json',
            data: jsonBytes,
            category: 'recovery_json',
          },
        ]);

        if (parts.length > 1 || jsonBytes.byteLength > 20 * 1024 * 1024) {
          throw new Error(
            'Full snapshot with embedded photos exceeds Gmail attachment limits. Uncheck "Include embedded media" for email backup (all photos are already archived inside Client+Month emails), or use Direct Download for the full media snapshot.'
          );
        }

        setSnapshotProgressText(`Sending ${filename} (${formatMb(jsonBytes.byteLength)} MB) to ${to}...`);
        const msgId = await dispatchSingleEmailPart({
          to,
          subject: `[Wingi Disaster Recovery] Full Database Snapshot — ${snapshot.exportedAt.slice(0, 10)}`,
          htmlBody: `<div style="font-family:Arial,sans-serif;padding:16px;"><h2>Wingi Full Database Backup</h2><p>Exported by: <strong>${snapshot.exportedBy}</strong> on ${snapshot.exportedAt}</p><ul>${Object.entries(snapshot.counts)
            .map(([k, v]) => `<li><strong>${k}</strong>: ${v} records</li>`)
            .join('')}</ul><p>Upload the attached <code>.json</code> file inside Admin &rarr; Email Backup &amp; Recovery &rarr; Restore Database to rebuild the entire app.</p></div>`,
          attachments: parts[0],
          channel: activeChannel,
        });

        await setDoc(
          doc(db, 'email_archive_settings', 'default'),
          {
            recipientEmail: to,
            lastFullSnapshotAt: snapshot.exportedAt,
            lastFullSnapshotBy: currentUser?.name || 'Admin',
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        );
        await setDoc(doc(db, 'email_archive_records', `snap_${snapshot.exportedAt.slice(0, 10)}`), {
          recordId: `snap_${snapshot.exportedAt.slice(0, 10)}`,
          recordType: 'full_snapshot',
          monthKey: snapshot.exportedAt.slice(0, 7),
          stateHash: snapshot.exportedAt,
          recipientEmail: to,
          transport: activeChannel,
          messageId: msgId,
          pdfCount: 0,
          imageCount: 0,
          archivedAt: new Date().toISOString(),
          archivedBy: currentUser?.name || 'Admin',
        });

        setStatusBanner({
          type: 'success',
          text: `Full database snapshot emailed to ${to} (${formatMb(jsonBytes.byteLength)} MB).`,
        });
      } catch (err: any) {
        setStatusBanner({ type: 'error', text: err?.message || 'Failed sending database snapshot email.' });
      } finally {
        setSnapshotBusy(false);
        setSnapshotProgressText('');
      }
      return;
    }

    // Case 2: Client+Month Backfill or Single Bundle Sync
    await runBundleSyncBatch(payload.bundles, payload.onlyUnsynced, activeChannel);
  };

  const handleDownloadSnapshotDirect = async () => {
    setSnapshotBusy(true);
    setSnapshotProgressText('Preparing full database JSON export...');
    try {
      const snapshot = await exportFullSystemSnapshot({
        exportedBy: currentUser?.name || currentUser?.email || 'Admin',
        includeMedia: snapshotIncludeMedia,
        onProgress: (label) => setSnapshotProgressText(label),
      });
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wingi_full_backup_${snapshot.exportedAt.slice(0, 10)}${snapshotIncludeMedia ? '_full_media' : ''}.json`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 2000);

      await setDoc(
        doc(db, 'email_archive_settings', 'default'),
        {
          recipientEmail: recipientDraft || settings.recipientEmail || 'itzjustahmed@gmail.com',
          lastFullSnapshotAt: snapshot.exportedAt,
          lastFullSnapshotBy: currentUser?.name || 'Admin',
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      setStatusBanner({
        type: 'success',
        text: `Full backup downloaded (${formatMb(blob.size)} MB across ${Object.keys(snapshot.counts).length} collections).`,
      });
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err?.message || 'Snapshot export failed.' });
    } finally {
      setSnapshotBusy(false);
      setSnapshotProgressText('');
    }
  };

  const handleUploadRestoreJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoreParseError(null);
    setRestoreParsed(null);
    setRestoreResultText(null);
    try {
      const text = await file.text();
      const parsed = parseRecoveryJsonPayload(text);
      setRestoreParsed(parsed);
    } catch (err: any) {
      setRestoreParseError(err?.message || 'Could not parse uploaded JSON file.');
    }
  };

  const handleExecuteRestore = async () => {
    if (!restoreParsed || !restorePasscode.trim()) return;
    setRestoreBusy(true);
    setRestoreResultText(null);
    setRestoreParseError(null);
    try {
      const res = await executeDatabaseRestore({
        payload: restoreParsed,
        mode: restoreMode,
        passwordInput: restorePasscode,
        actingUser: currentUser || {},
        onProgress: (txt) => setRestoreProgressText(txt),
      });
      setRestorePasscode('');
      setRestoreResultText(
        `Restore complete: ${res.restoredCount} restored, ${res.skippedExistingCount} existing kept, ${res.failedCount} failed.`
      );
    } catch (err: any) {
      setRestoreParseError(err?.message || 'Restore failed.');
    } finally {
      setRestoreBusy(false);
      setRestoreProgressText('');
    }
  };

  const activeChannelReady =
    (preferredChannel === 'gmail_oauth' && gmailState.connected) ||
    (preferredChannel === 'smtp' && smtpStatus.smtpConfigured) ||
    gmailState.connected ||
    smtpStatus.smtpConfigured;

  return (
    <div className="space-y-4">
      {/* 1. Channel Connection & Configuration Strip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              <Mail className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>{isAr ? 'النسخ الاحتياطي التلقائي للبريد الإلكتروني واستعادة النظام' : 'Email Archive Vault & Disaster Recovery'}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isAr
                ? 'حفظ جميع الفواتير (PDF) وشهادات الامتثال (PDF) وصور الخدمة (JPG/PNG) وملفات استعادة JSON في بريدك الشخصي مجمعة حسب العميل والشهر.'
                : 'Archives all Tax Invoices (.pdf), Compliance Certificates (.pdf), Service Photos (.jpg/.png), and JSON recovery manifests to your personal email grouped per client by month.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowDrModal(true);
                setDrTab('snapshot');
              }}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold flex items-center gap-2 transition cursor-pointer whitespace-nowrap"
            >
              <Database className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{isAr ? 'نسخ احتياطي / استعادة قاعدة البيانات' : 'DB Snapshot & Restore'}</span>
            </button>

            {archivedBundlesList.length > 0 && (
              <button
                type="button"
                disabled={batchState.active || !activeChannelReady}
                onClick={() =>
                  setConfirmPayload({
                    kind: 'bundles',
                    title: `Resend All Archived Bundles (${archivedBundlesList.length}) with Official Layouts`,
                    bundles: archivedBundlesList,
                    onlyUnsynced: false,
                  })
                }
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed text-slate-800 dark:text-slate-100 text-xs font-bold flex items-center gap-2 transition cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>{isAr ? `إعادة إرسال المؤرشف (${archivedBundlesList.length})` : `Resend Archived (${archivedBundlesList.length})`}</span>
              </button>
            )}

            <button
              type="button"
              disabled={batchState.active || pendingBundlesList.length === 0 || !activeChannelReady}
              onClick={() =>
                setConfirmPayload({
                  kind: 'bundles',
                  title: `Sync All Pending Client-Month Bundles (${pendingBundlesList.length})`,
                  bundles: pendingBundlesList,
                  onlyUnsynced: true,
                })
              }
              className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-extrabold uppercase tracking-wider flex items-center gap-2 transition cursor-pointer whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5 shrink-0" />
              <span>
                {isAr
                  ? `مزامنة المعلق (${pendingBundlesList.length})`
                  : `Sync All Pending (${pendingBundlesList.length})`}
              </span>
            </button>
          </div>
        </div>

        {/* Configuration Controls Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Column A: Personal Recipient Email */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {isAr ? 'البريد الشخصي المستلم للأرشيف' : 'Personal Archive Recipient Email'}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="email"
                value={recipientDraft}
                onChange={(e) => setRecipientDraft(e.target.value)}
                placeholder="itzjustahmed@gmail.com"
                className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => handleSaveSettings()}
                className="px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer whitespace-nowrap"
              >
                {savingSettings ? '...' : isAr ? 'حفظ' : 'Save'}
              </button>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {settings.lastFullSnapshotAt
                ? `Last DB snapshot: ${settings.lastFullSnapshotAt.slice(0, 16).replace('T', ' ')}`
                : 'No full DB snapshot recorded yet'}
            </div>
          </div>

          {/* Column B: In-App Gmail OAuth Connection + Auto-Sync While Open */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                In-App Gmail Sync
              </span>
              {gmailState.connected ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Connected
                </span>
              ) : (
                <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">Not Connected</span>
              )}
            </div>

            {gmailState.connected ? (
              <div className="space-y-2.5 pt-0.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{gmailState.email}</div>
                    <button
                      type="button"
                      onClick={() => setPreferredChannel('gmail_oauth')}
                      className={`mt-0.5 text-[11px] font-bold cursor-pointer ${
                        preferredChannel === 'gmail_oauth'
                          ? 'text-indigo-600 dark:text-indigo-400 underline'
                          : 'text-slate-500 hover:text-slate-700'
                      }`}
                    >
                      {preferredChannel === 'gmail_oauth' ? 'Active Delivery Channel' : 'Use Gmail for Batch Sync'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={clearGmailAccessToken}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Disconnect
                  </button>
                </div>

                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      {gmailAutoSyncEnabled ? (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                          {batchState.active ? <WingiInlineLoader className="w-4 h-4" /> : <RefreshCw className="w-3 h-3" />}
                          Auto-Sync Armed (While Tab Open)
                        </span>
                      ) : (
                        <span>Auto-Sync While Tab Open</span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                      {gmailAutoSyncEnabled
                        ? 'Watches & sends pending/new visits & invoices (~55m session)'
                        : 'Automatically sends pending & new records while open'}
                    </div>
                  </div>
                  {gmailAutoSyncEnabled ? (
                    <button
                      type="button"
                      onClick={() => setGmailAutoSyncEnabled(false)}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[11px] font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-100 cursor-pointer shrink-0"
                    >
                      Turn Off
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={batchState.active}
                      onClick={() =>
                        setConfirmPayload({
                          kind: 'enable_auto_sync',
                          title: 'Enable Automatic Gmail Sync While Open',
                          pendingCount: pendingBundlesList.length,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 disabled:opacity-45 text-white text-[11px] font-bold cursor-pointer shrink-0"
                    >
                      Enable Auto
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={isConnectingGmail}
                  onClick={handleConnectGmail}
                  className="w-full flex items-center justify-center gap-2.5 px-3.5 py-2 rounded-lg bg-white hover:bg-slate-50 border border-[#747775] text-[#1f1f1f] text-xs font-semibold shadow-2xs transition cursor-pointer"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  </svg>
                  <span>{isConnectingGmail ? 'Connecting...' : 'Sign in with Google'}</span>
                </button>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  Connect Gmail to enable one-click sync &amp; Auto-Sync While Open.
                </div>
              </div>
            )}
          </div>

          {/* Column C: Optional 24/7 Server SMTP Status */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5" /> Server SMTP (24/7 Auto)
              </span>
              {smtpStatus.smtpConfigured ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Active
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowSmtpGuide((v) => !v)}
                  className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  {showSmtpGuide ? 'Hide Setup' : '24/7 Setup Info'}
                </button>
              )}
            </div>

            {smtpStatus.smtpConfigured ? (
              <div className="space-y-1.5 text-[11px]">
                <div className="font-mono text-slate-600 dark:text-slate-300">
                  Sender: {smtpStatus.fromEmailMasked} ({smtpStatus.smtpHost})
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-200 font-semibold">
                    <input
                      type="checkbox"
                      checked={settings.autoArchiveSmtpInvoices}
                      onChange={(e) => handleSaveSettings({ autoArchiveSmtpInvoices: e.target.checked })}
                      className="rounded border-slate-300"
                    />
                    Auto-send Invoices
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-200 font-semibold">
                    <input
                      type="checkbox"
                      checked={settings.autoArchiveSmtpNewVisits}
                      onChange={(e) => handleSaveSettings({ autoArchiveSmtpNewVisits: e.target.checked })}
                      className="rounded border-slate-300"
                    />
                    Auto-send Visits
                  </label>
                </div>
              </div>
            ) : (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {showSmtpGuide ? (
                  <span>
                    For 24/7 background auto-sync even when your browser is closed, add{' '}
                    <code className="font-mono text-slate-700 dark:text-slate-200">SMTP_USER</code> and a Google App Password in{' '}
                    <code className="font-mono text-slate-700 dark:text-slate-200">SMTP_PASS</code> inside Server Secrets.
                  </span>
                ) : (
                  <span>
                    Not configured. Use <strong>Enable Auto</strong> on Gmail Sync for live auto-sync while open, or configure Server SMTP for 24/7 closed-browser sync.
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Status Feedback Banner */}
        {statusBanner && (
          <div
            className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
              statusBanner.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                : statusBanner.type === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
                : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            <span>{statusBanner.text}</span>
            <button type="button" onClick={() => setStatusBanner(null)} className="cursor-pointer opacity-70 hover:opacity-100">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Active Batch Progress Strip */}
        {(batchState.active || batchState.errors.length > 0) && (
          <div className="p-3.5 rounded-xl bg-slate-900 text-white space-y-2.5 border border-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold">
                {batchState.active && <WingiInlineLoader className="w-5 h-5" />}
                <span>{batchState.currentLabel}</span>
              </div>
              <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                <span>
                  {batchState.completedBundles} / {batchState.totalBundles} Bundles &bull; {batchState.emailsSent} Email(s) Sent
                </span>
                {batchState.active && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        pauseRef.current = !pauseRef.current;
                        setBatchState((prev) => ({ ...prev, paused: pauseRef.current }));
                      }}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      {batchState.paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                      {batchState.paused ? 'Resume' : 'Pause'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        cancelRef.current = true;
                      }}
                      className="px-2 py-1 rounded bg-rose-700 hover:bg-rose-600 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Square className="w-3 h-3" /> Stop
                    </button>
                  </>
                )}
              </div>
            </div>
            {batchState.totalBundles > 0 && (
              <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{
                    width: `${Math.min(100, Math.round((batchState.completedBundles / batchState.totalBundles) * 100))}%`,
                  }}
                />
              </div>
            )}
            {batchState.errors.length > 0 && (
              <div className="text-[11px] text-rose-300 space-y-0.5 max-h-24 overflow-y-auto font-mono">
                {batchState.errors.map((err, i) => (
                  <div key={i}>&bull; {err}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. Summary Metrics Strip (Single-Elevation Tabular Grid) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Total / Pending Invoices (.pdf)
          </div>
          <div className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
            {summaryStats.totalInvoices}{' '}
            <span className="text-xs font-bold text-amber-600 dark:text-amber-400">
              ({summaryStats.pendingInvoices} pending)
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Total / Pending Certificates (.pdf)
          </div>
          <div className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
            {summaryStats.totalCerts}{' '}
            <span className="text-xs font-bold text-amber-600 dark:text-amber-400">
              ({summaryStats.pendingCerts} pending)
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Deduplicated Service Photos
          </div>
          <div className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
            {summaryStats.totalPhotos}{' '}
            <span className="text-xs font-semibold text-slate-400">JPG / PNG</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Pending Payload Size
          </div>
          <div className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
            {formatMb(summaryStats.pendingBytes)} MB{' '}
            <span className="text-xs font-semibold text-slate-400">across {summaryStats.pendingBundles} bundles</span>
          </div>
        </div>
      </div>

      {/* 3. Filter Bar + Client-by-Month Ledger Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search client name, ID, code..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 font-mono"
              >
                <option value="all">All Months</option>
                {distinctMonths.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                <option value="all">All Statuses</option>
                <option value="pending">Pending / Needs Update</option>
                <option value="has_invoices">Contains Invoices</option>
                <option value="archived">Archived Only</option>
              </select>
            </div>
          </div>

          <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Showing {filteredBundles.length} of {allBundles.length} client-month bundles
          </div>
        </div>

        {filteredBundles.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Archive className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
            <div className="text-sm font-bold text-slate-700 dark:text-slate-300">
              No client-month bundles match your current filters
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Completed visits and client billing invoices will appear here automatically grouped by client and month.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3 w-8"></th>
                  <th className="py-2.5 px-3">Client / Facility</th>
                  <th className="py-2.5 px-3">Month</th>
                  <th className="py-2.5 px-3 text-right">Invoices (.pdf)</th>
                  <th className="py-2.5 px-3 text-right">Billed (AED)</th>
                  <th className="py-2.5 px-3 text-right">Certificates (.pdf)</th>
                  <th className="py-2.5 px-3 text-right">Photos</th>
                  <th className="py-2.5 px-3 text-right">Size</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {filteredBundles.map((bundle) => {
                  const isExpanded = Boolean(expandedKeys[bundle.groupKey]);
                  const hasPending = bundle.syncStatus !== 'archived';
                  return (
                    <React.Fragment key={bundle.groupKey}>
                      <tr className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedKeys((prev) => ({
                                ...prev,
                                [bundle.groupKey]: !prev[bundle.groupKey],
                              }))
                            }
                            className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer text-slate-500"
                          >
                            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                          </button>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <span>{bundle.clientName}</span>
                            {bundle.clientUniqueCode && (
                              <span className="font-mono text-[10px] text-slate-500">#{bundle.clientUniqueCode}</span>
                            )}
                            {bundle.isUnregisteredGroup && (
                              <span className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400">
                                Ad-Hoc
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                          {bundle.monthKey}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                          {bundle.invoices.length}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {bundle.totalBilledAed.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {bundle.logs.length}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {bundle.imageCount}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {formatMb(bundle.estimatedBytes)} MB
                        </td>
                        <td className="py-2.5 px-3">
                          {bundle.syncStatus === 'archived' && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Archived
                            </span>
                          )}
                          {bundle.syncStatus === 'needs_update' && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-600 dark:text-amber-400">
                              <Clock className="w-3.5 h-3.5" /> Invoice Updated
                            </span>
                          )}
                          {bundle.syncStatus === 'partial' && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-600 dark:text-amber-400">
                              <Clock className="w-3.5 h-3.5" /> Partial
                            </span>
                          )}
                          {bundle.syncStatus === 'pending' && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-600 dark:text-amber-400">
                              <Clock className="w-3.5 h-3.5" /> Pending
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            disabled={batchState.active || !activeChannelReady}
                            onClick={() =>
                              setConfirmPayload({
                                kind: 'bundles',
                                title: `${hasPending ? 'Sync' : 'Resend Full'} Archive: ${bundle.clientName} (${bundle.monthKey})`,
                                bundles: [bundle],
                                onlyUnsynced: hasPending,
                              })
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer disabled:opacity-40 whitespace-nowrap ${
                              hasPending
                                ? 'bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 text-white'
                                : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {bundle.syncStatus === 'needs_update'
                              ? 'Update PDF'
                              : hasPending
                              ? 'Send Bundle'
                              : 'Resend All'}
                          </button>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50 dark:bg-slate-950/70">
                          <td colSpan={10} className="p-3.5 border-b border-slate-200 dark:border-slate-800">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                              <div className="space-y-1.5">
                                <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                  <FileText className="w-3.5 h-3.5 text-indigo-500" />
                                  Tax Invoices ({bundle.invoices.length})
                                </div>
                                {bundle.invoices.length === 0 ? (
                                  <div className="text-[11px] text-slate-400">No invoices logged in this month.</div>
                                ) : (
                                  <div className="space-y-1">
                                    {bundle.invoices.map((inv) => {
                                      const isUpd = inv.id && bundle.updatedInvoiceIds.includes(inv.id);
                                      const isPend = inv.id && bundle.pendingInvoiceIds.includes(inv.id);
                                      return (
                                        <div
                                          key={inv.id}
                                          className="flex items-center justify-between px-2.5 py-1.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-[11px]"
                                        >
                                          <span>
                                            WNG-{formatInvoiceRef(inv)} &bull; AED {(Number(inv.amountDue) || 0).toFixed(2)} &bull;{' '}
                                            <strong className={inv.status === 'paid' ? 'text-emerald-600' : 'text-amber-600'}>
                                              {String(inv.status).toUpperCase()}
                                            </strong>
                                          </span>
                                          <span className={isUpd || isPend ? 'text-amber-600 font-bold' : 'text-emerald-600 font-bold'}>
                                            {isUpd ? 'Needs Paid Update' : isPend ? 'Pending' : 'Archived'}
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>

                              <div className="space-y-1.5">
                                <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                  <FileCheck2 className="w-3.5 h-3.5 text-emerald-500" />
                                  Compliance Certificates & Photos ({bundle.logs.length} visits)
                                </div>
                                {bundle.logs.length === 0 ? (
                                  <div className="text-[11px] text-slate-400">No completed visits in this month.</div>
                                ) : (
                                  <div className="space-y-1">
                                    {bundle.logs.map((log) => {
                                      const isPend = log.id && bundle.pendingLogIds.includes(log.id);
                                      return (
                                        <div
                                          key={log.id}
                                          className="flex items-center justify-between px-2.5 py-1.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-[11px]"
                                        >
                                          <span>
                                            {getEffectiveServiceLogDate(log)} ({log.timeIn || '09:00'}-{log.timeOut || '09:45'})
                                          </span>
                                          <span className={isPend ? 'text-amber-600 font-bold' : 'text-emerald-600 font-bold'}>
                                            {isPend ? 'Pending' : 'Archived'}
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                                <div className="text-[11px] text-slate-500 flex items-center gap-1 pt-1">
                                  <FileJson className="w-3.5 h-3.5" /> Includes automatic recovery JSON manifest + split &gt;15.5MB safety
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 4. Explicit User Confirmation Modal Before Any Email Dispatch */}
      {confirmPayload && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {confirmPayload.kind === 'enable_auto_sync' ? 'Confirm Auto-Sync Activation' : 'Confirm Email Dispatch'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{confirmPayload.title}</p>
              </div>
              <button type="button" onClick={() => setConfirmPayload(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Recipient:</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {recipientDraft || settings.recipientEmail || 'itzjustahmed@gmail.com'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Delivery Channel:</span>
                <span className="font-bold text-indigo-600 dark:text-indigo-400">
                  {confirmPayload.kind === 'enable_auto_sync'
                    ? `Gmail API (${gmailState.email || 'Connected'})`
                    : preferredChannel === 'smtp' && smtpStatus.smtpConfigured
                    ? 'Server SMTP Relay'
                    : `Gmail API (${gmailState.email || 'Connected'})`}
                </span>
              </div>

              {confirmPayload.kind === 'bundles' ? (
                <>
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="text-slate-500">Client-Month Bundles:</span>
                    <span className="font-bold">{confirmPayload.bundles.length}</span>
                  </div>
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="text-slate-500">Tax Invoices (.pdf):</span>
                    <span className="font-bold">
                      {confirmPayload.bundles.reduce((s, b) => s + b.invoices.length, 0)}
                    </span>
                  </div>
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="text-slate-500">Compliance Certificates (.pdf):</span>
                    <span className="font-bold">
                      {confirmPayload.bundles.reduce((s, b) => s + b.logs.length, 0)}
                    </span>
                  </div>
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="text-slate-500">Service Photos (.jpg/.png):</span>
                    <span className="font-bold">
                      {confirmPayload.bundles.reduce((s, b) => s + b.imageCount, 0)}
                    </span>
                  </div>
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="text-slate-500">Recovery Manifests (.json):</span>
                    <span className="font-bold">{confirmPayload.bundles.length}</span>
                  </div>
                </>
              ) : confirmPayload.kind === 'enable_auto_sync' ? (
                <div className="space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                  <div>
                    <strong>{confirmPayload.pendingCount} pending bundle(s)</strong> will sync automatically right away, and any newly completed visits, invoices, or paid status updates will auto-email while this tab remains connected (~55 min Google session).
                  </div>
                </div>
              ) : (
                <div className="text-[11px] text-slate-600 dark:text-slate-300">
                  This will compile a full disaster-recovery JSON snapshot across all Wingi collections and email it to your archive inbox.
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmPayload(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeConfirmedDispatch}
                className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 text-white text-xs font-extrabold cursor-pointer flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />{' '}
                {confirmPayload.kind === 'enable_auto_sync' ? 'Confirm & Enable Auto-Sync' : 'Confirm & Send'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. Disaster Recovery Snapshot & Passcode-Protected Restore Modal */}
      {showDrModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Database className="w-4 h-4 text-emerald-600" />
                  Database Snapshot & Disaster Recovery
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Export a full JSON snapshot or rebuild lost Firestore records from any backup or monthly email manifest.
                </p>
              </div>
              <button type="button" onClick={() => setShowDrModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDrTab('snapshot')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  drTab === 'snapshot' ? 'bg-slate-900 dark:bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                1. Export Full Snapshot
              </button>
              <button
                type="button"
                onClick={() => setDrTab('restore')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  drTab === 'restore' ? 'bg-slate-900 dark:bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                2. Restore from Backup (.json)
              </button>
            </div>

            {drTab === 'snapshot' ? (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                  <div className="font-bold text-slate-800 dark:text-slate-200">
                    Collections Included (Clients, Invoices & History, Service Logs, Consumables, Schedules, Profiles)
                  </div>
                  <label className="flex items-start gap-2 cursor-pointer pt-1 text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={snapshotIncludeMedia}
                      onChange={(e) => setSnapshotIncludeMedia(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300"
                    />
                    <span>
                      <strong>Include embedded base64 photos & contract files</strong> (Recommended for Direct File Download. Leave unchecked for fast email snapshots since all photos are already archived inside your Client+Month emails).
                    </span>
                  </label>
                </div>

                {snapshotBusy && (
                  <div className="text-xs font-mono text-indigo-600 dark:text-indigo-400 flex items-center gap-2">
                    <WingiInlineLoader className="w-5 h-5" /> {snapshotProgressText}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={snapshotBusy}
                    onClick={handleDownloadSnapshotDirect}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Download .JSON File
                  </button>

                  <button
                    type="button"
                    disabled={snapshotBusy || !activeChannelReady}
                    onClick={() => {
                      setShowDrModal(false);
                      setConfirmPayload({
                        kind: 'snapshot',
                        title: `Email Full Database Snapshot (${snapshotIncludeMedia ? 'With Media' : 'Metadata Snapshot'})`,
                        includeMedia: snapshotIncludeMedia,
                      });
                    }}
                    className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" /> Email Snapshot to {recipientDraft || 'Personal Email'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-extrabold text-slate-900 dark:text-white">
                        Recover from This Device&apos;s Cached Records
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">
                        Scan IndexedDB / local browser storage on this device and upload preserved records to Cloud Firestore.
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isScanningLocalCache || restoreBusy}
                      onClick={async () => {
                        setIsScanningLocalCache(true);
                        try {
                          const bundle = await collectLocalDeviceCacheRecords({
                            clients,
                            serviceLogs,
                            billingRecords,
                          });
                          setLocalCacheCounts({
                            clients: bundle.clients.length,
                            service_logs: bundle.service_logs.length,
                            billing_records: bundle.billing_records.length,
                            off_days: bundle.off_days.length,
                          });
                        } finally {
                          setIsScanningLocalCache(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 font-bold text-slate-800 dark:text-slate-100 hover:bg-amber-100/60 cursor-pointer"
                    >
                      {isScanningLocalCache ? 'Scanning...' : 'Scan This Device Cache'}
                    </button>
                  </div>
                  {localCacheCounts && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-amber-200/80 dark:border-amber-800/60">
                      <span className="font-mono text-[11px] text-slate-800 dark:text-slate-200">
                        Found: {localCacheCounts.clients} clients &bull; {localCacheCounts.service_logs} visits &bull; {localCacheCounts.billing_records} invoices
                      </span>
                      <button
                        type="button"
                        disabled={restoreBusy || localCacheCounts.clients + localCacheCounts.service_logs + localCacheCounts.billing_records + localCacheCounts.off_days === 0}
                        onClick={async () => {
                          setRestoreBusy(true);
                          setRestoreParseError(null);
                          setRestoreResultText(null);
                          try {
                            const res = await uploadLocalDeviceCacheToCloud({
                              inMemoryState: { clients, serviceLogs, billingRecords },
                              mode: 'merge_missing',
                              onProgress: (label) => setRestoreProgressText(label),
                            });
                            setRestoreResultText(
                              `Uploaded ${res.uploadedCount} cached records to Cloud (${res.skippedExistingCount} already existed, ${res.failedCount} failed${res.sampleErrors[0] ? `: ${res.sampleErrors[0]}` : ''}).`
                            );
                          } catch (err: any) {
                            setRestoreParseError(err?.message || 'Failed uploading local cache.');
                          } finally {
                            setRestoreBusy(false);
                            setRestoreProgressText('');
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-45 text-white font-extrabold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" /> Upload Cached Records to Cloud
                      </button>
                    </div>
                  )}
                </div>

                <label className="block p-4 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-500 text-center cursor-pointer transition">
                  <Upload className="w-5 h-5 mx-auto text-slate-400 mb-1" />
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Select Full Snapshot (.json) or Monthly Email Recovery Manifest (.json)
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">All records are validated before writing to Firestore</div>
                  <input type="file" accept=".json,application/json" onChange={handleUploadRestoreJson} className="hidden" />
                </label>

                {restoreParseError && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0" /> {restoreParseError}
                  </div>
                )}

                {restoreResultText && (
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 shrink-0" /> {restoreResultText}
                  </div>
                )}

                {restoreParsed && (
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                    <div className="flex items-center justify-between font-bold">
                      <span>{restoreParsed.label}</span>
                      <span className="font-mono tabular-nums">{restoreParsed.totalRecords} total records</span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 font-mono text-[11px]">
                      {Object.entries(restoreParsed.countsByCollection).map(([col, cnt]) => (
                        <div key={col} className="px-2 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex justify-between">
                          <span className="truncate text-slate-500">{col}</span>
                          <span className="font-bold text-slate-900 dark:text-white">{cnt}</span>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-1.5 pt-1">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          checked={restoreMode === 'merge_missing'}
                          onChange={() => setRestoreMode('merge_missing')}
                        />
                        <span>
                          <strong>Merge Missing Only (Recommended):</strong> Restores deleted/lost records without overwriting newer live records.
                        </span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          checked={restoreMode === 'upsert_all'}
                          onChange={() => setRestoreMode('upsert_all')}
                        />
                        <span>
                          <strong>Full Upsert Restore:</strong> Overwrites matching record IDs with the backup copy.
                        </span>
                      </label>
                    </div>

                    <div className="pt-1 space-y-1.5">
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                        <Lock className="w-3 h-3" /> Account Password / Passcode Verification Required
                      </label>
                      <input
                        type="password"
                        value={restorePasscode}
                        onChange={(e) => setRestorePasscode(e.target.value)}
                        placeholder="Enter your staff password or PIN..."
                        className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs"
                      />
                    </div>

                    {restoreBusy && (
                      <div className="text-xs font-mono text-indigo-600 dark:text-indigo-400 flex items-center gap-2">
                        <WingiInlineLoader className="w-5 h-5" /> {restoreProgressText}
                      </div>
                    )}

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={restoreBusy || !restorePasscode.trim()}
                        onClick={handleExecuteRestore}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Restore {restoreParsed.totalRecords} Records
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
