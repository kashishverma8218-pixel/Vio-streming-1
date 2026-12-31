import React, { useEffect, useRef, useState } from 'react';
import {
  Minimize2,
  Share2,
  Link2,
  Copy,
  Check,
  Loader2,
  AlertCircle,
  Play,
  Trash2,
  X,
  Upload,
  Download,
  ExternalLink,
} from 'lucide-react';
import {
  COMPRESSION_PRESETS,
  CompressionPresetId,
  CompressionResult,
  compressVideoClientSide,
  isClientCompressionSupported,
} from '../services/clientVideoCompressor';
import {
  P2PProgress,
  P2PVideoReceiver,
  P2PVideoSender,
} from '../services/p2pVideoTransfer';
import {
  deleteZeroServerLink,
  loadSavedZeroServerLinks,
  parseZeroServerVideoUrl,
  SavedZeroServerLink,
  saveZeroServerLink,
} from '../utils/zeroServerVideoSources';
import { saveVideoToLocalVault } from '../services/localVideoVault';
import { formatStorageBytes } from '../services/deviceStorageManager';

export const VideoCompressorTool: React.FC<{
  onSavedToVault?: () => void;
  onNotify?: (msg: string) => void;
}> = ({ onSavedToVault, onNotify }) => {
  const [presetId, setPresetId] = useState<CompressionPresetId>('saver_480p');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CompressionResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savingVault, setSavingVault] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const supported = isClientCompressionSupported();

  const handleCompress = async () => {
    if (!selectedFile) return;
    const preset = COMPRESSION_PRESETS.find((p) => p.id === presetId) || COMPRESSION_PRESETS[1];
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setProgress(0);
    setResult(null);
    setError(null);
    try {
      const res = await compressVideoClientSide({
        file: selectedFile,
        preset,
        signal: controller.signal,
        onProgress: setProgress,
      });
      setResult(res);
      onNotify?.('Video compressed on device');
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setError('Compression canceled.');
      } else {
        setError(err?.message || 'Could not compress this video on device.');
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  };

  const handleSaveResult = async () => {
    if (!result) return;
    setSavingVault(true);
    try {
      await saveVideoToLocalVault(result.file);
      onNotify?.('Smaller video saved inside Local Vault');
      onSavedToVault?.();
    } catch (err: any) {
      setError(err?.message || 'Could not save compressed video.');
    } finally {
      setSavingVault(false);
    }
  };

  const handleDownloadResult = () => {
    if (!result) return;
    const url = URL.createObjectURL(result.file);
    const a = document.createElement('a');
    a.href = url;
    a.download = result.file.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  return (
    <div className="p-4 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] space-y-3">
      <div className="flex items-start gap-2.5">
        <Minimize2 className="h-5 w-5 text-[#155EEF] dark:text-[#00CFE8] shrink-0 mt-0.5" />
        <div>
          <h3 className="text-sm font-bold text-[var(--ink)]">On-Device Video Shrinker</h3>
          <p className="text-xs text-[var(--ink-medium)]">
            Reduce video MB right inside your phone (zero server) so more videos fit in your Local Vault and share faster.
          </p>
        </div>
      </div>

      {!supported ? (
        <div className="p-3 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 text-xs">
          Your browser does not support native MediaRecorder canvas encoding.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            {COMPRESSION_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={running}
                onClick={() => setPresetId(p.id)}
                className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                  presetId === p.id
                    ? 'border-[#155EEF] bg-[#155EEF]/10 text-[#155EEF] dark:text-[#00CFE8]'
                    : 'border-[var(--ink-faint)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--card-hover)]'
                }`}
              >
                <div className="text-xs font-bold">{p.label}</div>
                <div className="text-[10px] text-[var(--ink-medium)]">
                  ~{Math.round((p.videoBitsPerSecond + p.audioBitsPerSecond) / 1000)} kbps
                </div>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={inputRef}
              type="file"
              accept="video/mp4,video/quicktime,video/webm,video/x-m4v,.mp4,.mov,.webm,.m4v"
              onChange={(e) => {
                setSelectedFile(e.target.files?.[0] || null);
                setResult(null);
                setError(null);
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              disabled={running}
              onClick={() => inputRef.current?.click()}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] hover:bg-[var(--card-hover)] text-xs font-semibold text-[var(--ink)] flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{selectedFile ? selectedFile.name : 'Choose Video'}</span>
            </button>

            {selectedFile && !running && (
              <button
                type="button"
                onClick={() => void handleCompress()}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#155EEF] hover:bg-[#0F4ACC] text-white text-xs font-semibold cursor-pointer"
              >
                Shrink ({formatStorageBytes(selectedFile.size)})
              </button>
            )}

            {running && (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                Cancel ({progress}%)
              </button>
            )}
          </div>

          {running && (
            <div className="space-y-1">
              <div className="h-1.5 w-full rounded-full bg-[var(--ink-faint)] overflow-hidden">
                <div className="h-full bg-[#155EEF] transition-all duration-150" style={{ width: `${progress}%` }} />
              </div>
              <p className="text-[11px] text-[var(--ink-medium)]">
                Re-encoding on device in real time — keep this screen open until 100%.
              </p>
            </div>
          )}

          {result && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 space-y-2.5">
              <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                Done: {formatStorageBytes(result.originalBytes)} → {formatStorageBytes(result.compressedBytes)}
                {result.savedPct > 0 ? ` (${result.savedPct}% smaller)` : ' (already compact)'}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={savingVault}
                  onClick={() => void handleSaveResult()}
                  className="min-h-[34px] px-3 py-1.5 rounded-lg bg-[#155EEF] hover:bg-[#0F4ACC] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {savingVault ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                  Save to Local Vault
                </button>
                <button
                  type="button"
                  onClick={handleDownloadResult}
                  className="min-h-[34px] px-3 py-1.5 rounded-lg border border-[var(--ink-faint)] bg-[var(--surface)] text-xs font-semibold text-[var(--ink)] flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-500/10 text-rose-500 text-xs">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export const P2PVideoBeamTool: React.FC<{
  onSavedToVault?: () => void;
  onNotify?: (msg: string) => void;
}> = ({ onSavedToVault, onNotify }) => {
  const [role, setRole] = useState<'send' | 'receive'>('send');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [inviteCode, setInviteCode] = useState('');
  const [replyCode, setReplyCode] = useState('');
  const [copied, setCopied] = useState<'invite' | 'reply' | null>(null);
  const [progress, setProgress] = useState<P2PProgress>({ phase: 'idle', pct: 0, bytes: 0, totalBytes: 0 });
  const [error, setError] = useState<string | null>(null);

  const senderRef = useRef<P2PVideoSender | null>(null);
  const receiverRef = useRef<P2PVideoReceiver | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resetAll = () => {
    senderRef.current?.close();
    receiverRef.current?.close();
    senderRef.current = null;
    receiverRef.current = null;
    setInviteCode('');
    setReplyCode('');
    setError(null);
    setProgress({ phase: 'idle', pct: 0, bytes: 0, totalBytes: 0 });
  };

  useEffect(() => () => {
    senderRef.current?.close();
    receiverRef.current?.close();
  }, []);

  const copyText = async (text: string, which: 'invite' | 'reply') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      onNotify?.('P2P code copied');
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setError('Clipboard blocked — please select and copy the code manually.');
    }
  };

  const handleStartSend = async () => {
    if (!selectedFile) return;
    resetAll();
    try {
      const sender = new P2PVideoSender(selectedFile, setProgress);
      senderRef.current = sender;
      const code = await sender.createOfferCode();
      setInviteCode(code);
    } catch (err: any) {
      setError(err?.message || 'Could not start P2P send.');
    }
  };

  const handleConnectSender = async () => {
    if (!senderRef.current || !replyCode.trim()) return;
    setError(null);
    try {
      await senderRef.current.applyAnswerCode(replyCode);
    } catch (err: any) {
      setError(err?.message || 'Invalid Reply Code.');
    }
  };

  const handleAcceptReceive = async () => {
    if (!inviteCode.trim()) return;
    senderRef.current?.close();
    receiverRef.current?.close();
    setError(null);
    try {
      const receiver = new P2PVideoReceiver(setProgress, async (file) => {
        try {
          await saveVideoToLocalVault(file);
          onNotify?.('Received video saved to Local Vault');
          onSavedToVault?.();
        } catch (err: any) {
          setError(err?.message || 'Video received but could not save to Local Vault.');
        }
      });
      receiverRef.current = receiver;
      const ans = await receiver.acceptOfferAndCreateAnswer(inviteCode);
      setReplyCode(ans);
    } catch (err: any) {
      setError(err?.message || 'Invalid Invite Code.');
    }
  };

  return (
    <div className="p-4 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] space-y-3">
      <div className="flex items-start gap-2.5">
        <Share2 className="h-5 w-5 text-[#155EEF] dark:text-[#00CFE8] shrink-0 mt-0.5" />
        <div>
          <h3 className="text-sm font-bold text-[var(--ink)]">Direct P2P Video Beam (No Server Storage)</h3>
          <p className="text-xs text-[var(--ink-medium)]">
            Send a video directly from one phone to another using a copy/paste code. Received videos save straight into the other phone&apos;s Local Vault.
          </p>
        </div>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => {
            resetAll();
            setRole('send');
          }}
          className={`flex-1 min-h-[36px] rounded-xl text-xs font-semibold border cursor-pointer ${
            role === 'send'
              ? 'border-[#155EEF] bg-[#155EEF] text-white'
              : 'border-[var(--ink-faint)] bg-[var(--surface)] text-[var(--ink)]'
          }`}
        >
          Send Video
        </button>
        <button
          type="button"
          onClick={() => {
            resetAll();
            setRole('receive');
          }}
          className={`flex-1 min-h-[36px] rounded-xl text-xs font-semibold border cursor-pointer ${
            role === 'receive'
              ? 'border-[#155EEF] bg-[#155EEF] text-white'
              : 'border-[var(--ink-faint)] bg-[var(--surface)] text-[var(--ink)]'
          }`}
        >
          Receive Video
        </button>
      </div>

      {role === 'send' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/quicktime,video/webm,video/x-m4v,.mp4,.mov,.webm,.m4v"
              onChange={(e) => {
                setSelectedFile(e.target.files?.[0] || null);
                resetAll();
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] text-xs font-semibold text-[var(--ink)] cursor-pointer"
            >
              {selectedFile ? `${selectedFile.name} (${formatStorageBytes(selectedFile.size)})` : '1. Pick Video'}
            </button>
            {selectedFile && !inviteCode && (
              <button
                type="button"
                onClick={() => void handleStartSend()}
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#155EEF] text-white text-xs font-semibold cursor-pointer"
              >
                2. Generate Invite Code
              </button>
            )}
          </div>

          {inviteCode && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--ink)]">
                <span>Invite Code (send this to the other phone)</span>
                <button
                  type="button"
                  onClick={() => void copyText(inviteCode, 'invite')}
                  className="text-[#155EEF] dark:text-[#00CFE8] flex items-center gap-1 cursor-pointer"
                >
                  {copied === 'invite' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied === 'invite' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <textarea
                readOnly
                value={inviteCode}
                rows={2}
                className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] p-2 text-[10px] font-mono text-[var(--ink)]"
              />
              <div className="text-[11px] font-semibold text-[var(--ink)] pt-1">
                3. Paste Reply Code from the receiver
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={replyCode}
                  onChange={(e) => setReplyCode(e.target.value)}
                  placeholder="Paste VIO1:... Reply Code"
                  className="flex-1 rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-xs font-mono text-[var(--ink)]"
                />
                <button
                  type="button"
                  onClick={() => void handleConnectSender()}
                  className="px-3.5 rounded-xl bg-[#155EEF] text-white text-xs font-semibold cursor-pointer shrink-0"
                >
                  Send Now
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="text-[11px] font-semibold text-[var(--ink)]">
            1. Paste Invite Code from the sender
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              placeholder="Paste VIO1:... Invite Code"
              className="flex-1 rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-xs font-mono text-[var(--ink)]"
            />
            <button
              type="button"
              onClick={() => void handleAcceptReceive()}
              className="px-3.5 rounded-xl bg-[#155EEF] text-white text-xs font-semibold cursor-pointer shrink-0"
            >
              Generate Reply
            </button>
          </div>
          {replyCode && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--ink)]">
                <span>2. Send this Reply Code back to sender</span>
                <button
                  type="button"
                  onClick={() => void copyText(replyCode, 'reply')}
                  className="text-[#155EEF] dark:text-[#00CFE8] flex items-center gap-1 cursor-pointer"
                >
                  {copied === 'reply' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied === 'reply' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <textarea
                readOnly
                value={replyCode}
                rows={2}
                className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] p-2 text-[10px] font-mono text-[var(--ink)]"
              />
            </div>
          )}
        </div>
      )}

      {progress.phase !== 'idle' && (
        <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)] space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[var(--ink)]">{progress.message || progress.phase}</span>
            {progress.phase === 'transferring' && (
              <span className="font-mono text-[#155EEF] dark:text-[#00CFE8]">{progress.pct}%</span>
            )}
          </div>
          {(progress.phase === 'transferring' || progress.phase === 'completed') && (
            <div className="h-1.5 w-full rounded-full bg-[var(--ink-faint)] overflow-hidden">
              <div className="h-full bg-[#155EEF]" style={{ width: `${progress.pct}%` }} />
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-500/10 text-rose-500 text-xs">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      <p className="text-[10px] text-[var(--ink-medium)]">
        Note: Both devices must stay open online during transfer. Some strict mobile networks/firewalls block direct P2P without a TURN relay.
      </p>
    </div>
  );
};

export const FreeHostLinksTool: React.FC<{ onNotify?: (msg: string) => void }> = ({ onNotify }) => {
  const [links, setLinks] = useState<SavedZeroServerLink[]>(() => loadSavedZeroServerLinks());
  const [title, setTitle] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [activeLink, setActiveLink] = useState<SavedZeroServerLink | null>(null);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = parseZeroServerVideoUrl(urlInput);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    const updated = saveZeroServerLink(title, parsed.source);
    setLinks(updated);
    setTitle('');
    setUrlInput('');
    onNotify?.('Free video link saved');
  };

  const handleDelete = (id: string) => {
    if (activeLink?.id === id) setActiveLink(null);
    setLinks(deleteZeroServerLink(id));
  };

  return (
    <div className="p-4 rounded-2xl bg-[var(--bg)] border border-[var(--ink-faint)] space-y-3">
      <div className="flex items-start gap-2.5">
        <Link2 className="h-5 w-5 text-[#155EEF] dark:text-[#00CFE8] shrink-0 mt-0.5" />
        <div>
          <h3 className="text-sm font-bold text-[var(--ink)]">Free External Video Links</h3>
          <p className="text-xs text-[var(--ink-medium)]">
            Host videos free on YouTube, Vimeo, Google Drive, or Archive.org (or any HTTPS .mp4/.m3u8) and play them right inside VIO.
          </p>
        </div>
      </div>

      <form onSubmit={handleAdd} className="space-y-2">
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Video title (optional)"
          className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
        />
        <div className="flex gap-2">
          <input
            type="url"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://youtube.com/... or drive.google.com/... or .mp4"
            className="flex-1 rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
            required
          />
          <button
            type="submit"
            className="px-4 rounded-xl bg-[#155EEF] hover:bg-[#0F4ACC] text-white text-xs font-semibold shrink-0 cursor-pointer"
          >
            Add
          </button>
        </div>
      </form>

      {error && (
        <div className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-500/10 text-rose-500 text-xs">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {links.length === 0 ? (
        <p className="text-xs text-[var(--ink-medium)] py-2">
          No free-host links added yet.
        </p>
      ) : (
        <div className="space-y-2">
          {links.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--ink-faint)]"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-[var(--ink)] truncate">{item.title}</div>
                <div className="text-[10px] text-[var(--ink-medium)] truncate">{item.label}</div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveLink(item)}
                  className="min-h-[30px] px-2.5 rounded-lg bg-[#155EEF] text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Play className="h-3 w-3 fill-white" />
                  Play
                </button>
                <a
                  href={item.originalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-7 w-7 flex items-center justify-center rounded-lg hover:bg-[var(--card-hover)] text-[var(--ink-medium)]"
                  aria-label="Open original link"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => handleDelete(item.id)}
                  className="h-7 w-7 flex items-center justify-center rounded-lg hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                  aria-label={`Remove ${item.title}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {activeLink && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 backdrop-blur-sm p-3 sm:p-6"
          onClick={() => setActiveLink(null)}
        >
          <div
            className="w-full max-w-3xl rounded-2xl overflow-hidden bg-[var(--surface)] border border-[var(--ink-faint)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--ink-faint)]">
              <div className="min-w-0">
                <div className="text-sm font-bold text-[var(--ink)] truncate">{activeLink.title}</div>
                <div className="text-[11px] text-[var(--ink-medium)]">{activeLink.label}</div>
              </div>
              <button
                type="button"
                onClick={() => setActiveLink(null)}
                aria-label="Close player"
                className="h-9 w-9 flex items-center justify-center rounded-full hover:bg-[var(--card-hover)] text-[var(--ink)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="bg-black aspect-video">
              {activeLink.isEmbed ? (
                <iframe
                  src={activeLink.playbackUrl}
                  title={activeLink.title}
                  className="w-full h-full border-0"
                  sandbox="allow-scripts allow-same-origin allow-presentation"
                  allow="autoplay; fullscreen; picture-in-picture"
                  allowFullScreen
                />
              ) : (
                <video
                  src={activeLink.playbackUrl}
                  controls
                  autoPlay
                  playsInline
                  className="w-full h-full object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
