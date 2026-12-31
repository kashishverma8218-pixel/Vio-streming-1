/**
 * Zero-Server Free Video Source Parser & Local Bookmark Store
 *
 * Lets creators host videos for FREE on existing public platforms or direct HTTPS
 * links and play them cleanly inside VIO Streaming — with zero separate video server.
 * Strictly allowlists HTTPS URLs and safe embed origins.
 */

export type ZeroServerSourceKind = 'youtube' | 'vimeo' | 'gdrive' | 'archive' | 'direct';

export interface ParsedZeroServerSource {
  kind: ZeroServerSourceKind;
  label: string;
  originalUrl: string;
  playbackUrl: string;
  isEmbed: boolean;
  thumbnailUrl?: string;
}

export interface SavedZeroServerLink extends ParsedZeroServerSource {
  id: string;
  title: string;
  createdAt: number;
}

const STORAGE_KEY = 'vio_zero_server_links_v1';
const MAX_SAVED_LINKS = 50;

function isPrivateOrLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return (
    !h ||
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.startsWith('127.') ||
    h.startsWith('10.') ||
    h.startsWith('169.254.') ||
    h.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h)
  );
}

function extractYouTubeId(parsed: URL): string | null {
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  if (host === 'youtu.be') {
    const id = parsed.pathname.split('/').filter(Boolean)[0] || '';
    return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (parsed.pathname === '/watch') {
      const id = parsed.searchParams.get('v') || '';
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    const parts = parsed.pathname.split('/').filter(Boolean);
    if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') && /^[a-zA-Z0-9_-]{11}$/.test(parts[1] || '')) {
      return parts[1];
    }
  }
  return null;
}

function extractVimeoId(parsed: URL): string | null {
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const parts = parsed.pathname.split('/').filter(Boolean);
    const candidate = parts[parts.length - 1] || '';
    return /^\d{6,12}$/.test(candidate) ? candidate : null;
  }
  return null;
}

function extractGoogleDriveFileId(parsed: URL): string | null {
  const host = parsed.hostname.toLowerCase();
  if (host !== 'drive.google.com') return null;
  const match = /\/file\/d\/([a-zA-Z0-9_-]{10,80})/.exec(parsed.pathname);
  if (match) return match[1];
  const qId = parsed.searchParams.get('id') || '';
  return /^[a-zA-Z0-9_-]{10,80}$/.test(qId) ? qId : null;
}

function extractArchiveIdentifier(parsed: URL): string | null {
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'archive.org') return null;
  const match = /^\/(?:details|embed)\/([a-zA-Z0-9._-]{2,120})/.exec(parsed.pathname);
  return match ? match[1] : null;
}

export function parseZeroServerVideoUrl(rawUrl: string): {
  ok: true;
  source: ParsedZeroServerSource;
} | {
  ok: false;
  error: string;
} {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || trimmed.length > 1024) {
    return { ok: false, error: 'Please paste a valid HTTPS video link.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Link format is invalid. Start with https://...' };
  }

  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return { ok: false, error: 'Only public HTTPS video links are allowed.' };
  }

  if (isPrivateOrLocalHost(parsed.hostname)) {
    return { ok: false, error: 'Local or private network URLs are not allowed.' };
  }

  const ytId = extractYouTubeId(parsed);
  if (ytId) {
    return {
      ok: true,
      source: {
        kind: 'youtube',
        label: 'YouTube (Free Host)',
        originalUrl: trimmed,
        playbackUrl: `https://www.youtube-nocookie.com/embed/${ytId}?rel=0`,
        isEmbed: true,
        thumbnailUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
      },
    };
  }

  const vimeoId = extractVimeoId(parsed);
  if (vimeoId) {
    return {
      ok: true,
      source: {
        kind: 'vimeo',
        label: 'Vimeo (Free Host)',
        originalUrl: trimmed,
        playbackUrl: `https://player.vimeo.com/video/${vimeoId}`,
        isEmbed: true,
      },
    };
  }

  const driveId = extractGoogleDriveFileId(parsed);
  if (driveId) {
    return {
      ok: true,
      source: {
        kind: 'gdrive',
        label: 'Google Drive Video',
        originalUrl: trimmed,
        playbackUrl: `https://drive.google.com/file/d/${driveId}/preview`,
        isEmbed: true,
      },
    };
  }

  const archiveId = extractArchiveIdentifier(parsed);
  if (archiveId) {
    return {
      ok: true,
      source: {
        kind: 'archive',
        label: 'Internet Archive',
        originalUrl: trimmed,
        playbackUrl: `https://archive.org/embed/${encodeURIComponent(archiveId)}`,
        isEmbed: true,
      },
    };
  }

  const lowerPath = parsed.pathname.toLowerCase();
  if (/\.(mp4|webm|m4v|mov|m3u8)$/i.test(lowerPath)) {
    return {
      ok: true,
      source: {
        kind: 'direct',
        label: 'Direct HTTPS Video',
        originalUrl: trimmed,
        playbackUrl: parsed.toString(),
        isEmbed: false,
      },
    };
  }

  return {
    ok: false,
    error: 'Supported free hosts: YouTube, Vimeo, Google Drive file link, Archive.org, or a direct HTTPS .mp4/.webm/.m3u8 link.',
  };
}

export function loadSavedZeroServerLinks(): SavedZeroServerLink[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedZeroServerLink =>
        item &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        typeof item.playbackUrl === 'string' &&
        item.playbackUrl.startsWith('https://')
    );
  } catch {
    return [];
  }
}

export function saveZeroServerLink(title: string, source: ParsedZeroServerSource): SavedZeroServerLink[] {
  const existing = loadSavedZeroServerLinks();
  const next: SavedZeroServerLink = {
    ...source,
    id: `zlink_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: (title || source.label).trim().slice(0, 100) || source.label,
    createdAt: Date.now(),
  };
  const updated = [next, ...existing.filter((item) => item.playbackUrl !== source.playbackUrl)].slice(0, MAX_SAVED_LINKS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // ignore quota errors
  }
  return updated;
}

export function deleteZeroServerLink(id: string): SavedZeroServerLink[] {
  const updated = loadSavedZeroServerLinks().filter((item) => item.id !== id);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
  return updated;
}
