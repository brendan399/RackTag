import React, { useEffect, useState } from 'react';
import { Camera, ImagePlus, Loader2, Sparkles, X } from 'lucide-react';
import { compressImageFile, getItemPhoto, saveItemPhoto } from '../lib/photoStore';
import { createHardwareItem, updateHardwareItem } from '../lib/inventoryService';
import type {
  HardwareCategory,
  HardwareItem,
  HardwareStatus,
  IdentifiedHardware,
  StorageLocation,
} from '../types/inventory';
import {
  CATEGORY_LABELS,
  FIELD_LIMITS,
  STATUS_LABELS,
} from '../types/inventory';

interface HardwareCaptureModalProps {
  isOpen: boolean;
  locations: StorageLocation[];
  editingItem?: HardwareItem | null;
  defaultLocationId?: string;
  nextAssetTag: string;
  onClose: () => void;
  onSaved: (item: HardwareItem, openSticker: boolean) => void;
}

export const HardwareCaptureModal: React.FC<HardwareCaptureModalProps> = ({
  isOpen,
  locations,
  editingItem,
  defaultLocationId = '',
  nextAssetTag,
  onClose,
  onSaved,
}) => {
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoMime, setPhotoMime] = useState<string>('image/jpeg');
  const [identifying, setIdentifying] = useState(false);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [assetTag, setAssetTag] = useState(nextAssetTag);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<HardwareCategory>('component');
  const [manufacturer, setManufacturer] = useState('');
  const [model, setModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [specs, setSpecs] = useState('');
  const [portsText, setPortsText] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [status, setStatus] = useState<HardwareStatus>('stored');
  const [quantity, setQuantity] = useState(1);
  const [locationId, setLocationId] = useState(defaultLocationId);
  const [notes, setNotes] = useState('');
  const [openStickerAfterSave, setOpenStickerAfterSave] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setAiMessage(null);

    if (editingItem) {
      setAssetTag(editingItem.assetTag);
      setName(editingItem.name);
      setCategory(editingItem.category);
      setManufacturer(editingItem.manufacturer);
      setModel(editingItem.model);
      setSerialNumber(editingItem.serialNumber);
      setSpecs(editingItem.specs);
      setPortsText(editingItem.ports.join(', '));
      setTagsText(editingItem.tags.join(', '));
      setStatus(editingItem.status);
      setQuantity(editingItem.quantity);
      setLocationId(editingItem.locationId);
      setNotes(editingItem.notes);
      setOpenStickerAfterSave(false);
      void getItemPhoto(editingItem.id).then((url) => setPhotoPreview(url));
    } else {
      setAssetTag(nextAssetTag);
      setName('');
      setCategory('component');
      setManufacturer('');
      setModel('');
      setSerialNumber('');
      setSpecs('');
      setPortsText('');
      setTagsText('');
      const initialLoc = locations.find((l) => l.id === defaultLocationId);
      setStatus(initialLoc?.locationType === 'machine' ? 'installed' : 'stored');
      setQuantity(1);
      setLocationId(defaultLocationId);
      setNotes('');
      setPhotoPreview(null);
      setOpenStickerAfterSave(true);
    }
  }, [isOpen, editingItem, defaultLocationId, nextAssetTag, locations]);

  const handlePhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const { dataUrl, mimeType } = await compressImageFile(file, 1024, 0.84);
      setPhotoPreview(dataUrl);
      setPhotoMime(mimeType);
      await runVisionIdentify(dataUrl, mimeType);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to process photo.');
    }
  };

  const runVisionIdentify = async (dataUrl: string, mimeType: string) => {
    setIdentifying(true);
    setAiMessage('Inspecting hardware photo...');
    setErrorMsg(null);
    try {
      const response = await fetch('/api/ai/identify-hardware', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType,
          hint: name ? `User typed hint: ${name}` : undefined,
        }),
      });
      const data = (await response.json()) as { result?: IdentifiedHardware; error?: string };
      if (!response.ok || !data.result) {
        throw new Error(data.error || 'Could not identify hardware from this image.');
      }

      const r = data.result;
      setName(r.name || '');
      if (r.category && r.category in CATEGORY_LABELS) {
        setCategory(r.category);
      }
      setManufacturer(r.manufacturer || '');
      setModel(r.model || '');
      setSpecs(r.specs || '');
      setPortsText((r.ports ?? []).join(', '));
      setTagsText((r.tags ?? []).join(', '));
      if (r.notes) setNotes((prev) => (prev ? prev : r.notes));
      setAiMessage('Hardware details pre-filled from photo. Review and save.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Vision identification failed.');
      setAiMessage(null);
    } finally {
      setIdentifying(false);
    }
  };

  const handleLocationChange = (newLocationId: string) => {
    setLocationId(newLocationId);
    const loc = locations.find((l) => l.id === newLocationId);
    if (loc) {
      if (loc.locationType === 'machine') {
        setStatus('installed');
      } else if (status === 'installed') {
        setStatus('stored');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg('Please enter a hardware name.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);

    try {
      const chosenLoc = locations.find((l) => l.id === locationId);
      const locationLabel = chosenLoc ? `${chosenLoc.code} · ${chosenLoc.name}` : '';
      const ports = portsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, FIELD_LIMITS.portsMaxItems);
      const tags = tagsText
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, FIELD_LIMITS.tagsMaxItems);

      const payload = {
        assetTag: assetTag.trim() || nextAssetTag,
        name: name.trim(),
        category,
        manufacturer: manufacturer.trim(),
        model: model.trim(),
        serialNumber: serialNumber.trim(),
        specs: specs.trim(),
        ports,
        tags,
        status,
        quantity,
        locationId: chosenLoc ? chosenLoc.id : '',
        locationLabel,
        notes: notes.trim(),
      };

      let savedItem: HardwareItem;
      if (editingItem) {
        await updateHardwareItem(editingItem.id, payload);
        savedItem = {
          ...editingItem,
          ...payload,
        };
      } else {
        savedItem = await createHardwareItem(payload);
      }

      if (photoPreview) {
        await saveItemPhoto(savedItem.id, photoPreview);
      }

      onSaved(savedItem, openStickerAfterSave);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save hardware item.');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm sm:p-4">
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {editingItem ? `Edit ${editingItem.assetTag}` : 'Snap & Tag Hardware'}
            </h2>
            <p className="text-xs text-slate-500">
              Take a photo to auto-identify specs or enter details manually.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Photo Capture Zone */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-col sm:flex-row items-center gap-4">
              <div className="w-full sm:w-36 h-36 rounded-xl bg-white border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                {photoPreview ? (
                  <img
                    src={photoPreview}
                    alt="Hardware preview"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="text-center p-3 text-slate-400">
                    <Camera className="w-7 h-7 mx-auto mb-1" />
                    <span className="text-xs block">No photo yet</span>
                  </div>
                )}
              </div>

              <div className="flex-1 w-full space-y-2.5">
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 cursor-pointer transition-colors">
                    <Camera className="w-4 h-4" />
                    Take Photo
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handlePhotoSelected}
                      className="hidden"
                    />
                  </label>
                  <label className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 cursor-pointer transition-colors">
                    <ImagePlus className="w-4 h-4 text-slate-600" />
                    Upload Image
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoSelected}
                      className="hidden"
                    />
                  </label>
                  {photoPreview && (
                    <button
                      type="button"
                      disabled={identifying}
                      onClick={() => void runVisionIdentify(photoPreview, photoMime)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 text-sm font-medium hover:bg-blue-100 disabled:opacity-60 transition-colors"
                    >
                      {identifying ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Sparkles className="w-4 h-4" />
                      )}
                      {identifying ? 'Identifying...' : 'Re-Identify'}
                    </button>
                  )}
                </div>

                {identifying && (
                  <div className="flex items-center gap-2 text-xs text-blue-700 font-medium">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{aiMessage}</span>
                  </div>
                )}
                {!identifying && aiMessage && (
                  <p className="text-xs text-emerald-700 font-medium">{aiMessage}</p>
                )}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {errorMsg}
            </div>
          )}

          {/* Core Identity */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Hardware Name *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.itemNameMax}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. NVIDIA RTX 3060 12GB"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                QR Asset Tag *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.codeMax}
                value={assetTag}
                onChange={(e) => setAssetTag(e.target.value.toUpperCase())}
                placeholder="HW-104"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as HardwareCategory)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              >
                {Object.entries(CATEGORY_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Manufacturer
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.manufacturerMax}
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value)}
                placeholder="ASUS, Intel, LSI..."
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Model / Part #
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.modelMax}
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="9300-8i, RPi4B..."
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          {/* Location / Machine Assignment */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Where is it? (Storage Box or Machine)
              </label>
              <select
                value={locationId}
                onChange={(e) => handleLocationChange(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              >
                <option value="">Unassigned (On workbench)</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    [{loc.code}] {loc.name}
                    {loc.locationType === 'machine' ? ' (Machine)' : loc.room ? ` · ${loc.room}` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as HardwareStatus)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              >
                {Object.entries(STATUS_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Specs & Interfaces */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Key Specifications
            </label>
            <input
              type="text"
              maxLength={FIELD_LIMITS.itemSpecsMax}
              value={specs}
              onChange={(e) => setSpecs(e.target.value)}
              placeholder="e.g. PCIe 4.0 x16 · 12GB GDDR6 · 170W TDP"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Ports / Interfaces (comma-separated)
              </label>
              <input
                type="text"
                value={portsText}
                onChange={(e) => setPortsText(e.target.value)}
                placeholder="PCIe 4.0 x16, SFP+, USB-C"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Quantity
              </label>
              <input
                type="number"
                min={1}
                max={9999}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tags (comma-separated)
              </label>
              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="unraid, proxmox, spare, cuda"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Serial Number (optional)
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.serialMax}
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
                placeholder="Optional S/N"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Notes & Project Ideas
            </label>
            <textarea
              rows={2}
              maxLength={FIELD_LIMITS.notesMax}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Condition, firmware flashed, or intended machine..."
              className="w-full p-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          {!editingItem && (
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={openStickerAfterSave}
                onChange={(e) => setOpenStickerAfterSave(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              Open printable QR sticker right after saving
            </label>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-60 transition-colors inline-flex items-center gap-2"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {editingItem ? 'Save Changes' : 'Save & Tag Hardware'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
