export type HardwareCategory =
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

export type HardwareStatus =
  | 'stored'
  | 'installed'
  | 'loaned'
  | 'needs-repair'
  | 'retired';

export type LocationType = 'box' | 'machine' | 'shelf' | 'desk';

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

export const CATEGORY_LABELS: Record<HardwareCategory, string> = {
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

export const STATUS_LABELS: Record<HardwareStatus, string> = {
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
