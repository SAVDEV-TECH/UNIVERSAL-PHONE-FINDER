/**
 * Standardized QR pairing URI codec & authentic ISO/IEC 18004 Version 4-L QR SVG generator
 * plus browser Camera QR scanner (BarcodeDetector + getUserMedia).
 *
 * Payload format: upf://pair?device=<target_device_uuid>&code=<one_time_code>
 */

export interface PairingQrPayload {
  targetDeviceId: string;
  pairingCode: string;
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const CODE_RE = /^[A-Za-z0-9-]{6,24}$/;

export function encodePairingUri(targetDeviceId: string, pairingCode: string): string {
  const d = encodeURIComponent(targetDeviceId.trim());
  const c = encodeURIComponent(pairingCode.trim().toUpperCase());
  return `upt://pair?device=${d}&code=${c}`;
}

export function decodePairingUri(raw: string): PairingQrPayload | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (lower.startsWith('upt://pair?') || lower.startsWith('upf://pair?')) {
    const query = trimmed.slice(trimmed.indexOf('?') + 1);
    const params = new URLSearchParams(query);
    return validatePayload(params.get('device'), params.get('code'));
  }

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const d = String(obj.target_device_id ?? obj.device ?? '');
      const c = String(obj.pairing_code ?? obj.code ?? '');
      return validatePayload(d, c);
    } catch {
      return null;
    }
  }

  return null;
}

function validatePayload(deviceId: string | null, code: string | null): PairingQrPayload | null {
  const cleanId = (deviceId ?? '').trim();
  const cleanCode = (code ?? '').trim().toUpperCase();
  if (!UUID_RE.test(cleanId) || !CODE_RE.test(cleanCode)) return null;
  return { targetDeviceId: cleanId, pairingCode: cleanCode };
}

// --- ISO/IEC 18004 Version 4-L Byte-mode QR Encoder (33x33, up to 78 bytes, 1 RS block) ---
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    for (let j = 0; j < ecCount; j++) {
      rem[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return rem;
}

export function buildQrMatrixV4L(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > 78) {
    throw new Error('QR payload exceeds Version 4-L byte capacity (78 bytes)');
  }

  const SIZE = 33;
  const DATA_CW = 80;
  const EC_CW = 20;

  // Build bitstream: mode 0100 (4b) + length (8b) + data + terminator + pad bytes
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  pushBits(0, Math.min(4, DATA_CW * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCw = new Uint8Array(DATA_CW);
  for (let i = 0; i < bits.length / 8; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
    dataCw[i] = v;
  }
  const padBytes = [0xec, 0x11];
  for (let i = bits.length / 8, p = 0; i < DATA_CW; i++, p = (p + 1) % 2) {
    dataCw[i] = padBytes[p];
  }

  const ecCw = rsComputeEcc(dataCw, EC_CW);
  const fullCw = new Uint8Array(DATA_CW + EC_CW);
  fullCw.set(dataCw, 0);
  fullCw.set(ecCw, DATA_CW);

  const modules: boolean[][] = Array.from({ length: SIZE }, () => Array<boolean>(SIZE).fill(false));
  const isFunc: boolean[][] = Array.from({ length: SIZE }, () => Array<boolean>(SIZE).fill(false));

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && r < SIZE && c >= 0 && c < SIZE) {
      modules[r][c] = dark;
      isFunc[r][c] = true;
    }
  };

  // Finder patterns + separators
  const drawFinder = (top: number, left: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const inside = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark =
          inside &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setFunc(top + r, left + c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, SIZE - 7);
  drawFinder(SIZE - 7, 0);

  // Alignment pattern for Version 4 at (26, 26)
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
      setFunc(26 + dr, 26 + dc, dark);
    }
  }

  // Timing patterns
  for (let i = 8; i < SIZE - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Dark module & reserve format info areas
  setFunc(SIZE - 8, 8, true);
  // Format bits for EC Level L (01) + Mask 0 (000) -> 0x77C4 (111011111000100)
  const formatBits = 0x77c4;
  for (let i = 0; i <= 5; i++) setFunc(8, i, ((formatBits >>> (14 - i)) & 1) === 1);
  setFunc(8, 7, ((formatBits >>> 8) & 1) === 1);
  setFunc(8, 8, ((formatBits >>> 7) & 1) === 1);
  setFunc(7, 8, ((formatBits >>> 6) & 1) === 1);
  for (let i = 9; i < 15; i++) setFunc(14 - i, 8, ((formatBits >>> (14 - i)) & 1) === 1);

  for (let i = 0; i < 8; i++) setFunc(8, SIZE - 1 - i, ((formatBits >>> i) & 1) === 1);
  for (let i = 8; i < 15; i++) setFunc(SIZE - 15 + i, 8, ((formatBits >>> i) & 1) === 1);

  // Place data + ECC bits in standard upward/downward zigzag with Mask 0 ((r + c) % 2 === 0)
  let bitIdx = 0;
  const totalBits = fullCw.length * 8;
  let upward = true;
  for (let right = SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < SIZE; step++) {
      const r = upward ? SIZE - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (isFunc[r][c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          dark = ((fullCw[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx++;
        }
        if ((r + c) % 2 === 0) dark = !dark;
        modules[r][c] = dark;
      }
    }
    upward = !upward;
  }

  return modules;
}

export function renderQrSvg(text: string, sizePx = 196): string {
  const matrix = buildQrMatrixV4L(text);
  const quiet = 4;
  const dim = matrix.length + quiet * 2;
  const rects: string[] = [];
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix.length; c++) {
      if (matrix[r][c]) {
        rects.push(`<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1" />`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${sizePx}" height="${sizePx}" role="img" aria-label="Pairing QR code" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="#ffffff"/><g fill="#000000">${rects.join('')}</g></svg>`;
}

// --- Browser Camera QR Scanner (getUserMedia + BarcodeDetector) ---
interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
}

export interface ActiveQrScanner {
  stop(): void;
}

export async function startCameraQrScan(
  videoEl: HTMLVideoElement,
  onDetected: (rawValue: string) => void,
  onError: (message: string) => void,
): Promise<ActiveQrScanner | null> {
  if (!navigator.mediaDevices?.getUserMedia) {
    onError('Camera access is unavailable in this browser context. Paste the QR text or enter the code manually.');
    return null;
  }

  const BarcodeDetectorCtor = (
    window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike }
  ).BarcodeDetector;

  if (!BarcodeDetectorCtor) {
    onError('Live QR scanning requires Chrome, Edge, or Android WebView with BarcodeDetector. You can paste a QR URI below instead.');
    return null;
  }

  let stream: MediaStream | null = null;
  let stopped = false;
  let rafId = 0;

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    videoEl.srcObject = stream;
    await videoEl.play();

    const detector = new BarcodeDetectorCtor({ formats: ['qr_code'] });

    const tick = async () => {
      if (stopped) return;
      try {
        if (videoEl.readyState >= 2) {
          const hits = await detector.detect(videoEl);
          const raw = hits.find((h) => h.rawValue)?.rawValue;
          if (raw) {
            cleanup();
            onDetected(raw);
            return;
          }
        }
      } catch {
        // Ignore single-frame decode errors
      }
      rafId = window.setTimeout(() => void tick(), 220);
    };

    const cleanup = () => {
      if (stopped) return;
      stopped = true;
      window.clearTimeout(rafId);
      stream?.getTracks().forEach((t) => t.stop());
      videoEl.srcObject = null;
    };

    void tick();
    return { stop: cleanup };
  } catch (err) {
    stream?.getTracks().forEach((t) => t.stop());
    onError(
      err instanceof Error
        ? `Unable to open camera (${err.message}). Enter the pairing code manually or paste the QR URI.`
        : 'Unable to open camera.',
    );
    return null;
  }
}
