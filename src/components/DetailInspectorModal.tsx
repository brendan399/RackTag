import React, { useEffect, useState } from 'react';
import {
  Box,
  Camera,
  Check,
  Clock,
  Copy,
  Cpu,
  Loader2,
  MapPin,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { getItemPhoto, deleteItemPhoto } from '../lib/photoStore';
import {
  deleteHardwareItem,
  deleteLocation,
  findDuplicateAssetTag,
  findDuplicateLocationCode,
  getNextAssetTag,
  getNextLocationCode,
  updateHardwareItem,
  updateLocation,
} from '../lib/inventoryService';
import { CategoryCombobox } from './CategoryCombobox';
import { DuplicateTagDialog } from './DuplicateTagDialog';
import type {
  HardwareCategory,
  HardwareItem,
  HardwareStatus,
  LocationType,
  StorageLocation,
} from '../types/inventory';
import {
  FIELD_LIMITS,
  LOCATION_TYPE_LABELS,
  STATUS_LABELS,
  getCategoryLabel,
} from '../types/inventory';
import { resolveEffectiveQrPayload } from '../lib/qr';
import { QRStickerCard } from './QRStickerCard';
import type { PrintableStickerData } from './QRStickerCard';

interface DetailInspectorModalProps {
  item: HardwareItem | null;
  location: StorageLocation | null;
  locations: StorageLocation[];
  allItems: HardwareItem[];
  onClose: () => void;
  onEditItem: (item: HardwareItem) => void;
  onDuplicateItem: (item: HardwareItem) => void;
  onEditLocation: (loc: StorageLocation) => void;
  onAddItemToLocation: (locationId: string) => void;
  onSelectItem: (item: HardwareItem) => void;
  onSelectLocation: (loc: StorageLocation) => void;
  onPrintSticker: (sticker: PrintableStickerData) => void;
  onItemDeleted?: (item: HardwareItem, photoUrl: string | null) => void;
  onLocationDeleted?: (loc: StorageLocation) => void;
}

export const DetailInspectorModal: React.FC<DetailInspectorModalProps> = ({
  item,
  location,
  locations,
  allItems,
  onClose,
  onEditItem,
  onDuplicateItem,
  onAddItemToLocation,
  onSelectItem,
  onSelectLocation,
  onPrintSticker,
  onItemDeleted,
  onLocationDeleted,
}) => {
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [itemConflict, setItemConflict] = useState<HardwareItem | null>(null);
  const [locConflict, setLocConflict] = useState<StorageLocation | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Direct inline edit state for HardwareItem
  const [assetTag, setAssetTag] = useState('');
  const [itemName, setItemName] = useState('');
  const [category, setCategory] = useState<HardwareCategory>('component');
  const [status, setStatus] = useState<HardwareStatus>('stored');
  const [quantity, setQuantity] = useState(1);
  const [locationId, setLocationId] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [model, setModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [specs, setSpecs] = useState('');
  const [portsText, setPortsText] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [notes, setNotes] = useState('');

  // Direct inline edit state for StorageLocation
  const [locType, setLocType] = useState<LocationType>('box');
  const [locCode, setLocCode] = useState('');
  const [locName, setLocName] = useState('');
  const [locRoom, setLocRoom] = useState('');
  const [locPosition, setLocPosition] = useState('');
  const [locSpecs, setLocSpecs] = useState('');
  const [locDescription, setLocDescription] = useState('');

  const itemId = item?.id ?? null;
  const locationRecordId = location?.id ?? null;

  // Hydrate item draft only when switching to a different item record ID
  useEffect(() => {
    setErrorMsg(null);
    setSavedFlash(false);
    setItemConflict(null);
    setLocConflict(null);
    setConfirmDelete(false);
    if (!item) {
      setPhotoUrl(null);
      return;
    }
    setAssetTag(item.assetTag);
    setItemName(item.name);
    setCategory(item.category);
    setStatus(item.status);
    setQuantity(item.quantity);
    setLocationId(item.locationId);
    setManufacturer(item.manufacturer);
    setModel(item.model);
    setSerialNumber(item.serialNumber);
    setSpecs(item.specs);
    setPortsText(item.ports.join(', '));
    setTagsText(item.tags.join(', '));
    setNotes(item.notes);
    void getItemPhoto(item.id).then(setPhotoUrl);
    // Intentionally keyed on itemId so background sync never wipes unsaved edits
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId]);

  // Hydrate location draft only when switching to a different location record ID
  useEffect(() => {
    setErrorMsg(null);
    setSavedFlash(false);
    setItemConflict(null);
    setLocConflict(null);
    setConfirmDelete(false);
    if (!location) return;
    setLocType(location.locationType);
    setLocCode(location.code);
    setLocName(location.name);
    setLocRoom(location.room);
    setLocPosition(location.position);
    setLocSpecs(location.specs);
    setLocDescription(location.description);
    // Intentionally keyed on locationRecordId so background sync never wipes unsaved edits
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationRecordId]);

  if (!item && !location) return null;

  if (item) {
    const assignedLocation = locationId
      ? locations.find((l) => l.id === locationId)
      : undefined;

    const parsedPorts = portsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedTags = tagsText
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const isDirty =
      assetTag.trim() !== item.assetTag ||
      itemName.trim() !== item.name ||
      category !== item.category ||
      status !== item.status ||
      quantity !== item.quantity ||
      locationId !== item.locationId ||
      manufacturer.trim() !== item.manufacturer ||
      model.trim() !== item.model ||
      serialNumber.trim() !== item.serialNumber ||
      specs.trim() !== item.specs ||
      parsedPorts.join('|') !== item.ports.join('|') ||
      parsedTags.join('|') !== item.tags.join('|') ||
      notes.trim() !== item.notes;

    const liveItemDuplicate = findDuplicateAssetTag(allItems, assetTag, item.id);
    const nextFreeItemTag = getNextAssetTag(allItems);

    const performSaveItem = async (tagOverride?: string) => {
      setBusy(true);
      setErrorMsg(null);
      try {
        const targetLoc = locations.find((l) => l.id === locationId);
        const finalTag = (tagOverride ?? assetTag.trim()) || item.assetTag;
        await updateHardwareItem(item.id, {
          assetTag: finalTag,
          name: itemName.trim(),
          category,
          manufacturer: manufacturer.trim(),
          model: model.trim(),
          serialNumber: serialNumber.trim(),
          specs: specs.trim(),
          ports: parsedPorts,
          tags: parsedTags,
          status,
          quantity: Math.max(1, Math.min(9999, Number(quantity) || 1)),
          locationId: targetLoc ? targetLoc.id : '',
          locationLabel: targetLoc ? `${targetLoc.code} · ${targetLoc.name}` : '',
          notes: notes.trim(),
        });
        setSavedFlash(true);
        setTimeout(() => setSavedFlash(false), 2000);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to save changes.');
      } finally {
        setBusy(false);
      }
    };

    const handleSaveItem = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!itemName.trim()) {
        setErrorMsg('Please enter a name for this hardware item.');
        return;
      }
      const candidateTag = assetTag.trim() || item.assetTag;
      const conflict = findDuplicateAssetTag(allItems, candidateTag, item.id);
      if (conflict) {
        setItemConflict(conflict);
        return;
      }
      await performSaveItem(candidateTag);
    };

    const handleDelete = async () => {
      if (!confirmDelete) {
        setConfirmDelete(true);
        setTimeout(() => setConfirmDelete(false), 4000);
        return;
      }
      setBusy(true);
      try {
        const snapshot = { ...item };
        const savedPhoto = photoUrl;
        await deleteHardwareItem(item.id);
        await deleteItemPhoto(item.id);
        onItemDeleted?.(snapshot, savedPhoto);
        onClose();
      } finally {
        setBusy(false);
      }
    };

    return (
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm sm:p-4">
        <form
          onSubmit={handleSaveItem}
          className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
        >
          <div className="no-print flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="font-mono font-semibold text-slate-800">{assetTag || item.assetTag}</span>
                <span aria-hidden="true">·</span>
                <span>{getCategoryLabel(category)}</span>
                <span aria-hidden="true">·</span>
                <span>{STATUS_LABELS[status]}</span>
              </div>
              <h2 className="text-lg font-semibold text-slate-900 truncate mt-0.5">
                {itemName || item.name}
              </h2>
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
            {/* Top row: Photo + Code-Only QR Sticker */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
              <div className="no-print relative rounded-2xl border border-slate-200 bg-slate-50 aspect-[4/3] overflow-hidden flex items-center justify-center">
                {photoUrl ? (
                  <img
                    src={photoUrl}
                    alt={itemName || item.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="text-center p-6 text-slate-400">
                    <Cpu className="w-10 h-10 mx-auto mb-2 opacity-60" />
                    <span className="text-xs block">No photo saved</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onEditItem(item)}
                  className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg bg-white/95 border border-slate-200 text-xs font-medium text-slate-800 shadow-sm hover:bg-white transition-colors"
                >
                  <Camera className="w-3.5 h-3.5 text-blue-600" />
                  {photoUrl ? 'Photo / AI ID' : 'Add Photo'}
                </button>
              </div>

              <div className="space-y-2.5">
                <QRStickerCard
                  code={assetTag.trim() || item.assetTag}
                  title={itemName.trim() || item.name}
                  subtitle={[manufacturer, model].filter(Boolean).join(' ') || getCategoryLabel(category)}
                  metaLine={assignedLocation ? `${assignedLocation.code} · ${assignedLocation.room || assignedLocation.name}` : 'Unassigned'}
                  qrPayload={resolveEffectiveQrPayload('item', item.id, item.qrPayload)}
                  kindLabel="Hardware Asset"
                  size="2.25x1.25"
                  minimal
                  onPrint={onPrintSticker}
                />
                <p className="text-[11px] text-slate-500 leading-snug px-1">
                  Sticker points permanently to <span className="font-mono text-slate-700">{item.id}</span>. Edit any field below without reprinting.
                </p>

                {assignedLocation && (
                  <button
                    type="button"
                    onClick={() => onSelectLocation(assignedLocation)}
                    className="no-print w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-left transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-500">Open Location</div>
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {assignedLocation.code} — {assignedLocation.name}
                      </div>
                    </div>
                    <MapPin className="w-4 h-4 text-blue-600 shrink-0" />
                  </button>
                )}
              </div>
            </div>

            {item.isUnclaimed && (
              <div className="no-print rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-800">
                <span className="font-semibold">Blank sticker ready to claim:</span> Replace the placeholder name below, pick a box/machine, and save to assign it permanently.
              </div>
            )}

            {errorMsg && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
                {errorMsg}
              </div>
            )}

            {/* Direct Editable Database Record Fields */}
            <div className="no-print space-y-3.5 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Hardware Name *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.itemNameMax}
                    value={itemName}
                    onChange={(e) => setItemName(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Quick Code
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.codeMax}
                    value={assetTag}
                    onChange={(e) => setAssetTag(e.target.value.toUpperCase())}
                    className={`w-full min-h-[42px] px-3 rounded-xl border font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 ${
                      liveItemDuplicate
                        ? 'border-amber-400 bg-amber-50/40 focus:ring-amber-500/20 focus:border-amber-500'
                        : 'border-slate-200 bg-white focus:ring-blue-600/20 focus:border-blue-600'
                    }`}
                  />
                  {liveItemDuplicate && (
                    <p className="mt-1 text-[11px] text-amber-700 leading-snug">
                      Already used by <span className="font-medium">{liveItemDuplicate.name}</span>.
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Category
                  </label>
                  <CategoryCombobox
                    value={category}
                    existingItems={allItems}
                    compact
                    onChange={(nextCat) => setCategory(nextCat)}
                    placeholder="Type or pick…"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as HardwareStatus)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900"
                  >
                    {Object.entries(STATUS_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Quantity
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={9999}
                    value={quantity}
                    onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white font-mono text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Stored In Box / Installed In Machine
                </label>
                <select
                  value={locationId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setLocationId(nextId);
                    const loc = locations.find((l) => l.id === nextId);
                    if (loc?.locationType === 'machine') setStatus('installed');
                    else if (loc && status === 'installed') setStatus('stored');
                  }}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900"
                >
                  <option value="">Unassigned</option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      [{loc.code}] {loc.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Manufacturer
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.manufacturerMax}
                    value={manufacturer}
                    onChange={(e) => setManufacturer(e.target.value)}
                    placeholder="Samsung, Intel..."
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Model
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.modelMax}
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="X520-DA2, 980 Pro..."
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Serial Number
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.serialMax}
                    value={serialNumber}
                    onChange={(e) => setSerialNumber(e.target.value)}
                    placeholder="Optional"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Specifications
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.itemSpecsMax}
                  value={specs}
                  onChange={(e) => setSpecs(e.target.value)}
                  placeholder="Capacity, speed, VRAM, wattage, PCIe gen..."
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Ports &amp; Interfaces (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={portsText}
                    onChange={(e) => setPortsText(e.target.value)}
                    placeholder="PCIe 4.0 x16, Dual SFP+, HDMI"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tags (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    placeholder="10gbe, spare, unraid"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Notes
                </label>
                <textarea
                  rows={2}
                  maxLength={FIELD_LIMITS.notesMax}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Condition, tested status, purchase notes..."
                  className="w-full p-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
              {Array.isArray(item.history) && item.history.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    Move &amp; Activity History
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 divide-y divide-slate-200/70 max-h-40 overflow-y-auto">
                    {item.history.map((ev, idx) => (
                      <div key={`${ev.timestamp}-${idx}`} className="px-3 py-2 flex items-start justify-between gap-3 text-xs">
                        <span className="text-slate-800">{ev.summary}</span>
                        <span className="font-mono text-[10px] text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
                          {new Date(ev.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="no-print px-5 py-3.5 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0 bg-white">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDelete()}
              className={`inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl text-xs font-medium transition-colors ${
                confirmDelete
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'text-red-600 hover:bg-red-50'
              }`}
            >
              <Trash2 className="w-4 h-4" />
              {confirmDelete ? 'Confirm Delete?' : 'Delete'}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onDuplicateItem(item)}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs sm:text-sm font-medium hover:bg-slate-50 transition-colors"
              >
                <Copy className="w-4 h-4 text-slate-600" />
                Duplicate
              </button>
              <button
                type="submit"
                disabled={busy || (!isDirty && !savedFlash)}
                className={`inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-medium transition-colors disabled:opacity-50 ${
                  savedFlash
                    ? 'bg-emerald-600 text-white'
                    : 'bg-blue-600 text-white hover:bg-blue-700'
                }`}
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : savedFlash ? (
                  <Check className="w-4 h-4" />
                ) : null}
                {savedFlash ? 'Saved' : 'Save Changes'}
              </button>
            </div>
          </div>
        </form>

        <DuplicateTagDialog
          isOpen={Boolean(itemConflict)}
          code={assetTag.trim() || item.assetTag}
          conflictKind="item"
          conflictName={itemConflict?.name ?? ''}
          suggestedCode={nextFreeItemTag}
          onUseSuggested={() => {
            setItemConflict(null);
            setAssetTag(nextFreeItemTag);
            void performSaveItem(nextFreeItemTag);
          }}
          onEdit={() => setItemConflict(null)}
          onSaveAnyway={() => {
            setItemConflict(null);
            void performSaveItem(assetTag.trim() || item.assetTag);
          }}
        />
      </div>
    );
  }

  // Location / Machine Direct Editable Inspector
  if (!location) return null;
  const containedItems = allItems.filter((i) => i.locationId === location.id);

  const isLocDirty =
    locType !== location.locationType ||
    locCode.trim() !== location.code ||
    locName.trim() !== location.name ||
    locRoom.trim() !== location.room ||
    locPosition.trim() !== location.position ||
    locSpecs.trim() !== location.specs ||
    locDescription.trim() !== location.description;

  const liveLocDuplicate = findDuplicateLocationCode(locations, locCode, location.id);
  const nextFreeLocCode = getNextLocationCode(locations, locType);

  const performSaveLocation = async (codeOverride?: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await updateLocation(location.id, {
        locationType: locType,
        code: (codeOverride ?? locCode.trim()) || location.code,
        name: locName.trim(),
        room: locRoom.trim(),
        position: locPosition.trim(),
        specs: locSpecs.trim(),
        description: locDescription.trim(),
      });
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2000);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save location.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locName.trim()) {
      setErrorMsg('Please enter a name for this box or machine.');
      return;
    }
    const candidate = locCode.trim() || location.code;
    const conflict = findDuplicateLocationCode(locations, candidate, location.id);
    if (conflict) {
      setLocConflict(conflict);
      return;
    }
    await performSaveLocation(candidate);
  };

  const handleDeleteLocation = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      setTimeout(() => setConfirmDelete(false), 4000);
      return;
    }
    setBusy(true);
    try {
      const snapshot = { ...location };
      await deleteLocation(location.id);
      onLocationDeleted?.(snapshot);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm sm:p-4">
      <form
        onSubmit={handleSaveLocation}
        className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
      >
        <div className="no-print flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-semibold text-slate-800">{locCode || location.code}</span>
              <span aria-hidden="true">·</span>
              <span>{LOCATION_TYPE_LABELS[locType]}</span>
              {locRoom && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{locRoom}</span>
                </>
              )}
            </div>
            <h2 className="text-lg font-semibold text-slate-900 truncate mt-0.5">
              {locName || location.name}
            </h2>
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
          {/* Top row: Code-Only QR sticker + Type/Quick Code */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <div className="space-y-2">
              <QRStickerCard
                code={locCode.trim() || location.code}
                title={locName.trim() || location.name}
                subtitle={[locRoom, locPosition].filter(Boolean).join(' · ') || LOCATION_TYPE_LABELS[locType]}
                metaLine={`${containedItems.length} item${containedItems.length === 1 ? '' : 's'} tracked`}
                qrPayload={resolveEffectiveQrPayload('loc', location.id, location.qrPayload)}
                kindLabel={LOCATION_TYPE_LABELS[locType]}
                size="2.25x1.25"
                minimal
                onPrint={onPrintSticker}
              />
              <p className="text-[11px] text-slate-500 leading-snug px-1">
                Sticker points permanently to <span className="font-mono text-slate-700">{location.id}</span>. Edit any field below without reprinting.
              </p>
            </div>

            <div className="no-print space-y-3">
              <div>
                <span className="block text-xs font-medium text-slate-700 mb-1">Type</span>
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
                  {(['box', 'machine', 'shelf', 'desk'] as LocationType[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setLocType(t)}
                      className={`min-h-[36px] px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        locType === t
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {LOCATION_TYPE_LABELS[t]}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Quick Code
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.codeMax}
                  value={locCode}
                  onChange={(e) => setLocCode(e.target.value.toUpperCase())}
                  className={`w-full min-h-[42px] px-3 rounded-xl border font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 ${
                    liveLocDuplicate
                      ? 'border-amber-400 bg-amber-50/40 focus:ring-amber-500/20 focus:border-amber-500'
                      : 'border-slate-200 bg-white focus:ring-blue-600/20 focus:border-blue-600'
                  }`}
                />
                {liveLocDuplicate && (
                  <p className="mt-1 text-[11px] text-amber-700 leading-snug">
                    Already used by <span className="font-medium">{liveLocDuplicate.name}</span>.
                  </p>
                )}
              </div>
            </div>
          </div>

          {location.isUnclaimed && (
            <div className="no-print rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-800">
              <span className="font-semibold">Blank box sticker ready to claim:</span> Give this box or node a name, room, and shelf position below, then save.
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
              {errorMsg}
            </div>
          )}

          {/* Direct Editable Location Fields */}
          <div className="no-print space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {locType === 'machine' ? 'Machine / Node Name *' : 'Storage Box / Shelf Name *'}
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.locationNameMax}
                value={locName}
                onChange={(e) => setLocName(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Room / Area
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.roomMax}
                  value={locRoom}
                  onChange={(e) => setLocRoom(e.target.value)}
                  placeholder="Garage, Server Closet, Office..."
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Exact Shelf / Rack Position
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.positionMax}
                  value={locPosition}
                  onChange={(e) => setLocPosition(e.target.value)}
                  placeholder="Top Shelf Left, 4U Rack Slot 2..."
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {locType === 'machine' ? 'Host Specs (OS / CPU / RAM)' : 'Container Size / Label Info'}
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.locationSpecsMax}
                value={locSpecs}
                onChange={(e) => setLocSpecs(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Contents &amp; Notes
              </label>
              <textarea
                rows={2}
                maxLength={FIELD_LIMITS.locationDescMax}
                value={locDescription}
                onChange={(e) => setLocDescription(e.target.value)}
                className="w-full p-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          <div className="no-print space-y-2.5 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                {locType === 'machine'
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
                        <span>{getCategoryLabel(hw.category)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">Qty {hw.quantity}</span>
                      </div>
                      <div className="text-sm font-medium text-slate-900 truncate mt-0.5">{hw.name}</div>
                    </div>
                    <span className="text-xs font-medium text-blue-600 shrink-0">Edit</span>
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
            className={`inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl text-xs font-medium transition-colors ${
              confirmDelete
                ? 'bg-red-600 text-white hover:bg-red-700'
                : 'text-red-600 hover:bg-red-50'
            }`}
          >
            <Trash2 className="w-4 h-4" />
            {confirmDelete ? 'Confirm Delete?' : 'Delete Location'}
          </button>
          <button
            type="submit"
            disabled={busy || (!isLocDirty && !savedFlash)}
            className={`inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl text-sm font-medium transition-colors disabled:opacity-50 ${
              savedFlash
                ? 'bg-emerald-600 text-white'
                : 'bg-blue-600 text-white hover:bg-blue-700'
            }`}
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : savedFlash ? (
              <Check className="w-4 h-4" />
            ) : null}
            {savedFlash ? 'Saved' : 'Save Changes'}
          </button>
        </div>
      </form>

      <DuplicateTagDialog
        isOpen={Boolean(locConflict)}
        code={locCode.trim() || location.code}
        conflictKind="location"
        conflictName={locConflict?.name ?? ''}
        suggestedCode={nextFreeLocCode}
        onUseSuggested={() => {
          setLocConflict(null);
          setLocCode(nextFreeLocCode);
          void performSaveLocation(nextFreeLocCode);
        }}
        onEdit={() => setLocConflict(null)}
        onSaveAnyway={() => {
          setLocConflict(null);
          void performSaveLocation(locCode.trim() || location.code);
        }}
      />
    </div>
  );
};
