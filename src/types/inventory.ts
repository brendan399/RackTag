export type BuiltInHardwareCategory =
  | 'gpu'
  | 'cpu'
  | 'motherboard'
  | 'ram'
  | 'storage'
  | 'network'
  | 'sbc'
  | 'psu'
  | 'machine'
  | 'peripheral'
  | 'cable'
  | 'component'
  | 'other';

export type HardwareCategory = BuiltInHardwareCategory | (string & {});

export type HardwareStatus =
  | 'loose'
  | 'stored'
  | 'installed'
  | 'loaned'
  | 'needs-repair'
  | 'retired';

export type LocationType = 'box' | 'machine' | 'shelf' | 'desk';

export interface HistoryEvent {
  timestamp: string;
  summary: string;
}

export interface StorageLocation {
  id: string;
  ownerId: string;
  code: string;
  name: string;
  locationType: LocationType;
  room: string;
  position: string;
  description: string;
  specs: string;
  qrPayload: string;
  isUnclaimed?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HardwareItem {
  id: string;
  ownerId: string;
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
  qrPayload: string;
  isUnclaimed?: boolean;
  history?: HistoryEvent[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface IdentifiedHardware {
  name: string;
  category: HardwareCategory;
  manufacturer: string;
  model: string;
  specs: string;
  ports: string[];
  tags: string[];
  notes: string;
}

export type StickerSize = '2x1' | '2.25x1.25' | '3x2' | 'sheet';

export const CATEGORY_LABELS: Record<BuiltInHardwareCategory, string> = {
  gpu: 'Graphics Card',
  cpu: 'Processor',
  motherboard: 'Motherboard',
  ram: 'Memory (RAM)',
  storage: 'Storage / NVMe / HDD',
  network: 'Networking / NIC / Switch',
  sbc: 'SBC / Microcontroller',
  psu: 'Power Supply',
  machine: 'Machine / Node',
  peripheral: 'Peripheral',
  cable: 'Cable / Adapter / HBA',
  component: 'Electronic Component',
  other: 'Other Hardware',
};

export function getCategoryLabel(category: string | undefined): string {
  const raw = (category ?? '').trim();
  if (!raw) return CATEGORY_LABELS.component;
  if (raw in CATEGORY_LABELS) {
    return CATEGORY_LABELS[raw as BuiltInHardwareCategory];
  }
  const lower = raw.toLowerCase();
  if (lower in CATEGORY_LABELS) {
    return CATEGORY_LABELS[lower as BuiltInHardwareCategory];
  }
  return raw;
}

export function collectCategoryOptions(
  items: Array<{ category: string }>
): Array<{ value: string; label: string; isCustom: boolean }> {
  const options: Array<{ value: string; label: string; isCustom: boolean }> = Object.entries(
    CATEGORY_LABELS
  ).map(([value, label]) => ({ value, label, isCustom: false }));
  const seen = new Set(options.map((o) => o.value.toLowerCase()));
  for (const item of items) {
    const raw = (item.category ?? '').trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({ value: raw, label: raw, isCustom: true });
  }
  return options;
}

export function guessCategoryFromText(text: string): BuiltInHardwareCategory | null {
  const s = text.toLowerCase().trim();
  if (!s || s.length < 2) return null;
  if (/\b(rtx|gtx|radeon|rx\s?\d{3,4}|arc\s?[ab]\d{3}|quadro|tesla|gpu|graphics\s?card|video\s?card|gt\s?\d{3,4})\b/.test(s)) return 'gpu';
  if (/\b(ddr\d|ram|dimm|sodimm|memory|ecc|rdimm|udimm|lpddr)\b/.test(s)) return 'ram';
  if (/\b(nvme|ssd|hdd|m\.2|sas\s?drive|sata\s?drive|\d+\s?tb|ironwolf|exos|wd\s?red|barracuda|ultrastar|980\s?pro|990\s?pro|sn850|optane|hard\s?drive|thumb\s?drive|flash\s?drive)\b/.test(s)) return 'storage';
  if (/\b(ryzen|threadripper|intel\s?i\d|core\s?i\d|core\s?ultra|xeon|epyc|celeron|pentium|cpu|processor)\b/.test(s)) return 'cpu';
  if (/\b(motherboard|mobo|mainboard|z\d{3}|b\d{3}|x\d{3}|h\d{3}|mini[- ]?itx|micro[- ]?atx|matx|e-?atx)\b/.test(s)) return 'motherboard';
  if (/\b(nic|10gbe|2\.5g|sfp\+?|qsfp|x520|x540|x710|connectx|mellanox|switch|router|access\s?point|ap\b|dac\b|fiber|transceiver|ethernet|poe\s?injector|modem|unifi|mikrotik|patch\s?panel)\b/.test(s)) return 'network';
  if (/\b(raspberry|rpi|pi\s?[345]|pi\s?zero|esp32|esp8266|arduino|orange\s?pi|odroid|rock\s?pi|teensy|pico|sbc|jetson)\b/.test(s)) return 'sbc';
  if (/\b(psu|power\s?supply|seasonic|corsair\s?rm|evga\s?\d+w|watt|\d{3,4}w|ups|meanwell|ac\s?adapter|power\s?brick)\b/.test(s)) return 'psu';
  if (/\b(hba|lsi|9207|9211|9300|9400|sff-\d+|cable|adapter|riser|pcie\s?to|splitter|hdmi|displayport|usb-?c|thunderbolt|dongle|molex|sata\s?cable|kvm\s?cable|oculink)\b/.test(s)) return 'cable';
  if (/\b(server|nas|unraid|proxmox|node|nuc|optiplex|thinkcentre|elitedesk|minipc|mini\s?pc|rackmount|workstation|laptop|desktop|mac\s?mini)\b/.test(s)) return 'machine';
  if (/\b(keyboard|mouse|monitor|display|webcam|microphone|mic|headset|speaker|kvm|capture\s?card|dock|usb\s?hub|trackpad|controller|printer|scanner)\b/.test(s)) return 'peripheral';
  if (/\b(fan|noctua|heatsink|cooler|aio|thermal|bracket|heatsink|sensor|relay|buck|capacitor|resistor|breadboard|pcb|bezel|caddy|tray|rail|screw|standoff)\b/.test(s)) return 'component';
  return null;
}

export const STATUS_LABELS: Record<HardwareStatus, string> = {
  loose: 'Loose',
  stored: 'In Storage',
  installed: 'Installed',
  loaned: 'Loaned Out',
  'needs-repair': 'Needs Repair',
  retired: 'Retired',
};

export const LOCATION_TYPE_LABELS: Record<LocationType, string> = {
  box: 'Storage Box',
  machine: 'Machine / Node',
  shelf: 'Shelf / Rack',
  desk: 'Bench / Desk',
};

// Volumetric limits synchronized with firebase-blueprint.json & firestore.rules
export const FIELD_LIMITS = {
  idMax: 128,
  codeMax: 32,
  locationNameMax: 120,
  roomMax: 80,
  positionMax: 120,
  locationDescMax: 500,
  locationSpecsMax: 300,
  itemNameMax: 140,
  manufacturerMax: 80,
  modelMax: 100,
  serialMax: 80,
  itemSpecsMax: 400,
  portsMaxItems: 12,
  tagsMaxItems: 10,
  tagItemMaxLen: 48,
  locationLabelMax: 140,
  notesMax: 600,
  qrPayloadMax: 200,
  quantityMin: 1,
  quantityMax: 9999,
} as const;

export type AiProviderType = 'off' | 'gemini' | 'ollama' | 'openai-compat';

export interface AppSettings {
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
  defaultStickerSize: StickerSize;
  assetTagPrefix: string;
  boxCodePrefix: string;
  rigCodePrefix: string;
  warnDuplicateTags: boolean;
  defaultSort: 'updated' | 'tag' | 'name' | 'quantity';
  photoMaxDimension: 1024 | 1600 | 2048;
  defaultOpenStickerAfterSave: boolean;
  defaultContinuousSnap: boolean;
}

export interface ServerEnvStatus {
  geminiKeySet: boolean;
  openaiKeySet: boolean;
  aiKeySet: boolean;
}

export interface StorageStats {
  itemCount: number;
  locationCount: number;
  photoCount: number;
  photoBytes: number;
  dbBytes: number;
  dataDir: string;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  aiProvider: 'gemini',
  autoIdentifyPhotos: true,
  geminiModel: 'gemini-4-hydrogen',
  ollamaBaseUrl: 'http://192.168.1.10:11434',
  ollamaVisionModel: 'qwen2.5vl:7b',
  ollamaTextModel: '',
  openaiBaseUrl: 'https://api.openai.com/v1',
  openaiModel: 'gpt-4o-mini',
  qrBaseUrl: '',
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
