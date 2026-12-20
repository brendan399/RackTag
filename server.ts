import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, 'data');
const PHOTOS_DIR = path.join(DATA_DIR, 'photos');
const DB_FILE = path.join(DATA_DIR, 'racktag-db.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'racktag-settings.json');

type AiProviderType = 'off' | 'gemini' | 'ollama' | 'openai-compat';

interface StoredAppSettings {
  aiProvider: AiProviderType;
  autoIdentifyPhotos: boolean;
  geminiModel: string;
  ollamaBaseUrl: string;
  ollamaVisionModel: string;
  ollamaTextModel: string;
  openaiBaseUrl: string;
  openaiModel: string;
  qrBaseUrl: string;
  defaultStickerMinimal: boolean;
  defaultStickerSize: '2x1' | '2.25x1.25' | '3x2' | 'sheet';
  assetTagPrefix: string;
  boxCodePrefix: string;
  rigCodePrefix: string;
  warnDuplicateTags: boolean;
  defaultSort: 'updated' | 'tag' | 'name' | 'quantity';
  photoMaxDimension: 1024 | 1600 | 2048;
  defaultOpenStickerAfterSave: boolean;
  defaultContinuousSnap: boolean;
}

const DEFAULT_SETTINGS: StoredAppSettings = {
  aiProvider: 'gemini',
  autoIdentifyPhotos: true,
  geminiModel: 'gemini-4-hydrogen',
  ollamaBaseUrl: process.env.OLLAMA_BASE_URL || 'http://192.168.1.10:11434',
  ollamaVisionModel: process.env.OLLAMA_VISION_MODEL || 'qwen2.5vl:7b',
  ollamaTextModel: '',
  openaiBaseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
  openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  qrBaseUrl: process.env.APP_URL || '',
  defaultStickerMinimal: true,
  defaultStickerSize: 'sheet',
  assetTagPrefix: 'HW',
  boxCodePrefix: 'BOX',
  rigCodePrefix: 'RIG',
  warnDuplicateTags: true,
  defaultSort: 'updated',
  photoMaxDimension: 1024,
  defaultOpenStickerAfterSave: true,
  defaultContinuousSnap: false,
};

interface StoredLocationRecord {
  id: string;
  ownerId: string;
  code: string;
  name: string;
  locationType: 'box' | 'machine' | 'shelf' | 'desk';
  room: string;
  position: string;
  description: string;
  specs: string;
  qrPayload: string;
  isUnclaimed?: boolean;
  createdAt: string;
  updatedAt: string;
}

interface StoredHardwareRecord {
  id: string;
  ownerId: string;
  assetTag: string;
  name: string;
  category: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  specs: string;
  ports: string[];
  tags: string[];
  status: 'loose' | 'stored' | 'installed' | 'loaned' | 'needs-repair' | 'retired';
  quantity: number;
  locationId: string;
  locationLabel: string;
  notes: string;
  qrPayload: string;
  isUnclaimed?: boolean;
  history?: Array<{ timestamp: string; summary: string }>;
  createdAt: string;
  updatedAt: string;
}

interface LocalDbState {
  locations: StoredLocationRecord[];
  hardwareItems: StoredHardwareRecord[];
}

function ensureDataDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(PHOTOS_DIR, { recursive: true });
}

function readDb(): LocalDbState {
  ensureDataDirs();
  if (!fs.existsSync(DB_FILE)) {
    return { locations: [], hardwareItems: [] };
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalDbState>;
    return {
      locations: Array.isArray(parsed.locations) ? parsed.locations : [],
      hardwareItems: Array.isArray(parsed.hardwareItems) ? parsed.hardwareItems : [],
    };
  } catch {
    return { locations: [], hardwareItems: [] };
  }
}

function writeDb(state: LocalDbState) {
  ensureDataDirs();
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

function isSafeId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function sanitizeHttpUrl(raw: unknown, fallback = ''): string {
  const trimmed = typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return fallback;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return fallback;
  }
}

function sanitizePrefix(raw: unknown, fallback: string): string {
  const cleaned = typeof raw === 'string'
    ? raw.trim().toUpperCase().replace(/[^A-Z0-9_-]+/g, '').slice(0, 12)
    : '';
  return cleaned || fallback;
}

function sanitizeSettings(input: Partial<StoredAppSettings>): StoredAppSettings {
  const allowedProviders: AiProviderType[] = ['off', 'gemini', 'ollama', 'openai-compat'];
  const allowedSizes: StoredAppSettings['defaultStickerSize'][] = ['2x1', '2.25x1.25', '3x2', 'sheet'];
  const allowedSorts: StoredAppSettings['defaultSort'][] = ['updated', 'tag', 'name', 'quantity'];
  const allowedDims: StoredAppSettings['photoMaxDimension'][] = [1024, 1600, 2048];
  const parsedDim = Number(input.photoMaxDimension) as StoredAppSettings['photoMaxDimension'];

  return {
    aiProvider: allowedProviders.includes(input.aiProvider as AiProviderType)
      ? (input.aiProvider as AiProviderType)
      : DEFAULT_SETTINGS.aiProvider,
    autoIdentifyPhotos:
      typeof input.autoIdentifyPhotos === 'boolean'
        ? input.autoIdentifyPhotos
        : DEFAULT_SETTINGS.autoIdentifyPhotos,
    geminiModel:
      typeof input.geminiModel === 'string' && input.geminiModel.trim()
        ? input.geminiModel.trim().slice(0, 80)
        : DEFAULT_SETTINGS.geminiModel,
    ollamaBaseUrl: sanitizeHttpUrl(input.ollamaBaseUrl, DEFAULT_SETTINGS.ollamaBaseUrl),
    ollamaVisionModel:
      typeof input.ollamaVisionModel === 'string'
        ? input.ollamaVisionModel.trim().slice(0, 100)
        : DEFAULT_SETTINGS.ollamaVisionModel,
    ollamaTextModel:
      typeof input.ollamaTextModel === 'string'
        ? input.ollamaTextModel.trim().slice(0, 100)
        : '',
    openaiBaseUrl: sanitizeHttpUrl(input.openaiBaseUrl, DEFAULT_SETTINGS.openaiBaseUrl),
    openaiModel:
      typeof input.openaiModel === 'string' && input.openaiModel.trim()
        ? input.openaiModel.trim().slice(0, 100)
        : DEFAULT_SETTINGS.openaiModel,
    qrBaseUrl: sanitizeHttpUrl(input.qrBaseUrl, ''),
    defaultStickerMinimal:
      typeof input.defaultStickerMinimal === 'boolean'
        ? input.defaultStickerMinimal
        : DEFAULT_SETTINGS.defaultStickerMinimal,
    defaultStickerSize: allowedSizes.includes(input.defaultStickerSize as StoredAppSettings['defaultStickerSize'])
      ? (input.defaultStickerSize as StoredAppSettings['defaultStickerSize'])
      : DEFAULT_SETTINGS.defaultStickerSize,
    assetTagPrefix: sanitizePrefix(input.assetTagPrefix, DEFAULT_SETTINGS.assetTagPrefix),
    boxCodePrefix: sanitizePrefix(input.boxCodePrefix, DEFAULT_SETTINGS.boxCodePrefix),
    rigCodePrefix: sanitizePrefix(input.rigCodePrefix, DEFAULT_SETTINGS.rigCodePrefix),
    warnDuplicateTags:
      typeof input.warnDuplicateTags === 'boolean'
        ? input.warnDuplicateTags
        : DEFAULT_SETTINGS.warnDuplicateTags,
    defaultSort: allowedSorts.includes(input.defaultSort as StoredAppSettings['defaultSort'])
      ? (input.defaultSort as StoredAppSettings['defaultSort'])
      : DEFAULT_SETTINGS.defaultSort,
    photoMaxDimension: allowedDims.includes(parsedDim) ? parsedDim : DEFAULT_SETTINGS.photoMaxDimension,
    defaultOpenStickerAfterSave:
      typeof input.defaultOpenStickerAfterSave === 'boolean'
        ? input.defaultOpenStickerAfterSave
        : DEFAULT_SETTINGS.defaultOpenStickerAfterSave,
    defaultContinuousSnap:
      typeof input.defaultContinuousSnap === 'boolean'
        ? input.defaultContinuousSnap
        : DEFAULT_SETTINGS.defaultContinuousSnap,
  };
}

function readSettings(): StoredAppSettings {
  ensureDataDirs();
  if (!fs.existsSync(SETTINGS_FILE)) {
    return { ...DEFAULT_SETTINGS };
  }
  try {
    const raw = fs.readFileSync(SETTINGS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredAppSettings>;
    return sanitizeSettings({ ...DEFAULT_SETTINGS, ...parsed });
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function writeSettings(next: StoredAppSettings) {
  ensureDataDirs();
  const tmpFile = `${SETTINGS_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmpFile, SETTINGS_FILE);
}

function getEnvStatus() {
  return {
    geminiKeySet: Boolean(process.env.GEMINI_API_KEY?.trim()),
    openaiKeySet: Boolean(process.env.OPENAI_API_KEY?.trim()),
    aiKeySet: Boolean(process.env.AI_API_KEY?.trim()),
  };
}

function getStorageStats() {
  ensureDataDirs();
  const db = readDb();
  let dbBytes = 0;
  try {
    if (fs.existsSync(DB_FILE)) {
      dbBytes = fs.statSync(DB_FILE).size;
    }
  } catch {
    dbBytes = 0;
  }
  let photoCount = 0;
  let photoBytes = 0;
  try {
    for (const file of fs.readdirSync(PHOTOS_DIR)) {
      if (file.endsWith('.jpg') || file.endsWith('.png') || file.endsWith('.webp')) {
        photoCount += 1;
        photoBytes += fs.statSync(path.join(PHOTOS_DIR, file)).size;
      }
    }
  } catch {
    photoCount = 0;
    photoBytes = 0;
  }
  return {
    itemCount: db.hardwareItems.length,
    locationCount: db.locations.length,
    photoCount,
    photoBytes,
    dbBytes,
    dataDir: DATA_DIR,
  };
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as Record<string, unknown>;
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
    }
    throw new Error('Model did not return valid JSON hardware details.');
  }
}

function normalizeIdentifiedHardware(parsed: Record<string, unknown>) {
  const rawCat = String(parsed.category ?? 'component').toLowerCase().trim();
  const category = VALID_CATEGORIES.includes(rawCat) ? rawCat : 'component';
  return {
    name: String(parsed.name ?? '').trim().slice(0, 140),
    category,
    manufacturer: String(parsed.manufacturer ?? '').trim().slice(0, 80),
    model: String(parsed.model ?? '').trim().slice(0, 100),
    specs: String(parsed.specs ?? '').trim().slice(0, 400),
    ports: Array.isArray(parsed.ports)
      ? parsed.ports.map((p) => String(p).trim()).filter(Boolean).slice(0, 12)
      : [],
    tags: Array.isArray(parsed.tags)
      ? parsed.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 10)
      : [],
    notes: String(parsed.notes ?? '').trim().slice(0, 600),
  };
}

const VALID_CATEGORIES = [
  'gpu',
  'cpu',
  'motherboard',
  'ram',
  'storage',
  'network',
  'sbc',
  'psu',
  'machine',
  'peripheral',
  'cable',
  'component',
  'other',
];

async function startServer() {
  ensureDataDirs();
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'racktag', mode: 'local-self-hosted' });
  });

  // --- Local Self-Hosted Inventory Persistence ---
  app.get('/api/inventory', (_req: Request, res: Response) => {
    const db = readDb();
    res.json(db);
  });

  app.post('/api/locations', (req: Request, res: Response) => {
    const record = req.body as StoredLocationRecord;
    if (!record || !isSafeId(record.id)) {
      res.status(400).json({ error: 'Valid location ID is required.' });
      return;
    }
    const db = readDb();
    const now = new Date().toISOString();
    const next: StoredLocationRecord = {
      ...record,
      ownerId: 'local',
      createdAt: record.createdAt || now,
      updatedAt: now,
    };
    db.locations = [next, ...db.locations.filter((l) => l.id !== next.id)];
    writeDb(db);
    res.json({ location: next });
  });

  app.put('/api/locations/:id', (req: Request, res: Response) => {
    const { id } = req.params;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Invalid location ID.' });
      return;
    }
    const db = readDb();
    const idx = db.locations.findIndex((l) => l.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Location not found.' });
      return;
    }
    const updates = req.body as Partial<StoredLocationRecord>;
    const updated: StoredLocationRecord = {
      ...db.locations[idx],
      ...updates,
      id,
      ownerId: 'local',
      updatedAt: new Date().toISOString(),
    };
    db.locations[idx] = updated;
    writeDb(db);
    res.json({ location: updated });
  });

  app.delete('/api/locations/:id', (req: Request, res: Response) => {
    const { id } = req.params;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Invalid location ID.' });
      return;
    }
    const db = readDb();
    db.locations = db.locations.filter((l) => l.id !== id);
    writeDb(db);
    res.json({ ok: true });
  });

  app.post('/api/hardware', (req: Request, res: Response) => {
    const record = req.body as StoredHardwareRecord;
    if (!record || !isSafeId(record.id)) {
      res.status(400).json({ error: 'Valid hardware ID is required.' });
      return;
    }
    const db = readDb();
    const now = new Date().toISOString();
    const next: StoredHardwareRecord = {
      ...record,
      ownerId: 'local',
      createdAt: record.createdAt || now,
      updatedAt: now,
    };
    db.hardwareItems = [next, ...db.hardwareItems.filter((i) => i.id !== next.id)];
    writeDb(db);
    res.json({ item: next });
  });

  app.put('/api/hardware/:id', (req: Request, res: Response) => {
    const { id } = req.params;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Invalid hardware ID.' });
      return;
    }
    const db = readDb();
    const idx = db.hardwareItems.findIndex((i) => i.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Hardware item not found.' });
      return;
    }
    const updates = req.body as Partial<StoredHardwareRecord>;
    const updated: StoredHardwareRecord = {
      ...db.hardwareItems[idx],
      ...updates,
      id,
      ownerId: 'local',
      updatedAt: new Date().toISOString(),
    };
    db.hardwareItems[idx] = updated;
    writeDb(db);
    res.json({ item: updated });
  });

  app.delete('/api/hardware/:id', (req: Request, res: Response) => {
    const { id } = req.params;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Invalid hardware ID.' });
      return;
    }
    const db = readDb();
    db.hardwareItems = db.hardwareItems.filter((i) => i.id !== id);
    writeDb(db);
    const photoFile = path.join(PHOTOS_DIR, `${id}.jpg`);
    if (fs.existsSync(photoFile)) {
      fs.unlinkSync(photoFile);
    }
    res.json({ ok: true });
  });

  app.post('/api/inventory/bulk', (req: Request, res: Response) => {
    const body = req.body as Partial<LocalDbState>;
    const db = readDb();
    if (Array.isArray(body.locations)) {
      const existingLocIds = new Set(db.locations.map((l) => l.id));
      for (const loc of body.locations) {
        if (loc && isSafeId(loc.id) && !existingLocIds.has(loc.id)) {
          db.locations.push({ ...loc, ownerId: 'local' });
        }
      }
    }
    if (Array.isArray(body.hardwareItems)) {
      const existingItemIds = new Set(db.hardwareItems.map((i) => i.id));
      for (const item of body.hardwareItems) {
        if (item && isSafeId(item.id) && !existingItemIds.has(item.id)) {
          db.hardwareItems.push({ ...item, ownerId: 'local' });
        }
      }
    }
    writeDb(db);
    res.json(db);
  });

  app.post('/api/inventory/clear', (_req: Request, res: Response) => {
    try {
      ensureDataDirs();
      writeDb({ locations: [], hardwareItems: [] });
      for (const file of fs.readdirSync(PHOTOS_DIR)) {
        if (file.endsWith('.jpg') || file.endsWith('.png') || file.endsWith('.webp')) {
          fs.unlinkSync(path.join(PHOTOS_DIR, file));
        }
      }
      res.json({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to clear inventory.';
      res.status(500).json({ error: message });
    }
  });

  // --- Local Hardware Photos ---
  app.post('/api/photos/:id', (req: Request, res: Response) => {
    const { id } = req.params;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Invalid photo ID.' });
      return;
    }
    const body = req.body as { dataUrl?: string };
    if (!body.dataUrl || typeof body.dataUrl !== 'string') {
      res.status(400).json({ error: 'Photo dataUrl is required.' });
      return;
    }
    const base64 = body.dataUrl.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    const buffer = Buffer.from(base64, 'base64');
    if (buffer.length > 5 * 1024 * 1024) {
      res.status(413).json({ error: 'Photo exceeds 5MB limit.' });
      return;
    }
    ensureDataDirs();
    fs.writeFileSync(path.join(PHOTOS_DIR, `${id}.jpg`), buffer);
    res.json({ ok: true });
  });

  app.get('/api/photos/:id', (req: Request, res: Response) => {
    const { id } = req.params;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Invalid photo ID.' });
      return;
    }
    const photoPath = path.join(PHOTOS_DIR, `${id}.jpg`);
    if (!fs.existsSync(photoPath)) {
      res.status(404).json({ error: 'Photo not found.' });
      return;
    }
    res.sendFile(photoPath);
  });

  // --- Self-Hosted Settings & Provider Discovery ---
  app.get('/api/settings', (_req: Request, res: Response) => {
    res.json({ settings: readSettings(), envStatus: getEnvStatus(), storageStats: getStorageStats() });
  });

  app.put('/api/settings', (req: Request, res: Response) => {
    const incoming = (req.body ?? {}) as Partial<StoredAppSettings>;
    const current = readSettings();
    const next = sanitizeSettings({ ...current, ...incoming });
    writeSettings(next);
    res.json({ settings: next, envStatus: getEnvStatus(), storageStats: getStorageStats() });
  });

  app.post('/api/settings/ollama-models', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as { baseUrl?: string };
      const settings = readSettings();
      const baseUrl = sanitizeHttpUrl(body.baseUrl || settings.ollamaBaseUrl, '');
      if (!baseUrl) {
        res.status(400).json({ error: 'Enter a valid http:// or https:// Ollama server URL.' });
        return;
      }
      const resp = await fetch(`${baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) {
        res.status(502).json({ error: `Ollama returned HTTP ${resp.status} from ${baseUrl}/api/tags.` });
        return;
      }
      const data = (await resp.json()) as { models?: Array<{ name?: string }> };
      const models = Array.isArray(data.models)
        ? data.models.map((m) => String(m.name ?? '').trim()).filter(Boolean)
        : [];
      res.json({ models });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not reach Ollama server.';
      res.status(502).json({ error: `Could not reach Ollama server: ${message}` });
    }
  });

  app.post('/api/settings/test-ai', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Partial<StoredAppSettings>;
      const settings = sanitizeSettings({ ...readSettings(), ...body });
      const envStatus = getEnvStatus();

      if (settings.aiProvider === 'off') {
        res.json({ ok: true, message: 'AI recognition is disabled. Everything runs 100% locally.' });
        return;
      }

      if (settings.aiProvider === 'gemini') {
        if (!envStatus.geminiKeySet) {
          res.status(400).json({
            ok: false,
            error: 'GEMINI_API_KEY is not set in the container environment variables yet.',
          });
          return;
        }
        res.json({
          ok: true,
          message: `Google Gemini key detected on server (model: ${settings.geminiModel}).`,
        });
        return;
      }

      if (settings.aiProvider === 'ollama') {
        if (!settings.ollamaBaseUrl) {
          res.status(400).json({ ok: false, error: 'Enter your Ollama server URL first.' });
          return;
        }
        const resp = await fetch(`${settings.ollamaBaseUrl}/api/tags`, {
          signal: AbortSignal.timeout(10000),
        });
        if (!resp.ok) {
          res.status(502).json({ ok: false, error: `Ollama returned HTTP ${resp.status}.` });
          return;
        }
        const data = (await resp.json()) as { models?: Array<{ name?: string }> };
        const models = Array.isArray(data.models) ? data.models.map((m) => String(m.name ?? '')) : [];
        const hasModel =
          !settings.ollamaVisionModel ||
          models.some((m) => m === settings.ollamaVisionModel || m.startsWith(`${settings.ollamaVisionModel}:`));
        res.json({
          ok: true,
          message: hasModel
            ? `Connected to Ollama (${models.length} model${models.length === 1 ? '' : 's'} found).`
            : `Connected to Ollama, but "${settings.ollamaVisionModel}" was not found. Pick one from Fetch Models.`,
        });
        return;
      }

      // openai-compat
      if (!settings.openaiBaseUrl) {
        res.status(400).json({ ok: false, error: 'Enter an OpenAI-compatible base URL first.' });
        return;
      }
      const token = process.env.AI_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim() || '';
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const resp = await fetch(`${settings.openaiBaseUrl}/models`, {
        headers,
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) {
        res.status(502).json({
          ok: false,
          error: `Endpoint returned HTTP ${resp.status} from ${settings.openaiBaseUrl}/models.`,
        });
        return;
      }
      res.json({
        ok: true,
        message: `Connected to OpenAI-compatible server (${token ? 'using server API key' : 'no auth header needed'}).`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Connection test failed.';
      res.status(502).json({ ok: false, error: message });
    }
  });

  // --- Multi-Provider AI Hardware Vision & Advisor ---
  app.post('/api/ai/identify-hardware', async (req: Request, res: Response) => {
    try {
      const settings = readSettings();
      if (settings.aiProvider === 'off') {
        res.status(400).json({
          error: 'AI photo recognition is turned off in Settings. You can still save the photo and enter details manually.',
        });
        return;
      }

      const body = req.body as {
        imageBase64?: string;
        mimeType?: string;
        hint?: string;
      };

      if (!body.imageBase64 || typeof body.imageBase64 !== 'string') {
        res.status(400).json({ error: 'An image is required to identify hardware.' });
        return;
      }

      const cleanBase64 = body.imageBase64.replace(/^data:[^;]+;base64,/, '');
      const mimeType = typeof body.mimeType === 'string' && body.mimeType.startsWith('image/')
        ? body.mimeType
        : 'image/jpeg';

      const promptText = [
        'Identify the computer, server, homelab, networking, or electronics hardware shown in this photo.',
        body.hint ? `Additional user note: ${body.hint}` : '',
        'Return accurate, concise technical details suitable for an inventory tag. If you cannot read an exact serial number or revision, leave model/manufacturer concise and note what is visible.',
        `Category must be one of: ${VALID_CATEGORIES.join(', ')}.`,
      ]
        .filter(Boolean)
        .join('\n');

      const systemPrompt =
        'You are a precision hardware inventory specialist. Inspect photos of GPUs, CPUs, RAM, NVMe/SATA drives, motherboards, Raspberry Pis/SBCs, HBAs, NICs, cables, and homelab servers. Return ONLY valid JSON with keys: name (string), category (string), manufacturer (string), model (string), specs (string under 250 chars), ports (array of strings), tags (array of lowercase strings), notes (string).';

      if (settings.aiProvider === 'ollama') {
        if (!settings.ollamaBaseUrl || !settings.ollamaVisionModel) {
          res.status(400).json({
            error: 'Set your Ollama server URL and vision model in Settings first.',
          });
          return;
        }
        const ollamaResp = await fetch(`${settings.ollamaBaseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(90000),
          body: JSON.stringify({
            model: settings.ollamaVisionModel,
            stream: false,
            format: 'json',
            messages: [
              { role: 'system', content: systemPrompt },
              {
                role: 'user',
                content: promptText,
                images: [cleanBase64],
              },
            ],
          }),
        });
        if (!ollamaResp.ok) {
          const text = await ollamaResp.text().catch(() => '');
          throw new Error(`Ollama returned HTTP ${ollamaResp.status}: ${text.slice(0, 200)}`);
        }
        const data = (await ollamaResp.json()) as { message?: { content?: string } };
        const raw = data.message?.content?.trim();
        if (!raw) {
          res.status(502).json({ error: 'Ollama did not return a response.' });
          return;
        }
        const result = normalizeIdentifiedHardware(extractJsonObject(raw));
        res.json({ result });
        return;
      }

      if (settings.aiProvider === 'openai-compat') {
        if (!settings.openaiBaseUrl || !settings.openaiModel) {
          res.status(400).json({
            error: 'Set your OpenAI-compatible base URL and model name in Settings first.',
          });
          return;
        }
        const token = process.env.AI_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim() || '';
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;

        const compatResp = await fetch(`${settings.openaiBaseUrl}/chat/completions`, {
          method: 'POST',
          headers,
          signal: AbortSignal.timeout(90000),
          body: JSON.stringify({
            model: settings.openaiModel,
            temperature: 0.2,
            messages: [
              { role: 'system', content: systemPrompt },
              {
                role: 'user',
                content: [
                  { type: 'text', text: promptText },
                  {
                    type: 'image_url',
                    image_url: { url: `data:${mimeType};base64,${cleanBase64}` },
                  },
                ],
              },
            ],
          }),
        });
        if (!compatResp.ok) {
          const text = await compatResp.text().catch(() => '');
          throw new Error(`AI server returned HTTP ${compatResp.status}: ${text.slice(0, 200)}`);
        }
        const data = (await compatResp.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const raw = data.choices?.[0]?.message?.content?.trim();
        if (!raw) {
          res.status(502).json({ error: 'AI server did not return a response.' });
          return;
        }
        const result = normalizeIdentifiedHardware(extractJsonObject(raw));
        res.json({ result });
        return;
      }

      // Default: Google Gemini
      const ai = getAiClient();
      const interaction = await ai.interactions.create({
        model: settings.geminiModel || 'gemini-4-hydrogen',
        system_instruction:
          'You are a precision hardware inventory specialist. Inspect photos of GPUs, CPUs, RAM, NVMe/SATA drives, motherboards, Raspberry Pis/SBCs, HBAs, NICs, cables, and homelab servers. Provide clean, accurate specifications without fluff.',
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: cleanBase64,
          },
          {
            type: 'text',
            text: promptText,
          },
        ],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Concise hardware item name (e.g. NVIDIA RTX 3060 12GB, Raspberry Pi 4B 8GB).' },
              category: { type: 'string', enum: VALID_CATEGORIES },
              manufacturer: { type: 'string', description: 'Brand or manufacturer name.' },
              model: { type: 'string', description: 'Model or part number if visible or recognizable.' },
              specs: { type: 'string', description: 'Key specs summary under 250 characters.' },
              ports: {
                type: 'array',
                items: { type: 'string' },
                description: 'Up to 6 visible ports, interfaces, or bus standards (e.g. PCIe 4.0 x16, SFP+, USB-C).',
              },
              tags: {
                type: 'array',
                items: { type: 'string' },
                description: 'Up to 5 short lowercase tags (e.g. cuda, 10gbe, nvme, pcie).',
              },
              notes: { type: 'string', description: 'Brief condition observation or compatibility tip.' },
            },
            required: ['name', 'category', 'manufacturer', 'model', 'specs', 'ports', 'tags', 'notes'],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: 'Gemini did not return structured hardware details.' });
        return;
      }

      const parsed = extractJsonObject(raw);
      res.json({ result: normalizeIdentifiedHardware(parsed) });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to analyze hardware image.';
      console.error('identify-hardware error:', message);
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/ai/advise', async (req: Request, res: Response) => {
    try {
      const settings = readSettings();
      if (settings.aiProvider === 'off') {
        res.status(400).json({ error: 'AI advisor is turned off in Settings.' });
        return;
      }

      const body = req.body as {
        inventorySummary?: string;
        question?: string;
      };

      if (!body.inventorySummary || typeof body.inventorySummary !== 'string') {
        res.status(400).json({ error: 'Inventory context is required.' });
        return;
      }

      const question = (body.question || 'What projects, upgrades, or homelab builds can I create with my current hardware?').slice(0, 1200);
      const advisorSystem =
        'You are an expert homelab, Unraid, Proxmox VE cluster, and hardware systems architect. Analyze the user\'s exact tracked hardware inventory—including what is currently installed in machines vs sitting spare in storage boxes—and give actionable, specific project ideas, upgrade paths, PCIe/power/storage compatibility notes, and step-by-step recommendations. Reference actual part names and box/machine locations from the inventory. Keep formatting crisp and scannable with clear headings and bullet points.';
      const userPrompt = `USER HARDWARE INVENTORY:\n${body.inventorySummary.slice(0, 24000)}\n\nUSER QUESTION:\n${question}`;

      if (settings.aiProvider === 'ollama') {
        const model = settings.ollamaTextModel || settings.ollamaVisionModel;
        if (!settings.ollamaBaseUrl || !model) {
          res.status(400).json({ error: 'Set your Ollama server URL and model in Settings first.' });
          return;
        }
        const ollamaResp = await fetch(`${settings.ollamaBaseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(120000),
          body: JSON.stringify({
            model,
            stream: false,
            messages: [
              { role: 'system', content: advisorSystem },
              { role: 'user', content: userPrompt },
            ],
          }),
        });
        if (!ollamaResp.ok) {
          throw new Error(`Ollama returned HTTP ${ollamaResp.status}.`);
        }
        const data = (await ollamaResp.json()) as { message?: { content?: string } };
        res.json({ advice: data.message?.content ?? '' });
        return;
      }

      if (settings.aiProvider === 'openai-compat') {
        if (!settings.openaiBaseUrl || !settings.openaiModel) {
          res.status(400).json({ error: 'Set your OpenAI-compatible URL and model in Settings first.' });
          return;
        }
        const token = process.env.AI_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim() || '';
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        const compatResp = await fetch(`${settings.openaiBaseUrl}/chat/completions`, {
          method: 'POST',
          headers,
          signal: AbortSignal.timeout(120000),
          body: JSON.stringify({
            model: settings.openaiModel,
            messages: [
              { role: 'system', content: advisorSystem },
              { role: 'user', content: userPrompt },
            ],
          }),
        });
        if (!compatResp.ok) {
          throw new Error(`AI server returned HTTP ${compatResp.status}.`);
        }
        const data = (await compatResp.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        res.json({ advice: data.choices?.[0]?.message?.content ?? '' });
        return;
      }

      const ai = getAiClient();
      const interaction = await ai.interactions.create({
        model: settings.geminiModel || 'gemini-4-hydrogen',
        system_instruction: advisorSystem,
        input: userPrompt,
        store: false,
      });

      res.json({ advice: interaction.output_text ?? '' });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to generate hardware advice.';
      console.error('advise error:', message);
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
const noop = () => {};
export class ErrorOverlay extends HTMLElement {
  constructor(err) {
    super();
    console.error('[vite]', err);
  }
}
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    decline: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RackTag self-hosted server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
