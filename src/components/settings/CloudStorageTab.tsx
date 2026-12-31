import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Cloud,
  HardDrive,
  Upload,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Download,
  Save,
  Smartphone,
  Film,
  Image as ImageIcon,
  FolderArchive,
  X,
  Loader2,
  LogIn,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  deleteMyR2Object,
  fetchMyR2Storage,
  getSignedR2ReadUrl,
  loadR2AccountBackup,
  R2ClientObject,
  R2MyStorageResponse,
  R2UploadProgress,
  saveR2AccountBackup,
  uploadFileToR2WithProgress,
} from '../../services/r2ClientService';
import {
  applyAccountPreferencesSnapshot,
  buildAccountPreferencesSnapshot,
  clearSafeDeviceCaches,
  DeviceStorageReport,
  formatStorageBytes,
  getLowLoadMode,
  measureDeviceStorage,
  setLowLoadMode,
} from '../../services/deviceStorageManager';
import { LocalVideoVaultPanel } from '../LocalVideoVaultPanel';

interface CloudStorageTabProps {
  onOpenAuth?: () => void;
  onNotify?: (message: string) => void;
  onPreferencesRestored?: () => void;
}

export const CloudStorageTab: React.FC<CloudStorageTabProps> = ({
  onOpenAuth,
  onNotify,
  onPreferencesRestored,
}) => {
  const { currentUser } = useAuth();
  const [r2Data, setR2Data] = useState<R2MyStorageResponse | null>(null);
  const [r2Loading, setR2Loading] = useState(false);
  const [r2Error, setR2Error] = useState<string | null>(null);

  const [deviceReport, setDeviceReport] = useState<DeviceStorageReport | null>(null);
  const [lowLoad, setLowLoad] = useState<boolean>(() => getLowLoadMode());
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheMessage, setCacheMessage] = useState<string | null>(null);

  const [uploadProgress, setUploadProgress] = useState<R2UploadProgress | null>(null);
  const [uploadingFileName, setUploadingFileName] = useState<string | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  const [backupBusy, setBackupBusy] = useState<'save' | 'restore' | null>(null);
  const [actionMsg, setActionMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const refreshDeviceStorage = useCallback(async () => {
    const report = await measureDeviceStorage();
    setDeviceReport(report);
  }, []);

  const refreshR2Storage = useCallback(async () => {
    if (!currentUser) {
      setR2Data(null);
      setR2Error(null);
      return;
    }
    setR2Loading(true);
    setR2Error(null);
    try {
      const data = await fetchMyR2Storage();
      setR2Data(data);
    } catch (err: any) {
      setR2Error(err?.message || 'Unable to load Cloudflare R2 storage details.');
    } finally {
      setR2Loading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    void refreshDeviceStorage();
    void refreshR2Storage();
  }, [refreshDeviceStorage, refreshR2Storage]);

  useEffect(() => {
    return () => {
      uploadAbortRef.current?.abort();
    };
  }, []);

  const handleToggleLowLoad = () => {
    const next = !lowLoad;
    setLowLoad(next);
    setLowLoadMode(next);
    onNotify?.(next ? 'Low-load phone mode enabled' : 'Low-load phone mode disabled');
    void refreshDeviceStorage();
  };

  const handleClearCache = async () => {
    setClearingCache(true);
    setCacheMessage(null);
    try {
      const result = await clearSafeDeviceCaches();
      setCacheMessage(
        `Freed ${result.removedImageCaches} cached images and ${result.removedLocalKeys} temporary cache entries. Your cloud videos and account data are untouched.`
      );
      onNotify?.('Device cache cleared safely');
      await refreshDeviceStorage();
    } finally {
      setClearingCache(false);
    }
  };

  const handleDirectUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !currentUser) return;

    const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.name);
    const isImage = file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif)$/i.test(file.name);
    if (!isVideo && !isImage) {
      setActionMsg({
        kind: 'err',
        text: 'Select a JPG, PNG, WebP, GIF image or MP4, MOV, WebM video file.',
      });
      return;
    }

    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setActionMsg(null);
    setUploadingFileName(file.name);
    setUploadProgress({
      pct: 0,
      bytesTransferred: 0,
      totalBytes: file.size,
      mode: file.size > 32 * 1024 * 1024 ? 'multipart' : 'single',
    });

    try {
      const result = await uploadFileToR2WithProgress({
        file,
        folder: isVideo ? 'videos' : 'thumbnails',
        signal: controller.signal,
        onProgress: (p) => setUploadProgress(p),
      });
      setActionMsg({
        kind: 'ok',
        text: `Saved "${file.name}" (${formatStorageBytes(result.sizeBytes)}) directly to your Cloudflare R2 account vault.`,
      });
      onNotify?.('Uploaded to Cloudflare R2');
      await refreshR2Storage();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setActionMsg({ kind: 'err', text: 'Upload canceled and incomplete chunks cleaned up.' });
      } else {
        setActionMsg({
          kind: 'err',
          text: err?.message || 'Upload to Cloudflare R2 failed.',
        });
      }
    } finally {
      uploadAbortRef.current = null;
      setUploadingFileName(null);
      setUploadProgress(null);
    }
  };

  const handleOpenObject = async (obj: R2ClientObject) => {
    setBusyKey(obj.key);
    setActionMsg(null);
    try {
      const targetUrl = obj.publicUrl || (await getSignedR2ReadUrl(obj.key));
      if (!/^https:\/\//i.test(targetUrl)) {
        throw new Error('Blocked unsafe URL.');
      }
      const anchor = document.createElement('a');
      anchor.href = targetUrl;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } catch (err: any) {
      setActionMsg({ kind: 'err', text: err?.message || 'Could not open cloud file.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteObject = async (key: string) => {
    setBusyKey(key);
    setActionMsg(null);
    try {
      await deleteMyR2Object(key);
      setConfirmDeleteKey(null);
      setActionMsg({ kind: 'ok', text: 'File removed from your Cloudflare R2 vault.' });
      onNotify?.('Cloud file deleted');
      await refreshR2Storage();
    } catch (err: any) {
      setActionMsg({ kind: 'err', text: err?.message || 'Could not delete cloud file.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveBackup = async () => {
    if (!currentUser) return;
    setBackupBusy('save');
    setActionMsg(null);
    try {
      const prefs = buildAccountPreferencesSnapshot();
      const res = await saveR2AccountBackup(prefs);
      setActionMsg({
        kind: 'ok',
        text: `Backed up ${Object.keys(prefs).length} app preferences (${formatStorageBytes(res.sizeBytes)}) to your Gmail vault on Cloudflare R2.`,
      });
      onNotify?.('Cloud backup saved');
      await refreshR2Storage();
    } catch (err: any) {
      setActionMsg({ kind: 'err', text: err?.message || 'Could not save account backup.' });
    } finally {
      setBackupBusy(null);
    }
  };

  const handleRestoreBackup = async () => {
    if (!currentUser) return;
    setBackupBusy('restore');
    setActionMsg(null);
    try {
      const res = await loadR2AccountBackup();
      if (!res.exists || !res.backup) {
        setActionMsg({
          kind: 'err',
          text: 'No R2 backup found for this account yet. Tap Backup Settings first.',
        });
        return;
      }
      const applied = applyAccountPreferencesSnapshot(res.backup.preferences || {});
      setLowLoad(getLowLoadMode());
      setActionMsg({
        kind: 'ok',
        text: `Restored ${applied} preferences saved on ${new Date(res.backup.savedAt).toLocaleString()}.`,
      });
      onPreferencesRestored?.();
      onNotify?.('Account backup restored');
    } catch (err: any) {
      setActionMsg({ kind: 'err', text: err?.message || 'Could not restore backup.' });
    } finally {
      setBackupBusy(null);
    }
  };

  const devicePct =
    deviceReport?.usageBytes && deviceReport?.quotaBytes
      ? Math.min(100, Math.max(1, Math.round((deviceReport.usageBytes / deviceReport.quotaBytes) * 100)))
      : null;

  const r2Configured = Boolean(r2Data?.configured);

  return (
    <div className="space-y-4">
      {/* 0. On-Device Video Vault (No Server Needed — persists inside app via IndexedDB) */}
      <LocalVideoVaultPanel compact onNotify={onNotify} />

      {/* 1. Gmail Account Cloud Vault Summary */}
      <div className="p-4 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Cloud className="h-5 w-5 text-[#155EEF] dark:text-[#00CFE8] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-xs font-bold text-[var(--ink)]">Account Cloud Vault</div>
              <p className="text-[11px] text-[var(--ink-medium)] mt-0.5">
                {currentUser
                  ? `Signed in as ${currentUser.email || currentUser.uid}. Your profile, playlists, subscriptions, watch history, and uploaded video metadata sync automatically via Firestore whenever you log in on any phone.`
                  : 'Sign in with your Google/Gmail account so your videos, playlists, history, and settings stay linked to your account across devices.'}
              </p>
            </div>
          </div>
          {!currentUser && onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#155EEF] hover:bg-[#0F4ACC] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <LogIn className="h-3.5 w-3.5" />
              Sign In
            </button>
          )}
        </div>
        {currentUser && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
            <div className="px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]">
              <div className="font-semibold text-[var(--ink)]">App Data (Firestore)</div>
              <div className="text-[var(--ink-medium)]">Profile, playlists, history, follows &amp; chat metadata</div>
            </div>
            <div className="px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]">
              <div className="font-semibold text-[var(--ink)]">Media Files (Cloudflare R2)</div>
              <div className="text-[var(--ink-medium)] font-mono truncate">
                users/{currentUser.uid.slice(0, 12)}…/ (isolated)
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 2. Cloudflare R2 Personal Storage */}
      <div className="p-4 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
            <span className="text-xs font-bold text-[var(--ink)]">Cloudflare R2 Video Vault</span>
            {currentUser && (
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                  r2Configured
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                }`}
              >
                {r2Loading ? 'Checking...' : r2Configured ? 'Connected' : 'Setup Needed'}
              </span>
            )}
          </div>
          {currentUser && (
            <button
              type="button"
              onClick={() => void refreshR2Storage()}
              disabled={r2Loading}
              className="min-h-[32px] px-2.5 py-1 rounded-lg border border-[var(--ink-faint)] text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${r2Loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          )}
        </div>

        {!currentUser ? (
          <p className="text-[11px] text-[var(--ink-medium)]">
            Sign in with Gmail to view your personal Cloudflare R2 storage usage and upload videos straight to the cloud.
          </p>
        ) : r2Error ? (
          <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-[11px] text-rose-500">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{r2Error}</span>
          </div>
        ) : !r2Configured && !r2Loading ? (
          <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)] space-y-1.5 text-[11px] text-[var(--ink-medium)]">
            <div className="font-semibold text-[var(--ink)]">Server setup required to activate Cloudflare R2</div>
            <p>
              To keep keys safe, Cloudflare R2 credentials are never entered inside the app. Add{' '}
              <code className="font-mono text-[var(--ink)]">R2_ACCOUNT_ID</code>,{' '}
              <code className="font-mono text-[var(--ink)]">R2_ACCESS_KEY_ID</code>,{' '}
              <code className="font-mono text-[var(--ink)]">R2_SECRET_ACCESS_KEY</code>, and{' '}
              <code className="font-mono text-[var(--ink)]">R2_BUCKET_NAME</code> (plus optional{' '}
              <code className="font-mono text-[var(--ink)]">R2_PUBLIC_BASE_URL</code>) in your server environment. See{' '}
              <code className="font-mono text-[var(--ink)]">docs/CLOUDFLARE_R2_SETUP.md</code> for the exact CORS policy.
            </p>
          </div>
        ) : r2Data ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]">
                <div className="text-[var(--ink-medium)]">Total Cloud Used</div>
                <div className="text-sm font-bold text-[var(--ink)] mt-0.5">
                  {formatStorageBytes(r2Data.totalBytes)}
                </div>
                <div className="text-[10px] text-[var(--ink-medium)]">{r2Data.totalFiles} files</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]">
                <div className="flex items-center gap-1 text-[var(--ink-medium)]">
                  <Film className="h-3 w-3" /> Videos
                </div>
                <div className="text-sm font-bold text-[var(--ink)] mt-0.5">
                  {formatStorageBytes(r2Data.breakdown.videos.bytes + r2Data.breakdown.reels.bytes)}
                </div>
                <div className="text-[10px] text-[var(--ink-medium)]">
                  {r2Data.breakdown.videos.files + r2Data.breakdown.reels.files} items
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]">
                <div className="flex items-center gap-1 text-[var(--ink-medium)]">
                  <ImageIcon className="h-3 w-3" /> Images
                </div>
                <div className="text-sm font-bold text-[var(--ink)] mt-0.5">
                  {formatStorageBytes(r2Data.breakdown.thumbnails.bytes + r2Data.breakdown.avatars.bytes)}
                </div>
                <div className="text-[10px] text-[var(--ink-medium)]">
                  {r2Data.breakdown.thumbnails.files + r2Data.breakdown.avatars.files} items
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]">
                <div className="flex items-center gap-1 text-[var(--ink-medium)]">
                  <FolderArchive className="h-3 w-3" /> Backup
                </div>
                <div className="text-sm font-bold text-[var(--ink)] mt-0.5">
                  {formatStorageBytes(r2Data.breakdown['app-backup'].bytes)}
                </div>
                <div className="text-[10px] text-[var(--ink-medium)]">
                  {r2Data.breakdown['app-backup'].files > 0 ? 'Saved' : 'None yet'}
                </div>
              </div>
            </div>

            {/* Direct Upload + Backup Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={videoInputRef}
                type="file"
                accept="video/mp4,video/quicktime,video/webm,video/x-m4v,image/jpeg,image/png,image/webp,image/gif"
                onChange={handleDirectUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={Boolean(uploadingFileName)}
                onClick={() => videoInputRef.current?.click()}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#155EEF] hover:bg-[#0F4ACC] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload Video / Image to R2
              </button>

              <button
                type="button"
                disabled={backupBusy !== null}
                onClick={handleSaveBackup}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] hover:bg-[var(--card-hover)] text-xs font-semibold text-[var(--ink)] flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {backupBusy === 'save' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                Backup Settings
              </button>

              <button
                type="button"
                disabled={backupBusy !== null}
                onClick={handleRestoreBackup}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] hover:bg-[var(--card-hover)] text-xs font-semibold text-[var(--ink)] flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {backupBusy === 'restore' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                Restore Settings
              </button>
            </div>

            {/* Active Upload Progress */}
            {uploadingFileName && uploadProgress && (
              <div className="p-3 rounded-xl bg-[var(--surface)] border border-[#155EEF]/30 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[var(--ink)] truncate">
                    Uploading {uploadingFileName}
                    {uploadProgress.mode === 'multipart' && uploadProgress.partNumber
                      ? ` · Part ${uploadProgress.partNumber}/${uploadProgress.totalParts}`
                      : ''}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-[11px] text-[#155EEF] dark:text-[#00CFE8]">
                      {uploadProgress.pct}%
                    </span>
                    <button
                      type="button"
                      onClick={() => uploadAbortRef.current?.abort()}
                      className="p-1 rounded-lg hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                      aria-label="Cancel upload"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[var(--ink-faint)] overflow-hidden">
                  <div
                    className="h-full bg-[#155EEF] transition-all duration-150"
                    style={{ width: `${uploadProgress.pct}%` }}
                  />
                </div>
                <div className="text-[10px] text-[var(--ink-medium)]">
                  {formatStorageBytes(uploadProgress.bytesTransferred)} / {formatStorageBytes(uploadProgress.totalBytes)} · Direct-to-R2 streaming (zero phone bloat)
                </div>
              </div>
            )}

            {/* User's R2 Files */}
            {r2Data.objects.length > 0 && (
              <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                {r2Data.objects.slice(0, 40).map((obj) => (
                  <div
                    key={obj.key}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)] text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[var(--ink)] truncate">{obj.fileName}</div>
                      <div className="text-[10px] text-[var(--ink-medium)]">
                        {obj.folder} · {formatStorageBytes(obj.sizeBytes)}
                        {obj.lastModified ? ` · ${new Date(obj.lastModified).toLocaleDateString()}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {obj.folder !== 'app-backup' && (
                        <button
                          type="button"
                          disabled={busyKey === obj.key}
                          onClick={() => void handleOpenObject(obj)}
                          className="h-7 w-7 flex items-center justify-center rounded-lg hover:bg-[var(--card-hover)] text-[var(--ink-medium)] hover:text-[var(--ink)] cursor-pointer"
                          aria-label={`Open ${obj.fileName}`}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {confirmDeleteKey === obj.key ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busyKey === obj.key}
                            onClick={() => void handleDeleteObject(obj.key)}
                            className="px-2 py-1 rounded-md bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                          >
                            {busyKey === obj.key ? '...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(null)}
                            className="px-1.5 py-1 rounded-md border border-[var(--ink-faint)] text-[10px] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteKey(obj.key)}
                          className="h-7 w-7 flex items-center justify-center rounded-lg hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                          aria-label={`Delete ${obj.fileName}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : null}

        {actionMsg && (
          <div
            className={`flex items-start gap-2 p-2.5 rounded-xl text-[11px] font-medium ${
              actionMsg.kind === 'ok'
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'bg-rose-500/10 text-rose-500'
            }`}
          >
            {actionMsg.kind === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{actionMsg.text}</span>
          </div>
        )}
      </div>

      {/* 3. Phone Storage Optimizer (Zero-Phone-Load) */}
      <div className="p-4 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
            <div>
              <div className="text-xs font-bold text-[var(--ink)]">Phone Storage Optimizer</div>
              <div className="text-[11px] text-[var(--ink-medium)]">
                Videos stream directly from the cloud — never stored permanently on your phone
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-[11px]">
          <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]">
            <div className="text-[var(--ink-medium)]">App Storage</div>
            <div className="font-bold text-[var(--ink)] mt-0.5">
              {deviceReport?.supportedEstimate ? formatStorageBytes(deviceReport.usageBytes) : 'Active'}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]">
            <div className="text-[var(--ink-medium)]">Local Data</div>
            <div className="font-bold text-[var(--ink)] mt-0.5">
              {formatStorageBytes(deviceReport?.localStorageBytes ?? 0)}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]">
            <div className="text-[var(--ink-medium)]">Cached Images</div>
            <div className="font-bold text-[var(--ink)] mt-0.5">
              {deviceReport?.imageCacheEntries ?? 0} files
            </div>
          </div>
        </div>

        {devicePct !== null && deviceReport?.quotaBytes && (
          <div className="space-y-1">
            <div className="h-1.5 w-full rounded-full bg-[var(--ink-faint)] overflow-hidden">
              <div className="h-full bg-[#155EEF]" style={{ width: `${devicePct}%` }} />
            </div>
            <div className="flex justify-between text-[10px] text-[var(--ink-medium)]">
              <span>{formatStorageBytes(deviceReport.usageBytes)} used by app</span>
              <span>{formatStorageBytes(deviceReport.quotaBytes)} browser quota</span>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 pt-1">
          <div>
            <div className="text-xs font-semibold text-[var(--ink)]">Low-Load Phone Mode</div>
            <div className="text-[11px] text-[var(--ink-medium)]">
              Auto-clears temporary caches on startup to keep RAM and storage light
            </div>
          </div>
          <button
            type="button"
            onClick={handleToggleLowLoad}
            aria-label="Toggle Low-Load Phone Mode"
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
              lowLoad ? 'bg-[#155EEF]' : 'bg-[var(--ink-faint)]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                lowLoad ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--ink-faint)]">
          <span className="text-[11px] text-[var(--ink-medium)]">
            Safe clear: keeps login session, theme, language &amp; all cloud videos intact.
          </span>
          <button
            type="button"
            disabled={clearingCache}
            onClick={() => void handleClearCache()}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] hover:bg-[var(--card-hover)] text-xs font-semibold text-[var(--ink)] flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
          >
            {clearingCache ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            Clear App Cache
          </button>
        </div>

        {cacheMessage && (
          <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-3 py-2 rounded-xl">
            {cacheMessage}
          </div>
        )}
      </div>
    </div>
  );
};
