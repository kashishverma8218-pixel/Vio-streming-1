/**
 * Serverless WebRTC P2P Video Beam (Zero Video Server, Zero Backend Storage Cost)
 *
 * Connects two devices directly using a compact copy/paste Offer & Answer code
 * (no Firestore rule changes or paid video hosting server needed). Streams video
 * bytes directly from Sender to Receiver over an encrypted DTLS WebRTC DataChannel
 * in 64 KB chunks with flow control and strict receive size/MIME validation.
 */

export const P2P_MAX_RECEIVE_BYTES = 250 * 1024 * 1024; // 250 MiB safety cap
const P2P_CHUNK_BYTES = 64 * 1024; // 64 KiB DataChannel frame
const P2P_BUFFERED_HIGH_WATER = 1 * 1024 * 1024; // 1 MiB backpressure limit

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
  'video/3gpp',
  'video/x-matroska',
]);

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

interface P2PHeaderPacket {
  type: 'vio-p2p-meta';
  name: string;
  mimeType: string;
  sizeBytes: number;
}

interface P2PEndPacket {
  type: 'vio-p2p-end';
}

export interface P2PProgress {
  phase: 'idle' | 'waiting-answer' | 'connecting' | 'transferring' | 'completed' | 'error';
  pct: number;
  bytes: number;
  totalBytes: number;
  message?: string;
}

function encodeSignalCode(desc: RTCSessionDescriptionInit): string {
  const payload = JSON.stringify({ type: desc.type, sdp: desc.sdp });
  const bytes = new TextEncoder().encode(payload);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `VIO1:${btoa(binary)}`;
}

function decodeSignalCode(code: string): RTCSessionDescriptionInit {
  const clean = (code || '').trim();
  if (!clean.startsWith('VIO1:')) {
    throw new Error('Invalid P2P code. Paste the full code starting with VIO1:.');
  }
  try {
    const binary = atob(clean.slice(5).trim());
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as RTCSessionDescriptionInit;
    if ((parsed.type !== 'offer' && parsed.type !== 'answer') || typeof parsed.sdp !== 'string' || parsed.sdp.length < 20) {
      throw new Error('Malformed session description.');
    }
    return parsed;
  } catch {
    throw new Error('Could not read P2P code. Make sure the complete code was copied.');
  }
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 6000): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onChange);
      resolve();
    }, timeoutMs);
    const onChange = () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onChange);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onChange);
  });
}

export class P2PVideoSender {
  private pc: RTCPeerConnection;
  private dc: RTCDataChannel;
  private file: File;
  private canceled = false;
  private onProgress: (p: P2PProgress) => void;

  constructor(file: File, onProgress: (p: P2PProgress) => void) {
    this.file = file;
    this.onProgress = onProgress;
    this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.dc = this.pc.createDataChannel('vio-video-beam', { ordered: true });
    this.dc.binaryType = 'arraybuffer';
    this.dc.bufferedAmountLowThreshold = 256 * 1024;

    this.dc.onopen = () => {
      void this.streamFile();
    };
    this.dc.onerror = () => {
      if (!this.canceled) {
        this.onProgress({
          phase: 'error',
          pct: 0,
          bytes: 0,
          totalBytes: this.file.size,
          message: 'Peer connection failed. Try again on Wi-Fi or mobile data.',
        });
      }
    };
    this.pc.onconnectionstatechange = () => {
      if (this.pc.connectionState === 'failed' && !this.canceled) {
        this.onProgress({
          phase: 'error',
          pct: 0,
          bytes: 0,
          totalBytes: this.file.size,
          message: 'Direct phone-to-phone link could not traverse both networks.',
        });
      }
    };
  }

  async createOfferCode(): Promise<string> {
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    await waitForIceGathering(this.pc);
    if (!this.pc.localDescription) {
      throw new Error('Could not generate P2P invite code.');
    }
    this.onProgress({
      phase: 'waiting-answer',
      pct: 0,
      bytes: 0,
      totalBytes: this.file.size,
      message: 'Share this Invite Code with the other device, then paste their Reply Code below.',
    });
    return encodeSignalCode(this.pc.localDescription);
  }

  async applyAnswerCode(answerCode: string): Promise<void> {
    const desc = decodeSignalCode(answerCode);
    if (desc.type !== 'answer') {
      throw new Error('Please paste a Reply (answer) Code from the receiving device.');
    }
    this.onProgress({
      phase: 'connecting',
      pct: 0,
      bytes: 0,
      totalBytes: this.file.size,
      message: 'Connecting directly to the receiving device...',
    });
    await this.pc.setRemoteDescription(desc);
  }

  private async waitForBufferDrain(): Promise<void> {
    if (this.dc.bufferedAmount < P2P_BUFFERED_HIGH_WATER) return;
    await new Promise<void>((resolve) => {
      const onLow = () => {
        this.dc.removeEventListener('bufferedamountlow', onLow);
        resolve();
      };
      this.dc.addEventListener('bufferedamountlow', onLow, { once: true });
      window.setTimeout(() => {
        this.dc.removeEventListener('bufferedamountlow', onLow);
        resolve();
      }, 400);
    });
  }

  private async streamFile(): Promise<void> {
    try {
      const mimeType = ALLOWED_VIDEO_MIMES.has((this.file.type || '').toLowerCase())
        ? this.file.type.toLowerCase()
        : 'video/mp4';
      const header: P2PHeaderPacket = {
        type: 'vio-p2p-meta',
        name: (this.file.name || 'shared_video.mp4').slice(0, 120),
        mimeType,
        sizeBytes: this.file.size,
      };
      this.dc.send(JSON.stringify(header));

      let offset = 0;
      while (offset < this.file.size && !this.canceled) {
        await this.waitForBufferDrain();
        if (this.dc.readyState !== 'open') break;
        const end = Math.min(offset + P2P_CHUNK_BYTES, this.file.size);
        const buf = await this.file.slice(offset, end).arrayBuffer();
        this.dc.send(buf);
        offset = end;
        const pct = this.file.size > 0 ? Math.round((offset / this.file.size) * 100) : 100;
        this.onProgress({
          phase: 'transferring',
          pct,
          bytes: offset,
          totalBytes: this.file.size,
          message: 'Streaming directly phone-to-phone...',
        });
      }

      if (!this.canceled && this.dc.readyState === 'open') {
        const endPacket: P2PEndPacket = { type: 'vio-p2p-end' };
        this.dc.send(JSON.stringify(endPacket));
        this.onProgress({
          phase: 'completed',
          pct: 100,
          bytes: this.file.size,
          totalBytes: this.file.size,
          message: 'Video sent directly to the other device (zero server used)!',
        });
      }
    } catch (err: any) {
      if (!this.canceled) {
        this.onProgress({
          phase: 'error',
          pct: 0,
          bytes: 0,
          totalBytes: this.file.size,
          message: err?.message || 'P2P transfer interrupted.',
        });
      }
    }
  }

  close(): void {
    this.canceled = true;
    try {
      this.dc.close();
    } catch {
      // ignore
    }
    try {
      this.pc.close();
    } catch {
      // ignore
    }
  }
}

export class P2PVideoReceiver {
  private pc: RTCPeerConnection;
  private canceled = false;
  private meta: P2PHeaderPacket | null = null;
  private chunks: ArrayBuffer[] = [];
  private receivedBytes = 0;
  private onProgress: (p: P2PProgress) => void;
  private onFileReceived: (file: File) => void;

  constructor(
    onProgress: (p: P2PProgress) => void,
    onFileReceived: (file: File) => void
  ) {
    this.onProgress = onProgress;
    this.onFileReceived = onFileReceived;
    this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

    this.pc.ondatachannel = (ev) => {
      const dc = ev.channel;
      dc.binaryType = 'arraybuffer';
      dc.onmessage = (msgEv) => this.handleMessage(msgEv.data);
      dc.onerror = () => {
        if (!this.canceled) {
          this.onProgress({
            phase: 'error',
            pct: 0,
            bytes: this.receivedBytes,
            totalBytes: this.meta?.sizeBytes || 0,
            message: 'Connection interrupted while receiving video.',
          });
        }
      };
    };

    this.pc.onconnectionstatechange = () => {
      if (this.pc.connectionState === 'failed' && !this.canceled) {
        this.onProgress({
          phase: 'error',
          pct: 0,
          bytes: this.receivedBytes,
          totalBytes: this.meta?.sizeBytes || 0,
          message: 'Direct phone-to-phone link could not connect.',
        });
      }
    };
  }

  async acceptOfferAndCreateAnswer(offerCode: string): Promise<string> {
    const desc = decodeSignalCode(offerCode);
    if (desc.type !== 'offer') {
      throw new Error('Please paste an Invite (offer) Code from the sending device.');
    }
    this.onProgress({
      phase: 'connecting',
      pct: 0,
      bytes: 0,
      totalBytes: 0,
      message: 'Generating Reply Code...',
    });
    await this.pc.setRemoteDescription(desc);
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await waitForIceGathering(this.pc);
    if (!this.pc.localDescription) {
      throw new Error('Could not generate P2P Reply Code.');
    }
    this.onProgress({
      phase: 'waiting-answer',
      pct: 0,
      bytes: 0,
      totalBytes: 0,
      message: 'Send this Reply Code back to the sender to start receiving!',
    });
    return encodeSignalCode(this.pc.localDescription);
  }

  private handleMessage(data: unknown): void {
    if (this.canceled) return;
    if (typeof data === 'string') {
      try {
        const packet = JSON.parse(data) as P2PHeaderPacket | P2PEndPacket;
        if (packet.type === 'vio-p2p-meta') {
          if (
            typeof packet.sizeBytes !== 'number' ||
            !Number.isFinite(packet.sizeBytes) ||
            packet.sizeBytes <= 0 ||
            packet.sizeBytes > P2P_MAX_RECEIVE_BYTES
          ) {
            this.onProgress({
              phase: 'error',
              pct: 0,
              bytes: 0,
              totalBytes: 0,
              message: `Incoming video exceeds the ${Math.round(P2P_MAX_RECEIVE_BYTES / (1024 * 1024))} MB P2P safety limit.`,
            });
            this.close();
            return;
          }
          const safeMime = ALLOWED_VIDEO_MIMES.has((packet.mimeType || '').toLowerCase())
            ? packet.mimeType.toLowerCase()
            : 'video/mp4';
          this.meta = {
            type: 'vio-p2p-meta',
            name: (packet.name || 'received_video.mp4').replace(/[/\\]/g, '_').slice(0, 120),
            mimeType: safeMime,
            sizeBytes: packet.sizeBytes,
          };
          this.chunks = [];
          this.receivedBytes = 0;
          this.onProgress({
            phase: 'transferring',
            pct: 0,
            bytes: 0,
            totalBytes: this.meta.sizeBytes,
            message: `Receiving "${this.meta.name}"...`,
          });
          return;
        }
        if (packet.type === 'vio-p2p-end' && this.meta) {
          const file = new File(this.chunks, this.meta.name, {
            type: this.meta.mimeType,
            lastModified: Date.now(),
          });
          this.chunks = [];
          this.onProgress({
            phase: 'completed',
            pct: 100,
            bytes: file.size,
            totalBytes: this.meta.sizeBytes,
            message: 'Video received directly & saved!',
          });
          this.onFileReceived(file);
        }
      } catch {
        // ignore malformed control frame
      }
      return;
    }

    if (data instanceof ArrayBuffer && this.meta) {
      if (this.receivedBytes + data.byteLength > P2P_MAX_RECEIVE_BYTES) {
        this.onProgress({
          phase: 'error',
          pct: 0,
          bytes: this.receivedBytes,
          totalBytes: this.meta.sizeBytes,
          message: 'Incoming stream exceeded safety limit and was stopped.',
        });
        this.close();
        return;
      }
      this.chunks.push(data);
      this.receivedBytes += data.byteLength;
      const pct = Math.min(99, Math.round((this.receivedBytes / this.meta.sizeBytes) * 100));
      this.onProgress({
        phase: 'transferring',
        pct,
        bytes: this.receivedBytes,
        totalBytes: this.meta.sizeBytes,
        message: `Receiving "${this.meta.name}"...`,
      });
    }
  }

  close(): void {
    this.canceled = true;
    this.chunks = [];
    try {
      this.pc.close();
    } catch {
      // ignore
    }
  }
}
