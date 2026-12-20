import { buildQrDeepLink } from './qr';
import type {
  HardwareCategory,
  HardwareItem,
  HardwareStatus,
  HistoryEvent,
  LocationType,
  StorageLocation,
} from '../types/inventory';
import { FIELD_LIMITS, STATUS_LABELS } from '../types/inventory';

const LOCATIONS_STORAGE_KEY = 'racktag_locations_v1';
const ITEMS_STORAGE_KEY = 'racktag_items_v1';

type InventoryListener = (state: {
  locations: StorageLocation[];
  items: HardwareItem[];
}) => void;

const listeners = new Set<InventoryListener>();

function clampStr(val: string | undefined, maxLen: number): string {
  return (val ?? '').trim().slice(0, maxLen);
}

function sanitizeCode(raw: string, fallbackPrefix: string): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, FIELD_LIMITS.codeMax);
  if (cleaned.length > 0 && /^[a-zA-Z0-9_-]+$/.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

function generateDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

function sanitizeStringArray(arr: string[] | undefined, maxItems: number): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((s) => String(s).trim().slice(0, FIELD_LIMITS.tagItemMaxLen))
    .filter((s) => s.length > 0)
    .slice(0, maxItems);
}

const MAX_HISTORY_EVENTS = 25;

function appendHistory(existing: HistoryEvent[] | undefined, summary: string, timestamp?: string): HistoryEvent[] {
  const entry: HistoryEvent = {
    timestamp: timestamp || new Date().toISOString(),
    summary: summary.slice(0, 180),
  };
  return [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, MAX_HISTORY_EVENTS);
}

function shortLocName(label: string | undefined): string {
  const trimmed = (label ?? '').trim();
  return trimmed || 'Unassigned';
}

function readLocalState(): { locations: StorageLocation[]; items: HardwareItem[] } {
  try {
    const rawLoc = localStorage.getItem(LOCATIONS_STORAGE_KEY);
    const rawItems = localStorage.getItem(ITEMS_STORAGE_KEY);
    const locations = rawLoc ? (JSON.parse(rawLoc) as StorageLocation[]) : [];
    const items = rawItems ? (JSON.parse(rawItems) as HardwareItem[]) : [];
    return {
      locations: Array.isArray(locations) ? locations : [],
      items: Array.isArray(items) ? items : [],
    };
  } catch {
    return { locations: [], items: [] };
  }
}

function writeLocalState(locations: StorageLocation[], items: HardwareItem[]) {
  try {
    localStorage.setItem(LOCATIONS_STORAGE_KEY, JSON.stringify(locations));
    localStorage.setItem(ITEMS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
  for (const listener of listeners) {
    listener({ locations, items });
  }
}

export function subscribeInventory(listener: InventoryListener): () => void {
  listeners.add(listener);
  listener(readLocalState());
  return () => {
    listeners.delete(listener);
  };
}

export async function syncInventoryFromServer(): Promise<{
  locations: StorageLocation[];
  items: HardwareItem[];
}> {
  const local = readLocalState();
  try {
    const resp = await fetch('/api/inventory');
    if (!resp.ok) return local;
    const server = (await resp.json()) as {
      locations?: StorageLocation[];
      hardwareItems?: HardwareItem[];
    };
    const serverLocs = Array.isArray(server.locations) ? server.locations : [];
    const serverItems = Array.isArray(server.hardwareItems) ? server.hardwareItems : [];

    // Merge local-only records created while offline into server
    if (local.locations.length > 0 || local.items.length > 0) {
      const serverLocIds = new Set(serverLocs.map((l) => l.id));
      const serverItemIds = new Set(serverItems.map((i) => i.id));
      const missingLocs = local.locations.filter((l) => !serverLocIds.has(l.id));
      const missingItems = local.items.filter((i) => !serverItemIds.has(i.id));
      if (missingLocs.length > 0 || missingItems.length > 0) {
        const mergeResp = await fetch('/api/inventory/bulk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            locations: missingLocs,
            hardwareItems: missingItems,
          }),
        });
        if (mergeResp.ok) {
          const merged = (await mergeResp.json()) as {
            locations: StorageLocation[];
            hardwareItems: HardwareItem[];
          };
          writeLocalState(merged.locations, merged.hardwareItems);
          return { locations: merged.locations, items: merged.hardwareItems };
        }
      }
    }

    writeLocalState(serverLocs, serverItems);
    return { locations: serverLocs, items: serverItems };
  } catch {
    return local;
  }
}

export interface LocationInput {
  code: string;
  name: string;
  locationType: LocationType;
  room: string;
  position: string;
  description: string;
  specs: string;
}

export async function createLocation(input: LocationInput): Promise<StorageLocation> {
  const id = generateDocId('loc');
  const now = new Date().toISOString();
  const code = sanitizeCode(input.code || input.name, input.locationType === 'machine' ? 'RIG' : 'BOX');
  const record: StorageLocation = {
    id,
    ownerId: 'local',
    code,
    name: clampStr(input.name, FIELD_LIMITS.locationNameMax) || code,
    locationType: input.locationType,
    room: clampStr(input.room, FIELD_LIMITS.roomMax),
    position: clampStr(input.position, FIELD_LIMITS.positionMax),
    description: clampStr(input.description, FIELD_LIMITS.locationDescMax),
    specs: clampStr(input.specs, FIELD_LIMITS.locationSpecsMax),
    qrPayload: buildQrDeepLink('loc', id).slice(0, FIELD_LIMITS.qrPayloadMax),
    createdAt: now,
    updatedAt: now,
  };

  const state = readLocalState();
  writeLocalState([record, ...state.locations], state.items);

  try {
    await fetch('/api/locations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
  } catch {
    // Offline: saved in localStorage and will sync on reconnect
  }

  return record;
}

export async function updateLocation(id: string, input: LocationInput): Promise<void> {
  const state = readLocalState();
  const existing = state.locations.find((l) => l.id === id);
  const code = sanitizeCode(input.code || input.name, input.locationType === 'machine' ? 'RIG' : 'BOX');
  const now = new Date().toISOString();
  const updated: StorageLocation = {
    id,
    ownerId: 'local',
    code,
    name: clampStr(input.name, FIELD_LIMITS.locationNameMax) || code,
    locationType: input.locationType,
    room: clampStr(input.room, FIELD_LIMITS.roomMax),
    position: clampStr(input.position, FIELD_LIMITS.positionMax),
    description: clampStr(input.description, FIELD_LIMITS.locationDescMax),
    specs: clampStr(input.specs, FIELD_LIMITS.locationSpecsMax),
    qrPayload: existing?.qrPayload || buildQrDeepLink('loc', id).slice(0, FIELD_LIMITS.qrPayloadMax),
    isUnclaimed: false,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  const nextLocations = state.locations.map((l) => (l.id === id ? updated : l));
  writeLocalState(nextLocations, state.items);

  try {
    await fetch(`/api/locations/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updated),
    });
  } catch {
    // Offline fallback preserved
  }
}

export async function deleteLocation(id: string): Promise<void> {
  const state = readLocalState();
  writeLocalState(
    state.locations.filter((l) => l.id !== id),
    state.items
  );

  try {
    await fetch(`/api/locations/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch {
    // Offline fallback
  }
}

export interface HardwareInput {
  assetTag: string;
  name: string;
  category: HardwareCategory;
  manufacturer: string;
  model: string;
  serialNumber: string;
  specs: string;
  ports: string[];
  tags: string[];
  status: HardwareStatus;
  quantity: number;
  locationId: string;
  locationLabel: string;
  notes: string;
}

export async function createHardwareItem(
  input: HardwareInput,
  customId?: string
): Promise<HardwareItem> {
  const id = customId && /^[a-zA-Z0-9_-]+$/.test(customId) ? customId : generateDocId('hw');
  const now = new Date().toISOString();
  const assetTag = sanitizeCode(input.assetTag || input.name, 'HW');
  const quantity = Math.min(
    FIELD_LIMITS.quantityMax,
    Math.max(FIELD_LIMITS.quantityMin, Math.trunc(Number(input.quantity) || 1))
  );

  const record: HardwareItem = {
    id,
    ownerId: 'local',
    assetTag,
    name: clampStr(input.name, FIELD_LIMITS.itemNameMax) || assetTag,
    category: input.category,
    manufacturer: clampStr(input.manufacturer, FIELD_LIMITS.manufacturerMax),
    model: clampStr(input.model, FIELD_LIMITS.modelMax),
    serialNumber: clampStr(input.serialNumber, FIELD_LIMITS.serialMax),
    specs: clampStr(input.specs, FIELD_LIMITS.itemSpecsMax),
    ports: sanitizeStringArray(input.ports, FIELD_LIMITS.portsMaxItems),
    tags: sanitizeStringArray(input.tags, FIELD_LIMITS.tagsMaxItems),
    status: input.status,
    quantity,
    locationId: clampStr(input.locationId, FIELD_LIMITS.idMax),
    locationLabel: clampStr(input.locationLabel, FIELD_LIMITS.locationLabelMax),
    notes: clampStr(input.notes, FIELD_LIMITS.notesMax),
    qrPayload: buildQrDeepLink('item', id).slice(0, FIELD_LIMITS.qrPayloadMax),
    isUnclaimed: false,
    history: appendHistory(
      undefined,
      `Added to ${shortLocName(input.locationLabel)} (${STATUS_LABELS[input.status]})`,
      now
    ),
    createdAt: now,
    updatedAt: now,
  };

  const state = readLocalState();
  writeLocalState(state.locations, [record, ...state.items]);

  try {
    await fetch('/api/hardware', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
  } catch {
    // Offline fallback preserved
  }

  return record;
}

export async function updateHardwareItem(id: string, input: HardwareInput): Promise<void> {
  const state = readLocalState();
  const existing = state.items.find((i) => i.id === id);
  const now = new Date().toISOString();
  const assetTag = sanitizeCode(input.assetTag || input.name, 'HW');
  const quantity = Math.min(
    FIELD_LIMITS.quantityMax,
    Math.max(FIELD_LIMITS.quantityMin, Math.trunc(Number(input.quantity) || 1))
  );

  let nextHistory = Array.isArray(existing?.history) ? existing.history : [];
  const nextLocLabel = clampStr(input.locationLabel, FIELD_LIMITS.locationLabelMax);
  const nextLocId = clampStr(input.locationId, FIELD_LIMITS.idMax);
  if (existing) {
    if (existing.isUnclaimed) {
      nextHistory = appendHistory(
        nextHistory,
        `Claimed blank sticker as ${clampStr(input.name, FIELD_LIMITS.itemNameMax) || assetTag}`,
        now
      );
    }
    if (existing.locationId !== nextLocId) {
      nextHistory = appendHistory(
        nextHistory,
        `Moved ${shortLocName(existing.locationLabel)} → ${shortLocName(nextLocLabel)}`,
        now
      );
    }
    if (existing.status !== input.status) {
      nextHistory = appendHistory(
        nextHistory,
        `Status changed ${STATUS_LABELS[existing.status]} → ${STATUS_LABELS[input.status]}`,
        now
      );
    }
  }

  const updated: HardwareItem = {
    id,
    ownerId: 'local',
    assetTag,
    name: clampStr(input.name, FIELD_LIMITS.itemNameMax) || assetTag,
    category: input.category,
    manufacturer: clampStr(input.manufacturer, FIELD_LIMITS.manufacturerMax),
    model: clampStr(input.model, FIELD_LIMITS.modelMax),
    serialNumber: clampStr(input.serialNumber, FIELD_LIMITS.serialMax),
    specs: clampStr(input.specs, FIELD_LIMITS.itemSpecsMax),
    ports: sanitizeStringArray(input.ports, FIELD_LIMITS.portsMaxItems),
    tags: sanitizeStringArray(input.tags, FIELD_LIMITS.tagsMaxItems),
    status: input.status,
    quantity,
    locationId: nextLocId,
    locationLabel: nextLocLabel,
    notes: clampStr(input.notes, FIELD_LIMITS.notesMax),
    qrPayload: existing?.qrPayload || buildQrDeepLink('item', id).slice(0, FIELD_LIMITS.qrPayloadMax),
    isUnclaimed: false,
    history: nextHistory,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  writeLocalState(
    state.locations,
    state.items.map((i) => (i.id === id ? updated : i))
  );

  try {
    await fetch(`/api/hardware/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updated),
    });
  } catch {
    // Offline fallback preserved
  }
}

export async function relocateHardwareItem(
  id: string,
  status: HardwareStatus,
  locationId: string,
  locationLabel: string
): Promise<void> {
  const state = readLocalState();
  const existing = state.items.find((i) => i.id === id);
  if (!existing) return;

  const now = new Date().toISOString();
  const nextLocId = clampStr(locationId, FIELD_LIMITS.idMax);
  const nextLocLabel = clampStr(locationLabel, FIELD_LIMITS.locationLabelMax);
  let nextHistory = Array.isArray(existing.history) ? existing.history : [];
  if (existing.locationId !== nextLocId) {
    nextHistory = appendHistory(
      nextHistory,
      `Moved ${shortLocName(existing.locationLabel)} → ${shortLocName(nextLocLabel)}`,
      now
    );
  }
  if (existing.status !== status) {
    nextHistory = appendHistory(
      nextHistory,
      `Status changed ${STATUS_LABELS[existing.status]} → ${STATUS_LABELS[status]}`,
      now
    );
  }

  const updated: HardwareItem = {
    ...existing,
    status,
    locationId: nextLocId,
    locationLabel: nextLocLabel,
    history: nextHistory,
    updatedAt: now,
  };

  writeLocalState(
    state.locations,
    state.items.map((i) => (i.id === id ? updated : i))
  );

  try {
    await fetch(`/api/hardware/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updated),
    });
  } catch {
    // Offline fallback preserved
  }
}

export function normalizeCodeForCompare(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, FIELD_LIMITS.codeMax);
}

export function getNextAssetTag(items: HardwareItem[], prefix = 'HW'): string {
  const safePrefix = (prefix.trim().toUpperCase().replace(/[^A-Z0-9_-]+/g, '') || 'HW').slice(0, 12);
  const escaped = safePrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`^${escaped}-(\\d+)$`, 'i');
  let maxNum = 100;
  for (const item of items) {
    const match = item.assetTag.match(regex);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }
  return `${safePrefix}-${maxNum + 1}`;
}

export function getNextLocationCode(
  locations: StorageLocation[],
  locationType: LocationType,
  customPrefix?: string
): string {
  const fallback = locationType === 'machine' ? 'RIG' : 'BOX';
  const raw = (customPrefix ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]+/g, '').slice(0, 12);
  const prefix = raw || fallback;
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`^${escaped}-(\\d+)$`, 'i');
  let maxNum = 0;
  for (const loc of locations) {
    const match = loc.code.match(regex);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(2, '0')}`;
}

export function findDuplicateAssetTag(
  items: HardwareItem[],
  candidateTag: string,
  excludeId?: string
): HardwareItem | undefined {
  const norm = normalizeCodeForCompare(candidateTag);
  if (!norm) return undefined;
  return items.find(
    (item) => item.id !== excludeId && normalizeCodeForCompare(item.assetTag) === norm
  );
}

export function findDuplicateLocationCode(
  locations: StorageLocation[],
  candidateCode: string,
  excludeId?: string
): StorageLocation | undefined {
  const norm = normalizeCodeForCompare(candidateCode);
  if (!norm) return undefined;
  return locations.find(
    (loc) => loc.id !== excludeId && normalizeCodeForCompare(loc.code) === norm
  );
}

export async function bulkCreateHardwareItems(inputs: HardwareInput[]): Promise<HardwareItem[]> {
  if (inputs.length === 0) return [];
  const state = readLocalState();
  const now = new Date().toISOString();
  const created: HardwareItem[] = [];
  const runningList = [...state.items];

  for (const input of inputs) {
    const id = generateDocId('hw');
    const fallbackTag = getNextAssetTag(runningList);
    const assetTag = sanitizeCode(input.assetTag || fallbackTag, 'HW');
    const quantity = Math.min(
      FIELD_LIMITS.quantityMax,
      Math.max(FIELD_LIMITS.quantityMin, Math.trunc(Number(input.quantity) || 1))
    );

    const record: HardwareItem = {
      id,
      ownerId: 'local',
      assetTag,
      name: clampStr(input.name, FIELD_LIMITS.itemNameMax) || assetTag,
      category: input.category,
      manufacturer: clampStr(input.manufacturer, FIELD_LIMITS.manufacturerMax),
      model: clampStr(input.model, FIELD_LIMITS.modelMax),
      serialNumber: clampStr(input.serialNumber, FIELD_LIMITS.serialMax),
      specs: clampStr(input.specs, FIELD_LIMITS.itemSpecsMax),
      ports: sanitizeStringArray(input.ports, FIELD_LIMITS.portsMaxItems),
      tags: sanitizeStringArray(input.tags, FIELD_LIMITS.tagsMaxItems),
      status: input.status,
      quantity,
      locationId: clampStr(input.locationId, FIELD_LIMITS.idMax),
      locationLabel: clampStr(input.locationLabel, FIELD_LIMITS.locationLabelMax),
      notes: clampStr(input.notes, FIELD_LIMITS.notesMax),
      qrPayload: buildQrDeepLink('item', id).slice(0, FIELD_LIMITS.qrPayloadMax),
      createdAt: now,
      updatedAt: now,
    };

    created.push(record);
    runningList.unshift(record);
  }

  writeLocalState(state.locations, runningList);

  try {
    await fetch('/api/inventory/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        locations: [],
        hardwareItems: created,
      }),
    });
  } catch {
    // Offline fallback preserved in localStorage
  }

  return created;
}

export async function deleteHardwareItem(id: string): Promise<void> {
  const state = readLocalState();
  writeLocalState(
    state.locations,
    state.items.filter((i) => i.id !== id)
  );

  try {
    await fetch(`/api/hardware/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch {
    // Offline fallback
  }
}

export async function restoreHardwareItem(item: HardwareItem): Promise<void> {
  const state = readLocalState();
  if (state.items.some((i) => i.id === item.id)) return;
  writeLocalState(state.locations, [item, ...state.items]);
  try {
    await fetch('/api/hardware', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    });
  } catch {
    // Offline fallback preserved
  }
}

export async function restoreLocation(loc: StorageLocation): Promise<void> {
  const state = readLocalState();
  if (state.locations.some((l) => l.id === loc.id)) return;
  writeLocalState([loc, ...state.locations], state.items);
  try {
    await fetch('/api/locations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(loc),
    });
  } catch {
    // Offline fallback preserved
  }
}

export async function bulkRelocateHardwareItems(
  ids: string[],
  status: HardwareStatus,
  locationId: string,
  locationLabel: string
): Promise<number> {
  if (ids.length === 0) return 0;
  const idSet = new Set(ids);
  const state = readLocalState();
  const now = new Date().toISOString();
  const nextLocId = clampStr(locationId, FIELD_LIMITS.idMax);
  const nextLocLabel = clampStr(locationLabel, FIELD_LIMITS.locationLabelMax);
  const changed: HardwareItem[] = [];

  const nextItems = state.items.map((item) => {
    if (!idSet.has(item.id)) return item;
    let nextHistory = Array.isArray(item.history) ? item.history : [];
    if (item.locationId !== nextLocId) {
      nextHistory = appendHistory(
        nextHistory,
        `Bulk moved ${shortLocName(item.locationLabel)} → ${shortLocName(nextLocLabel)}`,
        now
      );
    }
    if (item.status !== status) {
      nextHistory = appendHistory(
        nextHistory,
        `Status changed ${STATUS_LABELS[item.status]} → ${STATUS_LABELS[status]}`,
        now
      );
    }
    const updated: HardwareItem = {
      ...item,
      status,
      locationId: nextLocId,
      locationLabel: nextLocLabel,
      history: nextHistory,
      updatedAt: now,
    };
    changed.push(updated);
    return updated;
  });

  writeLocalState(state.locations, nextItems);

  await Promise.all(
    changed.map(async (item) => {
      try {
        await fetch(`/api/hardware/${encodeURIComponent(item.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item),
        });
      } catch {
        // Offline fallback preserved
      }
    })
  );

  return changed.length;
}

export async function generateBlankStickers(
  kind: 'item' | 'loc',
  count: number,
  locationType: LocationType = 'box',
  prefix?: string
): Promise<{ items: HardwareItem[]; locations: StorageLocation[] }> {
  const safeCount = Math.max(1, Math.min(40, Math.trunc(count) || 1));
  const state = readLocalState();
  const now = new Date().toISOString();

  if (kind === 'item') {
    const createdItems: HardwareItem[] = [];
    const runningItems = [...state.items];
    for (let i = 0; i < safeCount; i++) {
      const id = generateDocId('hw');
      const assetTag = getNextAssetTag(runningItems, prefix);
      const record: HardwareItem = {
        id,
        ownerId: 'local',
        assetTag,
        name: `Unclaimed Tag ${assetTag}`,
        category: 'other',
        manufacturer: '',
        model: '',
        serialNumber: '',
        specs: '',
        ports: [],
        tags: ['unclaimed'],
        status: 'stored',
        quantity: 1,
        locationId: '',
        locationLabel: '',
        notes: '',
        qrPayload: buildQrDeepLink('item', id).slice(0, FIELD_LIMITS.qrPayloadMax),
        isUnclaimed: true,
        history: appendHistory(undefined, 'Pre-printed blank QR sticker created', now),
        createdAt: now,
        updatedAt: now,
      };
      createdItems.push(record);
      runningItems.unshift(record);
    }

    writeLocalState(state.locations, runningItems);
    try {
      await fetch('/api/inventory/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locations: [], hardwareItems: createdItems }),
      });
    } catch {
      // Offline fallback preserved
    }
    return { items: createdItems, locations: [] };
  }

  const createdLocs: StorageLocation[] = [];
  const runningLocs = [...state.locations];
  for (let i = 0; i < safeCount; i++) {
    const id = generateDocId('loc');
    const code = getNextLocationCode(runningLocs, locationType, prefix);
    const record: StorageLocation = {
      id,
      ownerId: 'local',
      code,
      name: `Unclaimed ${locationType === 'machine' ? 'Node' : 'Box'} ${code}`,
      locationType,
      room: '',
      position: '',
      description: '',
      specs: '',
      qrPayload: buildQrDeepLink('loc', id).slice(0, FIELD_LIMITS.qrPayloadMax),
      isUnclaimed: true,
      createdAt: now,
      updatedAt: now,
    };
    createdLocs.push(record);
    runningLocs.unshift(record);
  }

  writeLocalState(runningLocs, state.items);
  try {
    await fetch('/api/inventory/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locations: createdLocs, hardwareItems: [] }),
    });
  } catch {
    // Offline fallback preserved
  }
  return { items: [], locations: createdLocs };
}

export async function clearAllInventory(): Promise<void> {
  writeLocalState([], []);
  try {
    await fetch('/api/inventory/clear', { method: 'POST' });
  } catch {
    // Offline fallback preserved
  }
}

export async function seedHomelabStarter(): Promise<void> {
  const now = new Date().toISOString();
  const unraidId = generateDocId('loc');
  const proxmoxId = generateDocId('loc');
  const boxGpuId = generateDocId('loc');
  const boxNetId = generateDocId('loc');

  const locationsToSeed: StorageLocation[] = [
    {
      id: unraidId,
      ownerId: 'local',
      code: 'RIG-UNRAID',
      name: 'Unraid Storage & Media Server',
      locationType: 'machine',
      room: 'Server Closet',
      position: 'Rack Bay 1 · Bottom',
      description: 'Primary NAS array, Docker host, parity-protected storage.',
      specs: 'Unraid OS · HBA SAS3 · Dual 10GbE SFP+',
      qrPayload: buildQrDeepLink('loc', unraidId),
      createdAt: now,
      updatedAt: now,
    },
    {
      id: proxmoxId,
      ownerId: 'local',
      code: 'PVE-CLUSTER',
      name: 'Proxmox VE Cluster',
      locationType: 'machine',
      room: 'Server Closet',
      position: 'Rack Shelf 2',
      description: 'Multi-node virtualization cluster for VMs, LXC, and AI workers.',
      specs: 'Proxmox VE · ZFS mirror · VLAN trunk',
      qrPayload: buildQrDeepLink('loc', proxmoxId),
      createdAt: now,
      updatedAt: now,
    },
    {
      id: boxGpuId,
      ownerId: 'local',
      code: 'BOX-01',
      name: 'Spare PCIe, GPUs & NVMe Tote',
      locationType: 'box',
      room: 'Workshop',
      position: 'Metal Rack · Shelf B2',
      description: 'Anti-static bags with spare GPUs, M.2 NVMe sticks, and risers.',
      specs: '27L Clear Latch Bin',
      qrPayload: buildQrDeepLink('loc', boxGpuId),
      createdAt: now,
      updatedAt: now,
    },
    {
      id: boxNetId,
      ownerId: 'local',
      code: 'BOX-02',
      name: 'SBCs, NICs & Fiber Cables',
      locationType: 'box',
      room: 'Home Office',
      position: 'Closet Top Shelf',
      description: 'Raspberry Pis, DAC twinax cables, SFP+ transceivers, PoE injectors.',
      specs: '15L Modular Organizer',
      qrPayload: buildQrDeepLink('loc', boxNetId),
      createdAt: now,
      updatedAt: now,
    },
  ];

  const hw1Id = generateDocId('hw');
  const hw2Id = generateDocId('hw');
  const hw3Id = generateDocId('hw');

  const itemsToSeed: HardwareItem[] = [
    {
      id: hw1Id,
      ownerId: 'local',
      assetTag: 'HW-101',
      name: 'LSI SAS 9300-8i HBA Controller',
      category: 'cable',
      manufacturer: 'Broadcom / LSI',
      model: '9300-8i IT Mode',
      serialNumber: '',
      specs: 'PCIe 3.0 x8 · 12Gbps SAS/SATA · 2x SFF-8643 Mini-SAS HD',
      ports: ['PCIe 3.0 x8', '2x SFF-8643'],
      tags: ['unraid', 'hba', 'it-mode', 'sas'],
      status: 'installed',
      quantity: 1,
      locationId: unraidId,
      locationLabel: 'RIG-UNRAID · Unraid Storage & Media Server',
      notes: 'Flashed to P16 IT mode for direct Unraid drive passthrough.',
      qrPayload: buildQrDeepLink('item', hw1Id),
      createdAt: now,
      updatedAt: now,
    },
    {
      id: hw2Id,
      ownerId: 'local',
      assetTag: 'HW-102',
      name: 'NVIDIA RTX 3060 12GB',
      category: 'gpu',
      manufacturer: 'ASUS',
      model: 'Dual RTX 3060 OC 12GB',
      serialNumber: '',
      specs: '12GB GDDR6 · 170W TDP · PCIe 4.0 x16 · 1x 8-pin',
      ports: ['PCIe 4.0 x16', '3x DisplayPort 1.4a', '1x HDMI 2.1'],
      tags: ['cuda', 'llm', 'transcoding', 'spare'],
      status: 'stored',
      quantity: 1,
      locationId: boxGpuId,
      locationLabel: 'BOX-01 · Spare PCIe, GPUs & NVMe Tote',
      notes: 'Great candidate for Proxmox PCIe passthrough local LLM or Plex transcode.',
      qrPayload: buildQrDeepLink('item', hw2Id),
      createdAt: now,
      updatedAt: now,
    },
    {
      id: hw3Id,
      ownerId: 'local',
      assetTag: 'HW-103',
      name: 'Raspberry Pi 4 Model B 8GB',
      category: 'sbc',
      manufacturer: 'Raspberry Pi',
      model: 'RPi4B-8GB',
      serialNumber: '',
      specs: 'ARM Cortex-A72 Quad · 8GB LPDDR4 · Gigabit Ethernet',
      ports: ['GbE RJ45', '2x USB 3.0', '2x Micro-HDMI', 'USB-C Power'],
      tags: ['arm64', 'qdevice', 'pihole', 'sbc'],
      status: 'stored',
      quantity: 1,
      locationId: boxNetId,
      locationLabel: 'BOX-02 · SBCs, NICs & Fiber Cables',
      notes: 'Can serve as Proxmox Corosync QDevice quorum witness or NUT UPS monitor.',
      qrPayload: buildQrDeepLink('item', hw3Id),
      createdAt: now,
      updatedAt: now,
    },
  ];

  const state = readLocalState();
  writeLocalState([...locationsToSeed, ...state.locations], [...itemsToSeed, ...state.items]);

  try {
    await fetch('/api/inventory/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        locations: locationsToSeed,
        hardwareItems: itemsToSeed,
      }),
    });
  } catch {
    // Offline fallback preserved
  }
}

export async function importPortableBackup(jsonText: string): Promise<{ addedLocations: number; addedItems: number }> {
  const parsed = JSON.parse(jsonText) as {
    locations?: Array<Partial<StorageLocation>>;
    hardware?: Array<Partial<HardwareItem> & { location?: { code?: string; name?: string } | string }>;
    hardwareItems?: Array<Partial<HardwareItem>>;
  };

  const state = readLocalState();
  const existingLocIds = new Set(state.locations.map((l) => l.id));
  const existingItemIds = new Set(state.items.map((i) => i.id));
  const now = new Date().toISOString();

  const newLocations: StorageLocation[] = [];
  if (Array.isArray(parsed.locations)) {
    for (const loc of parsed.locations) {
      const id = loc.id && /^[a-zA-Z0-9_-]+$/.test(loc.id) ? loc.id : generateDocId('loc');
      if (existingLocIds.has(id)) continue;
      existingLocIds.add(id);
      const code = sanitizeCode(loc.code || loc.name || 'BOX', 'BOX');
      newLocations.push({
        id,
        ownerId: 'local',
        code,
        name: clampStr(loc.name || code, FIELD_LIMITS.locationNameMax),
        locationType: (loc.locationType || (loc as { type?: LocationType }).type || 'box') as LocationType,
        room: clampStr(loc.room, FIELD_LIMITS.roomMax),
        position: clampStr(loc.position, FIELD_LIMITS.positionMax),
        description: clampStr(loc.description, FIELD_LIMITS.locationDescMax),
        specs: clampStr(loc.specs, FIELD_LIMITS.locationSpecsMax),
        qrPayload: buildQrDeepLink('loc', id),
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  const allLocs = [...newLocations, ...state.locations];
  type ImportedHw = Partial<HardwareItem> & { location?: { code?: string; name?: string } | string };
  const rawHw: ImportedHw[] = Array.isArray(parsed.hardwareItems)
    ? parsed.hardwareItems
    : Array.isArray(parsed.hardware)
    ? parsed.hardware
    : [];

  const newItems: HardwareItem[] = [];
  for (const hw of rawHw) {
    const id = hw.id && /^[a-zA-Z0-9_-]+$/.test(hw.id) ? hw.id : generateDocId('hw');
    if (existingItemIds.has(id)) continue;
    existingItemIds.add(id);
    const assetTag = sanitizeCode(hw.assetTag || hw.name || 'HW', 'HW');
    let locId = hw.locationId || '';
    let locLabel = hw.locationLabel || '';
    if (!locId && hw.location && typeof hw.location === 'object' && hw.location.code) {
      const locCode = hw.location.code;
      const matched = allLocs.find((l) => l.code === locCode);
      if (matched) {
        locId = matched.id;
        locLabel = `${matched.code} · ${matched.name}`;
      }
    }
    newItems.push({
      id,
      ownerId: 'local',
      assetTag,
      name: clampStr(hw.name || assetTag, FIELD_LIMITS.itemNameMax),
      category: (hw.category || 'component') as HardwareCategory,
      manufacturer: clampStr(hw.manufacturer, FIELD_LIMITS.manufacturerMax),
      model: clampStr(hw.model, FIELD_LIMITS.modelMax),
      serialNumber: clampStr(hw.serialNumber, FIELD_LIMITS.serialMax),
      specs: clampStr(hw.specs, FIELD_LIMITS.itemSpecsMax),
      ports: sanitizeStringArray(hw.ports, FIELD_LIMITS.portsMaxItems),
      tags: sanitizeStringArray(hw.tags, FIELD_LIMITS.tagsMaxItems),
      status: (hw.status || 'stored') as HardwareStatus,
      quantity: Math.min(FIELD_LIMITS.quantityMax, Math.max(1, Math.trunc(Number(hw.quantity) || 1))),
      locationId: locId,
      locationLabel: clampStr(locLabel, FIELD_LIMITS.locationLabelMax),
      notes: clampStr(hw.notes, FIELD_LIMITS.notesMax),
      qrPayload: buildQrDeepLink('item', id),
      createdAt: now,
      updatedAt: now,
    });
  }

  writeLocalState(allLocs, [...newItems, ...state.items]);

  try {
    await fetch('/api/inventory/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        locations: newLocations,
        hardwareItems: newItems,
      }),
    });
  } catch {
    // Offline fallback preserved
  }

  return { addedLocations: newLocations.length, addedItems: newItems.length };
}
