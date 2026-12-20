import { buildQrDeepLink } from './qr';
import type {
  HardwareCategory,
  HardwareItem,
  HardwareStatus,
  LocationType,
  StorageLocation,
} from '../types/inventory';
import { FIELD_LIMITS } from '../types/inventory';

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
    locationId: clampStr(input.locationId, FIELD_LIMITS.idMax),
    locationLabel: clampStr(input.locationLabel, FIELD_LIMITS.locationLabelMax),
    notes: clampStr(input.notes, FIELD_LIMITS.notesMax),
    qrPayload: existing?.qrPayload || buildQrDeepLink('item', id).slice(0, FIELD_LIMITS.qrPayloadMax),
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

  const updated: HardwareItem = {
    ...existing,
    status,
    locationId: clampStr(locationId, FIELD_LIMITS.idMax),
    locationLabel: clampStr(locationLabel, FIELD_LIMITS.locationLabelMax),
    updatedAt: new Date().toISOString(),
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

export function getNextAssetTag(items: HardwareItem[]): string {
  let maxNum = 100;
  for (const item of items) {
    const match = item.assetTag.match(/^HW-(\d+)$/i);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }
  return `HW-${maxNum + 1}`;
}

export function getNextLocationCode(locations: StorageLocation[], locationType: LocationType): string {
  const prefix = locationType === 'machine' ? 'RIG' : 'BOX';
  const regex = new RegExp(`^${prefix}-(\\d+)$`, 'i');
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
