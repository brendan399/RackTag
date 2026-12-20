import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import {
  createLocation,
  findDuplicateLocationCode,
  getNextLocationCode,
  updateLocation,
} from '../lib/inventoryService';
import type { LocationType, StorageLocation } from '../types/inventory';
import { FIELD_LIMITS, LOCATION_TYPE_LABELS } from '../types/inventory';
import { DuplicateTagDialog } from './DuplicateTagDialog';

interface LocationModalProps {
  isOpen: boolean;
  editingLocation?: StorageLocation | null;
  existingLocations?: StorageLocation[];
  nextBoxCode: string;
  nextRigCode: string;
  boxCodePrefix?: string;
  rigCodePrefix?: string;
  warnDuplicateTags?: boolean;
  onClose: () => void;
  onSaved: (loc: StorageLocation) => void;
}

export const LocationModal: React.FC<LocationModalProps> = ({
  isOpen,
  editingLocation,
  existingLocations = [],
  nextBoxCode,
  nextRigCode,
  boxCodePrefix = 'BOX',
  rigCodePrefix = 'RIG',
  warnDuplicateTags = true,
  onClose,
  onSaved,
}) => {
  const [locationType, setLocationType] = useState<LocationType>('box');
  const [code, setCode] = useState(nextBoxCode);
  const [name, setName] = useState('');
  const [room, setRoom] = useState('');
  const [position, setPosition] = useState('');
  const [specs, setSpecs] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [duplicateConflict, setDuplicateConflict] = useState<StorageLocation | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setDuplicateConflict(null);
    if (editingLocation) {
      setLocationType(editingLocation.locationType);
      setCode(editingLocation.code);
      setName(editingLocation.name);
      setRoom(editingLocation.room);
      setPosition(editingLocation.position);
      setSpecs(editingLocation.specs);
      setDescription(editingLocation.description);
    } else {
      setLocationType('box');
      setCode(nextBoxCode);
      setName('');
      setRoom('');
      setPosition('');
      setSpecs('');
      setDescription('');
    }
  }, [isOpen, editingLocation, nextBoxCode]);

  const handleTypeChange = (nextType: LocationType) => {
    setLocationType(nextType);
    if (!editingLocation) {
      setCode(nextType === 'machine' ? nextRigCode : nextBoxCode);
    }
  };

  const liveDuplicate = warnDuplicateTags
    ? findDuplicateLocationCode(existingLocations, code, editingLocation?.id)
    : undefined;
  const suggestedCode = getNextLocationCode(
    existingLocations,
    locationType,
    locationType === 'machine' ? rigCodePrefix : boxCodePrefix
  );

  const performSave = async (codeOverride?: string) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const payload = {
        code: (codeOverride ?? code.trim()) || (locationType === 'machine' ? nextRigCode : nextBoxCode),
        name: name.trim(),
        locationType,
        room: room.trim(),
        position: position.trim(),
        specs: specs.trim(),
        description: description.trim(),
      };

      if (editingLocation) {
        await updateLocation(editingLocation.id, payload);
        onSaved({ ...editingLocation, ...payload });
      } else {
        const created = await createLocation(payload);
        onSaved(created);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save location.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg('Please enter a name for this storage box or machine.');
      return;
    }

    const candidate = code.trim() || (locationType === 'machine' ? nextRigCode : nextBoxCode);
    if (warnDuplicateTags) {
      const conflict = findDuplicateLocationCode(existingLocations, candidate, editingLocation?.id);
      if (conflict) {
        setDuplicateConflict(conflict);
        return;
      }
    }

    await performSave(candidate);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm sm:p-4">
      <div className="w-full max-w-lg max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {editingLocation ? `Edit ${editingLocation.code}` : 'Add Storage Box or Machine'}
            </h2>
            <p className="text-xs text-slate-500">
              Track where storage bins live or which machine holds installed parts.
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

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1.5">Location Type</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-slate-100 rounded-xl">
              {(['box', 'machine', 'shelf', 'desk'] as LocationType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => handleTypeChange(t)}
                  className={`min-h-[40px] px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    locationType === t
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {LOCATION_TYPE_LABELS[t]}
                </button>
              ))}
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {locationType === 'machine' ? 'Machine / Node Name *' : 'Storage Box / Shelf Name *'}
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.locationNameMax}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  locationType === 'machine'
                    ? 'e.g. Unraid Main Server, Proxmox Node 2'
                    : 'e.g. Clear Tote #4 (PCIe & Cables)'
                }
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                QR Sticker Code *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.codeMax}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="BOX-04"
                className={`w-full min-h-[44px] px-3.5 rounded-xl border font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 ${
                  liveDuplicate
                    ? 'border-amber-400 bg-amber-50/40 focus:ring-amber-500/20 focus:border-amber-500'
                    : 'border-slate-200 focus:ring-blue-600/20 focus:border-blue-600'
                }`}
              />
              {liveDuplicate && (
                <p className="mt-1 text-[11px] text-amber-700 leading-snug">
                  Already used by <span className="font-medium">{liveDuplicate.name}</span>.
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Room / Area
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.roomMax}
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                placeholder="Garage, Server Closet, Office..."
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Exact Shelf / Rack Position
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.positionMax}
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                placeholder="Top Shelf Left, 4U Rack Slot 2..."
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {locationType === 'machine' ? 'Host Motherboard / CPU / OS Specs' : 'Container Size / Label Info'}
            </label>
            <input
              type="text"
              maxLength={FIELD_LIMITS.locationSpecsMax}
              value={specs}
              onChange={(e) => setSpecs(e.target.value)}
              placeholder={
                locationType === 'machine'
                  ? 'e.g. Proxmox VE 8 · Ryzen 9 5950X · 128GB DDR4'
                  : 'e.g. 27L Black/Yellow Tote'
              }
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Contents & Location Notes
            </label>
            <textarea
              rows={2}
              maxLength={FIELD_LIMITS.locationDescMax}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What belongs in this box or what workloads run on this machine..."
              className="w-full p-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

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
              {editingLocation ? 'Save Location' : 'Create & Generate QR'}
            </button>
          </div>
        </form>
      </div>

      <DuplicateTagDialog
        isOpen={Boolean(duplicateConflict)}
        code={code.trim() || suggestedCode}
        conflictKind="location"
        conflictName={duplicateConflict?.name ?? ''}
        suggestedCode={suggestedCode}
        onUseSuggested={() => {
          setDuplicateConflict(null);
          setCode(suggestedCode);
          void performSave(suggestedCode);
        }}
        onEdit={() => setDuplicateConflict(null)}
        onSaveAnyway={() => {
          setDuplicateConflict(null);
          void performSave(code.trim() || suggestedCode);
        }}
      />
    </div>
  );
};
