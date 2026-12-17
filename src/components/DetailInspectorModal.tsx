import React, { useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  Box,
  Cpu,
  Edit3,
  MapPin,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { getItemPhoto, deleteItemPhoto } from '../lib/photoStore';
import {
  deleteHardwareItem,
  deleteLocation,
  relocateHardwareItem,
} from '../lib/inventoryService';
import type {
  HardwareItem,
  HardwareStatus,
  StorageLocation,
} from '../types/inventory';
import {
  CATEGORY_LABELS,
  LOCATION_TYPE_LABELS,
  STATUS_LABELS,
} from '../types/inventory';
import { QRStickerCard } from './QRStickerCard';

interface DetailInspectorModalProps {
  item: HardwareItem | null;
  location: StorageLocation | null;
  locations: StorageLocation[];
  allItems: HardwareItem[];
  onClose: () => void;
  onEditItem: (item: HardwareItem) => void;
  onEditLocation: (loc: StorageLocation) => void;
  onAddItemToLocation: (locationId: string) => void;
  onSelectItem: (item: HardwareItem) => void;
  onSelectLocation: (loc: StorageLocation) => void;
}

export const DetailInspectorModal: React.FC<DetailInspectorModalProps> = ({
  item,
  location,
  locations,
  allItems,
  onClose,
  onEditItem,
  onEditLocation,
  onAddItemToLocation,
  onSelectItem,
  onSelectLocation,
}) => {
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [moveLocId, setMoveLocId] = useState('');
  const [moveStatus, setMoveStatus] = useState<HardwareStatus>('stored');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (item) {
      setMoveLocId(item.locationId);
      setMoveStatus(item.status);
      void getItemPhoto(item.id).then(setPhotoUrl);
    } else {
      setPhotoUrl(null);
    }
  }, [item]);

  if (!item && !location) return null;

  if (item) {
    const assignedLocation = item.locationId
      ? locations.find((l) => l.id === item.locationId)
      : undefined;

    const handleQuickMove = async () => {
      setBusy(true);
      try {
        const targetLoc = locations.find((l) => l.id === moveLocId);
        const label = targetLoc ? `${targetLoc.code} · ${targetLoc.name}` : '';
        await relocateHardwareItem(item.id, moveStatus, targetLoc ? targetLoc.id : '', label);
      } finally {
        setBusy(false);
      }
    };

    const handleDelete = async () => {
      setBusy(true);
      try {
        await deleteHardwareItem(item.id);
        await deleteItemPhoto(item.id);
        onClose();
      } finally {
        setBusy(false);
      }
    };

    return (
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm sm:p-4">
        <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
          <div className="no-print flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="font-mono font-semibold text-slate-800">{item.assetTag}</span>
                <span aria-hidden="true">·</span>
                <span>{CATEGORY_LABELS[item.category]}</span>
                <span aria-hidden="true">·</span>
                <span>{STATUS_LABELS[item.status]}</span>
              </div>
              <h2 className="text-lg font-semibold text-slate-900 truncate mt-0.5">{item.name}</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 shrink-0"
              aria-label="Close detail"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
              <div className="no-print rounded-2xl border border-slate-200 bg-slate-50 aspect-[4/3] overflow-hidden flex items-center justify-center">
                {photoUrl ? (
                  <img
                    src={photoUrl}
                    alt={item.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="text-center p-6 text-slate-400">
                    <Cpu className="w-10 h-10 mx-auto mb-2 opacity-60" />
                    <span className="text-xs block">No photo saved on this device</span>
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <QRStickerCard
                  code={item.assetTag}
                  title={item.name}
                  subtitle={[item.manufacturer, item.model].filter(Boolean).join(' ') || CATEGORY_LABELS[item.category]}
                  metaLine={assignedLocation ? `${assignedLocation.code} · ${assignedLocation.room || assignedLocation.name}` : item.locationLabel || 'Unassigned'}
                  qrPayload={item.qrPayload}
                  kindLabel="Hardware Asset"
                  size="2.25x1.25"
                />

                {assignedLocation && (
                  <button
                    type="button"
                    onClick={() => onSelectLocation(assignedLocation)}
                    className="no-print w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-left transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs text-slate-500">Current Location</div>
                      <div className="text-sm font-medium text-slate-900 truncate">
                        {assignedLocation.code} — {assignedLocation.name}
                      </div>
                      {(assignedLocation.room || assignedLocation.position) && (
                        <div className="text-xs text-slate-500 truncate">
                          {[assignedLocation.room, assignedLocation.position].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                    <MapPin className="w-4 h-4 text-blue-600 shrink-0" />
                  </button>
                )}
              </div>
            </div>

            <div className="no-print rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                <div>
                  <div className="text-xs text-slate-500">Manufacturer</div>
                  <div className="font-medium text-slate-900 mt-0.5">{item.manufacturer || '—'}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Model</div>
                  <div className="font-medium text-slate-900 mt-0.5">{item.model || '—'}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Quantity</div>
                  <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">{item.quantity}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Serial</div>
                  <div className="font-mono text-xs text-slate-800 mt-1 truncate">{item.serialNumber || '—'}</div>
                </div>
              </div>

              {item.specs && (
                <div className="pt-2.5 border-t border-slate-100">
                  <div className="text-xs text-slate-500">Specifications</div>
                  <div className="text-sm text-slate-800 mt-0.5">{item.specs}</div>
                </div>
              )}

              {item.ports.length > 0 && (
                <div className="pt-2.5 border-t border-slate-100">
                  <div className="text-xs text-slate-500">Ports & Interfaces</div>
                  <div className="text-sm text-slate-800 mt-0.5">{item.ports.join(' · ')}</div>
                </div>
              )}

              {item.tags.length > 0 && (
                <div className="pt-2.5 border-t border-slate-100">
                  <div className="text-xs text-slate-500">Tags</div>
                  <div className="text-xs font-mono text-slate-700 mt-0.5">
                    {item.tags.map((t) => `#${t}`).join('  ')}
                  </div>
                </div>
              )}

              {item.notes && (
                <div className="pt-2.5 border-t border-slate-100">
                  <div className="text-xs text-slate-500">Notes</div>
                  <div className="text-sm text-slate-700 mt-0.5 whitespace-pre-wrap">{item.notes}</div>
                </div>
              )}
            </div>

            {/* Quick Relocate */}
            <div className="no-print rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <ArrowRightLeft className="w-3.5 h-3.5 text-blue-600" />
                Move Box or Install Into Machine
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select
                  value={moveLocId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setMoveLocId(nextId);
                    const loc = locations.find((l) => l.id === nextId);
                    if (loc?.locationType === 'machine') setMoveStatus('installed');
                    else if (loc && moveStatus === 'installed') setMoveStatus('stored');
                  }}
                  className="sm:col-span-2 min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900"
                >
                  <option value="">Unassigned</option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      [{loc.code}] {loc.name}
                    </option>
                  ))}
                </select>
                <select
                  value={moveStatus}
                  onChange={(e) => setMoveStatus(e.target.value as HardwareStatus)}
                  className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900"
                >
                  {Object.entries(STATUS_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleQuickMove()}
                className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 transition-colors"
              >
                Update Location & Status
              </button>
            </div>
          </div>

          <div className="no-print px-5 py-3.5 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0 bg-white">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDelete()}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl text-xs font-medium text-red-600 hover:bg-red-50 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              Delete Item
            </button>
            <button
              type="button"
              onClick={() => onEditItem(item)}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 transition-colors"
            >
              <Edit3 className="w-4 h-4" />
              Edit Details
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Location / Machine Detail Inspector
  if (!location) return null;
  const containedItems = allItems.filter((i) => i.locationId === location.id);

  const handleDeleteLocation = async () => {
    setBusy(true);
    try {
      await deleteLocation(location.id);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm sm:p-4">
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="no-print flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-semibold text-slate-800">{location.code}</span>
              <span aria-hidden="true">·</span>
              <span>{LOCATION_TYPE_LABELS[location.locationType]}</span>
              {location.room && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{location.room}</span>
                </>
              )}
            </div>
            <h2 className="text-lg font-semibold text-slate-900 truncate mt-0.5">{location.name}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 shrink-0"
            aria-label="Close detail"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <QRStickerCard
              code={location.code}
              title={location.name}
              subtitle={[location.room, location.position].filter(Boolean).join(' · ') || LOCATION_TYPE_LABELS[location.locationType]}
              metaLine={`${containedItems.length} item${containedItems.length === 1 ? '' : 's'} tracked`}
              qrPayload={location.qrPayload}
              kindLabel={LOCATION_TYPE_LABELS[location.locationType]}
              size="2.25x1.25"
            />

            <div className="no-print rounded-2xl border border-slate-200 p-4 space-y-2.5 text-sm">
              <div>
                <div className="text-xs text-slate-500">Physical Location</div>
                <div className="font-medium text-slate-900 mt-0.5">
                  {[location.room, location.position].filter(Boolean).join(' · ') || 'No position specified'}
                </div>
              </div>
              {location.specs && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-xs text-slate-500">Specs / Container</div>
                  <div className="text-slate-800 mt-0.5">{location.specs}</div>
                </div>
              )}
              {location.description && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-xs text-slate-500">Notes</div>
                  <div className="text-slate-700 mt-0.5">{location.description}</div>
                </div>
              )}
            </div>
          </div>

          <div className="no-print space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                {location.locationType === 'machine'
                  ? `Installed Hardware (${containedItems.length})`
                  : `Items Inside This Box (${containedItems.length})`}
              </h3>
              <button
                type="button"
                onClick={() => onAddItemToLocation(location.id)}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Snap Item Here
              </button>
            </div>

            {containedItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">
                <Box className="w-6 h-6 mx-auto mb-1.5 text-slate-400" />
                No hardware items assigned here yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl bg-white overflow-hidden">
                {containedItems.map((hw) => (
                  <button
                    key={hw.id}
                    type="button"
                    onClick={() => onSelectItem(hw)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs text-slate-500 flex items-center gap-1.5">
                        <span className="font-mono font-medium text-slate-700">{hw.assetTag}</span>
                        <span aria-hidden="true">·</span>
                        <span>{CATEGORY_LABELS[hw.category]}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">Qty {hw.quantity}</span>
                      </div>
                      <div className="text-sm font-medium text-slate-900 truncate mt-0.5">{hw.name}</div>
                    </div>
                    <span className="text-xs font-medium text-blue-600 shrink-0">Inspect</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="no-print px-5 py-3.5 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0 bg-white">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleDeleteLocation()}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl text-xs font-medium text-red-600 hover:bg-red-50 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            Delete Location
          </button>
          <button
            type="button"
            onClick={() => onEditLocation(location)}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors"
          >
            <Edit3 className="w-4 h-4" />
            Edit Location
          </button>
        </div>
      </div>
    </div>
  );
};
