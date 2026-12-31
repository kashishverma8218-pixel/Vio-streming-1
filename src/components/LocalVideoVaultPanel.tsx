import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play,
  Plus,
  Trash2,
  Download,
  Pencil,
  Check,
  X,
  HardDrive,
  ShieldCheck,
  Film,
  Loader2,
  AlertCircle,
  Minimize2,
  Share2,
  Link2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  deleteLocalVaultVideo,
  exportLocalVaultVideo,
  getLocalVaultStats,
  getLocalVaultVideoBlob,
  listLocalVaultVideos,
  LocalVaultStats,
  LocalVaultVideoMeta,
  renameLocalVaultVideo,
  saveVideoToLocalVault,
} from '../services/localVideoVault';
import { formatStorageBytes } from '../services/deviceStorageManager';
import { formatTime } from '../utils/formatTime';
import { FreeHostLinksTool, P2PVideoBeamTool, VideoCompressorTool } from './ZeroServerToolsPanel';

type StudioMode = 'vault' | 'compress' | 'p2p' | 'links';

interface LocalVideoVaultPanelProps {
  compact?: boolean;
  onNotify?: (message: string) => void;
}

export const LocalVideoVaultPanel: React.FC<LocalVideoVaultPanelProps> = ({
  compact = false,
  onNotify,
}) => {
  const { currentUser } = useAuth();
  const [studioMode, setStudioMode] = useState<StudioMode>('vault');
  const [items, setItems] = useState<LocalVaultVideoMeta[]>([]);
  const [stats, setStats] = useState<LocalVaultStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [playingMeta, setPlayingMeta] = useState<LocalVaultVideoMeta | null>(null);
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);
  const [loadingPlayback, setLoadingPlayback] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [list, st] = await Promise.all([listLocalVaultVideos(), getLocalVaultStats()]);
      setItems(list);
      setStats(st);
    } catch (err: any) {
      setNotice({ kind: 'err', text: err?.message || 'Could not load on-device video vault.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    return () => {
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }
    };
  }, []);

  const closePlayer = () => {
    setPlayingMeta(null);
    setPlayingUrl(null);
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setSaving(true);
    setNotice(null);
    try {
      const saved = await saveVideoToLocalVault(file, { ownerUid: currentUser?.uid });
      setNotice({
        kind: 'ok',
        text: `Saved "${saved.title}" (${formatStorageBytes(saved.sizeBytes)}) inside this app. It will stay here every time you reopen the app — no server needed.`,
      });
      onNotify?.('Saved inside app (offline vault)');
      await refresh();
    } catch (err: any) {
      setNotice({
        kind: 'err',
        text: err?.message || 'Could not save video into app storage.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handlePlay = async (meta: LocalVaultVideoMeta) => {
    setLoadingPlayback(true);
    setNotice(null);
    closePlayer();
    try {
      const blob = await getLocalVaultVideoBlob(meta.id);
      if (!blob) {
        setNotice({ kind: 'err', text: 'Video data is missing from device storage.' });
        return;
      }
      const url = URL.createObjectURL(blob);
      activeObjectUrlRef.current = url;
      setPlayingMeta(meta);
      setPlayingUrl(url);
    } catch (err: any) {
      setNotice({ kind: 'err', text: err?.message || 'Could not open video for playback.' });
    } finally {
      setLoadingPlayback(false);
    }
  };

  const handleExport = async (meta: LocalVaultVideoMeta) => {
    setNotice(null);
    try {
      const ok = await exportLocalVaultVideo(meta);
      if (!ok) {
        setNotice({ kind: 'err', text: 'Video file not found on this device.' });
      } else {
        onNotify?.('Exported video to device');
      }
    } catch (err: any) {
      setNotice({ kind: 'err', text: err?.message || 'Could not export video.' });
    }
  };

  const handleSaveRename = async (id: string) => {
    const clean = editTitle.trim();
    if (!clean) return;
    try {
      await renameLocalVaultVideo(id, clean);
      setEditingId(null);
      setEditTitle('');
      onNotify?.('Video renamed');
      await refresh();
    } catch (err: any) {
      setNotice({ kind: 'err', text: err?.message || 'Could not rename video.' });
    }
  };

  const handleDelete = async (id: string) => {
    try {
      if (playingMeta?.id === id) closePlayer();
      await deleteLocalVaultVideo(id);
      setConfirmDeleteId(null);
      onNotify?.('Removed from local vault');
      await refresh();
    } catch (err: any) {
      setNotice({ kind: 'err', text: err?.message || 'Could not delete video.' });
    }
  };

  const usedPct =
    stats?.usageBytes && stats?.quotaBytes
      ? Math.min(100, Math.max(1, Math.round((stats.usageBytes / stats.quotaBytes) * 100)))
      : null;

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      {/* Zero-Server Studio Mode Tabs (full view) */}
      {!compact && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
          {[
            { id: 'vault' as const, label: 'My Vault', icon: HardDrive },
            { id: 'compress' as const, label: 'Shrink Size', icon: Minimize2 },
            { id: 'p2p' as const, label: 'P2P Send', icon: Share2 },
            { id: 'links' as const, label: 'Free Links', icon: Link2 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = studioMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStudioMode(tab.id)}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#155EEF] text-white'
                    : 'bg-[var(--surface)] border border-[var(--ink-faint)] text-[var(--ink-medium)] hover:text-[var(--ink)] hover:bg-[var(--card-hover)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {!compact && studioMode === 'compress' && (
        <VideoCompressorTool
          onSavedToVault={() => {
            void refresh();
            setStudioMode('vault');
          }}
          onNotify={onNotify}
        />
      )}

      {!compact && studioMode === 'p2p' && (
        <P2PVideoBeamTool
          onSavedToVault={() => {
            void refresh();
          }}
          onNotify={onNotify}
        />
      )}

      {!compact && studioMode === 'links' && <FreeHostLinksTool onNotify={onNotify} />}

      {(compact || studioMode === 'vault') && (
      <>
      {/* Header & Stats */}
      <div className="p-4 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <HardDrive className="h-5 w-5 text-[#155EEF] dark:text-[#00CFE8] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-[var(--ink)]">
                  On-Device Video Vault (No Server Needed)
                </span>
                {stats?.persisted && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-semibold">
                    <ShieldCheck className="h-3 w-3" />
                    Protected
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--ink-medium)] mt-0.5">
                Videos saved here stay right inside this app every time you reopen it — works offline with zero server cost.
              </p>
            </div>
          </div>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/quicktime,video/webm,video/x-m4v,video/3gpp,video/x-matroska,.mp4,.mov,.webm,.m4v,.3gp,.mkv"
              onChange={handleFilePicked}
              className="hidden"
            />
            <button
              type="button"
              disabled={saving || stats?.supported === false}
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#155EEF] hover:bg-[#0F4ACC] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              <span>{saving ? 'Saving...' : 'Save Video Inside App'}</span>
            </button>
          </div>
        </div>

        {/* Storage Metrics */}
        <div className="grid grid-cols-3 gap-2 text-[11px]">
          <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]">
            <div className="text-[var(--ink-medium)]">Saved Videos</div>
            <div className="text-sm font-bold text-[var(--ink)] mt-0.5 tabular-nums">
              {stats?.count ?? 0}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]">
            <div className="text-[var(--ink-medium)]">Vault Size</div>
            <div className="text-sm font-bold text-[var(--ink)] mt-0.5 tabular-nums">
              {formatStorageBytes(stats?.totalBytes ?? 0)}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]">
            <div className="text-[var(--ink-medium)]">Device Space</div>
            <div className="text-sm font-bold text-[var(--ink)] mt-0.5 tabular-nums">
              {stats?.quotaBytes && stats?.usageBytes !== null
                ? formatStorageBytes(Math.max(0, stats.quotaBytes - stats.usageBytes))
                : 'Ready'}
            </div>
          </div>
        </div>

        {usedPct !== null && stats?.quotaBytes && (
          <div className="h-1.5 w-full rounded-full bg-[var(--ink-faint)] overflow-hidden">
            <div className="h-full bg-[#155EEF]" style={{ width: `${usedPct}%` }} />
          </div>
        )}

        <p className="text-[11px] text-[var(--ink-medium)]">
          Note: These videos are stored locally inside this app on this device only. Export a copy or upload to cloud before uninstalling or switching phones.
        </p>

        {notice && (
          <div
            className={`flex items-start gap-2 p-2.5 rounded-xl text-[11px] font-medium ${
              notice.kind === 'ok'
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'bg-rose-500/10 text-rose-500'
            }`}
          >
            {notice.kind === 'ok' ? (
              <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{notice.text}</span>
          </div>
        )}
      </div>

      {/* Video List */}
      {loading ? (
        <div className="flex items-center justify-center py-8 text-xs text-[var(--ink-medium)] gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading your saved videos...</span>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--ink-faint)] bg-[var(--bg)] p-6 text-center space-y-2">
          <Film className="h-8 w-8 mx-auto text-[var(--ink-medium)] opacity-70" />
          <div className="text-sm font-bold text-[var(--ink)]">No offline videos saved yet</div>
          <p className="text-xs text-[var(--ink-medium)] max-w-sm mx-auto">
            Tap &ldquo;Save Video Inside App&rdquo; to keep videos permanently inside the app without buying a separate server.
          </p>
        </div>
      ) : (
        <div className={compact ? 'space-y-2 max-h-64 overflow-y-auto pr-1' : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4'}>
          {items.map((item) => {
            const isEditing = editingId === item.id;
            const isConfirming = confirmDeleteId === item.id;

            if (compact) {
              return (
                <div
                  key={item.id}
                  className="flex items-center gap-3 p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]"
                >
                  <button
                    type="button"
                    onClick={() => void handlePlay(item)}
                    className="relative h-12 w-20 rounded-lg overflow-hidden bg-black/80 shrink-0 cursor-pointer group"
                    aria-label={`Play ${item.title}`}
                  >
                    {item.thumbnailDataUrl ? (
                      <img src={item.thumbnailDataUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="h-full w-full flex items-center justify-center">
                        <Film className="h-4 w-4 text-white/60" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/30 flex items-center justify-center group-hover:bg-black/50 transition-colors">
                      <Play className="h-4 w-4 text-white fill-white" />
                    </div>
                  </button>
                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleSaveRename(item.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="w-full rounded-md border border-[var(--ink-faint)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--ink)]"
                          autoFocus
                        />
                        <button type="button" onClick={() => void handleSaveRename(item.id)} className="p-1 text-emerald-500 cursor-pointer">
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="text-xs font-bold text-[var(--ink)] truncate">{item.title}</div>
                        <div className="text-[10px] text-[var(--ink-medium)] tabular-nums">
                          {formatStorageBytes(item.sizeBytes)}
                          {item.durationSeconds > 0 ? ` · ${formatTime(item.durationSeconds)}` : ''}
                        </div>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleExport(item)}
                      className="h-7 w-7 flex items-center justify-center rounded-lg hover:bg-[var(--card-hover)] text-[var(--ink-medium)] cursor-pointer"
                      aria-label={`Export ${item.title}`}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    {isConfirming ? (
                      <button
                        type="button"
                        onClick={() => void handleDelete(item.id)}
                        className="px-2 py-1 rounded-md bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                      >
                        Delete
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="h-7 w-7 flex items-center justify-center rounded-lg hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                        aria-label={`Delete ${item.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            }

            return (
              <div
                key={item.id}
                className="rounded-2xl overflow-hidden border border-[var(--ink-faint)] bg-[var(--surface)] flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => void handlePlay(item)}
                  className="relative aspect-video w-full bg-black/85 overflow-hidden group cursor-pointer"
                  aria-label={`Play ${item.title}`}
                >
                  {item.thumbnailDataUrl ? (
                    <img
                      src={item.thumbnailDataUrl}
                      alt={item.title}
                      className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="h-full w-full flex items-center justify-center text-white/50">
                      <Film className="h-10 w-10" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-black/25 group-hover:bg-black/45 flex items-center justify-center transition-colors">
                    <div className="h-11 w-11 rounded-full bg-[#155EEF] text-white flex items-center justify-center shadow-lg">
                      <Play className="h-5 w-5 fill-white ml-0.5" />
                    </div>
                  </div>
                  {item.durationSeconds > 0 && (
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-mono tabular-nums">
                      {formatTime(item.durationSeconds)}
                    </span>
                  )}
                </button>

                <div className="p-3 flex-1 flex flex-col justify-between gap-2.5">
                  {isEditing ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleSaveRename(item.id);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        className="w-full rounded-lg border border-[var(--ink-faint)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveRename(item.id)}
                        className="h-8 w-8 flex items-center justify-center rounded-lg bg-emerald-600 text-white shrink-0 cursor-pointer"
                        aria-label="Save title"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="h-8 w-8 flex items-center justify-center rounded-lg border border-[var(--ink-faint)] shrink-0 cursor-pointer"
                        aria-label="Cancel rename"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div>
                      <h3 className="text-sm font-bold text-[var(--ink)] line-clamp-2">{item.title}</h3>
                      <p className="text-[11px] text-[var(--ink-medium)] mt-0.5 tabular-nums">
                        {formatStorageBytes(item.sizeBytes)} · {new Date(item.createdAt).toLocaleDateString()} · Offline
                      </p>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-[var(--ink-faint)]">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(item.id);
                          setEditTitle(item.title);
                        }}
                        className="min-h-[32px] px-2 rounded-lg text-[11px] font-semibold text-[var(--ink-medium)] hover:text-[var(--ink)] hover:bg-[var(--card-hover)] flex items-center gap-1 cursor-pointer"
                      >
                        <Pencil className="h-3 w-3" />
                        Rename
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExport(item)}
                        className="min-h-[32px] px-2 rounded-lg text-[11px] font-semibold text-[var(--ink-medium)] hover:text-[var(--ink)] hover:bg-[var(--card-hover)] flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="h-3 w-3" />
                        Export
                      </button>
                    </div>

                    {isConfirming ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleDelete(item.id)}
                          className="min-h-[30px] px-2.5 rounded-lg bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[30px] px-2 rounded-lg border border-[var(--ink-faint)] text-[10px] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="h-8 w-8 flex items-center justify-center rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                        aria-label={`Delete ${item.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      </>
      )}

      {/* Offline In-App Player Modal */}
      {(loadingPlayback || (playingMeta && playingUrl)) && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 backdrop-blur-sm p-3 sm:p-6"
          onClick={closePlayer}
        >
          <div
            className="w-full max-w-3xl rounded-2xl overflow-hidden bg-[var(--surface)] border border-[var(--ink-faint)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--ink-faint)]">
              <div className="min-w-0">
                <div className="text-sm font-bold text-[var(--ink)] truncate">
                  {playingMeta?.title || 'Loading video...'}
                </div>
                {playingMeta && (
                  <div className="text-[11px] text-[var(--ink-medium)] tabular-nums">
                    Playing from on-device vault · {formatStorageBytes(playingMeta.sizeBytes)}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={closePlayer}
                aria-label="Close video player"
                className="h-9 w-9 flex items-center justify-center rounded-full hover:bg-[var(--card-hover)] text-[var(--ink)] shrink-0 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center aspect-video">
              {loadingPlayback || !playingUrl ? (
                <Loader2 className="h-8 w-8 animate-spin text-white" />
              ) : (
                <video
                  src={playingUrl}
                  controls
                  autoPlay
                  playsInline
                  className="w-full h-full max-h-[70vh] object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
