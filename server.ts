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
  status: 'stored' | 'installed' | 'loaned' | 'needs-repair' | 'retired';
  quantity: number;
  locationId: string;
  locationLabel: string;
  notes: string;
  qrPayload: string;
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

  // --- Gemini AI Hardware Vision & Advisor ---
  app.post('/api/ai/identify-hardware', async (req: Request, res: Response) => {
    try {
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

      const ai = getAiClient();
      const promptText = [
        'Identify the computer, server, homelab, networking, or electronics hardware shown in this photo.',
        body.hint ? `Additional user note: ${body.hint}` : '',
        'Return accurate, concise technical details suitable for an inventory tag. If you cannot read an exact serial number or revision, leave model/manufacturer concise and note what is visible.',
        `Category must be one of: ${VALID_CATEGORIES.join(', ')}.`,
      ]
        .filter(Boolean)
        .join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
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

      const parsed = JSON.parse(raw) as Record<string, unknown>;
      res.json({ result: parsed });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to analyze hardware image.';
      console.error('identify-hardware error:', message);
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/ai/advise', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        inventorySummary?: string;
        question?: string;
      };

      if (!body.inventorySummary || typeof body.inventorySummary !== 'string') {
        res.status(400).json({ error: 'Inventory context is required.' });
        return;
      }

      const question = (body.question || 'What projects, upgrades, or homelab builds can I create with my current hardware?').slice(0, 1200);
      const ai = getAiClient();

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction:
          'You are an expert homelab, Unraid, Proxmox VE cluster, and hardware systems architect. Analyze the user\'s exact tracked hardware inventory—including what is currently installed in machines vs sitting spare in storage boxes—and give actionable, specific project ideas, upgrade paths, PCIe/power/storage compatibility notes, and step-by-step recommendations. Reference actual part names and box/machine locations from the inventory. Keep formatting crisp and scannable with clear headings and bullet points.',
        input: `USER HARDWARE INVENTORY:\n${body.inventorySummary.slice(0, 24000)}\n\nUSER QUESTION:\n${question}`,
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
