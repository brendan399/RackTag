import QRCode from 'qrcode';

export interface ParsedScanTarget {
  kind: 'item' | 'loc';
  id: string;
}

const QR_BASE_URL_KEY = 'racktag_qr_base_url_v1';

export function getQrBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (localStorage.getItem(QR_BASE_URL_KEY) || '').trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function setQrBaseUrl(raw: string): string {
  const cleaned = raw.trim().replace(/\/+$/, '');
  if (typeof window === 'undefined') return cleaned;
  try {
    if (!cleaned) {
      localStorage.removeItem(QR_BASE_URL_KEY);
    } else {
      localStorage.setItem(QR_BASE_URL_KEY, cleaned);
    }
  } catch {
    // Ignore storage errors
  }
  return cleaned;
}

export function buildQrDeepLink(kind: 'item' | 'loc', id: string, baseUrlOverride?: string): string {
  const token = `${kind}:${id}`;
  const customBase = (baseUrlOverride ?? getQrBaseUrl()).trim().replace(/\/+$/, '');
  if (customBase) {
    const url = `${customBase}/?scan=${encodeURIComponent(token)}`;
    if (url.length <= 200) {
      return url;
    }
  }
  if (typeof window !== 'undefined' && window.location.origin) {
    const url = `${window.location.origin}/?scan=${encodeURIComponent(token)}`;
    if (url.length <= 200) {
      return url;
    }
  }
  return `racktag:${token}`;
}

export function resolveEffectiveQrPayload(
  kind: 'item' | 'loc',
  id: string,
  storedPayload?: string
): string {
  const customBase = getQrBaseUrl();
  if (customBase) {
    return buildQrDeepLink(kind, id, customBase);
  }
  if (storedPayload && storedPayload.trim()) {
    return storedPayload;
  }
  return buildQrDeepLink(kind, id);
}

export function parseQrPayload(raw: string): ParsedScanTarget | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Format 1: URL with ?scan=item:<id> or ?scan=loc:<id>
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const parsed = new URL(trimmed);
      const scanParam = parsed.searchParams.get('scan');
      if (scanParam) {
        return parseToken(scanParam);
      }
    }
  } catch {
    // Fall through to token parsing
  }

  // Format 2: racktag:item:<id> or racktag:loc:<id>
  if (trimmed.startsWith('racktag:')) {
    return parseToken(trimmed.slice('racktag:'.length));
  }

  // Format 3: bare item:<id> or loc:<id>
  return parseToken(trimmed);
}

function parseToken(token: string): ParsedScanTarget | null {
  const colonIdx = token.indexOf(':');
  if (colonIdx === -1) return null;
  const kind = token.slice(0, colonIdx);
  const id = token.slice(colonIdx + 1).trim();
  if ((kind === 'item' || kind === 'loc') && /^[a-zA-Z0-9_-]+$/.test(id)) {
    return { kind, id };
  }
  return null;
}

export async function renderQrDataUrl(payload: string, width = 240): Promise<string> {
  return QRCode.toDataURL(payload, {
    width,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
  });
}

export async function renderQrSvgString(payload: string): Promise<string> {
  return QRCode.toString(payload, {
    type: 'svg',
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
  });
}
