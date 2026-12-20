import React, { useEffect, useMemo, useState } from 'react';
import { Check, CheckSquare, Globe, Loader2, Printer, Square, Tag } from 'lucide-react';
import {
  generateBlankStickers,
  getNextAssetTag,
  getNextLocationCode,
} from '../lib/inventoryService';
import { getQrBaseUrl, resolveEffectiveQrPayload, setQrBaseUrl } from '../lib/qr';
import type { HardwareItem, StickerSize, StorageLocation } from '../types/inventory';
import { LOCATION_TYPE_LABELS, getCategoryLabel } from '../types/inventory';
import { QRStickerCard } from './QRStickerCard';
import type { PrintableStickerData } from './QRStickerCard';

interface PrintStudioViewProps {
  items: HardwareItem[];
  locations: StorageLocation[];
  defaultMinimal?: boolean;
  defaultSize?: StickerSize;
  assetTagPrefix?: string;
  boxCodePrefix?: string;
  qrBaseUrl?: string;
  onQrBaseUrlSaved?: (url: string) => void;
  onPrintStickers: (stickers: PrintableStickerData[], size: StickerSize) => void;
}

export const PrintStudioView: React.FC<PrintStudioViewProps> = ({
  items,
  locations,
  defaultMinimal = true,
  defaultSize = 'sheet',
  assetTagPrefix = 'HW',
  boxCodePrefix = 'BOX',
  qrBaseUrl,
  onQrBaseUrlSaved,
  onPrintStickers,
}) => {
  const [filterKind, setFilterKind] = useState<'all' | 'hardware' | 'locations'>('all');
  const [stickerSize, setStickerSize] = useState<StickerSize>(defaultSize);
  const [minimalPointer, setMinimalPointer] = useState<boolean>(defaultMinimal);
  const [baseUrlInput, setBaseUrlInput] = useState<string>(() => qrBaseUrl ?? getQrBaseUrl());
  const [savedBaseUrl, setSavedBaseUrl] = useState<string>(() => qrBaseUrl ?? getQrBaseUrl());
  const [urlSavedFlash, setUrlSavedFlash] = useState(false);
  const [blankKind, setBlankKind] = useState<'item' | 'loc'>('item');
  const [blankCount, setBlankCount] = useState<number>(10);
  const [generatingBlank, setGeneratingBlank] = useState(false);

  useEffect(() => {
    if (qrBaseUrl !== undefined) {
      setBaseUrlInput(qrBaseUrl);
      setSavedBaseUrl(qrBaseUrl);
    }
  }, [qrBaseUrl]);

  useEffect(() => {
    setStickerSize(defaultSize);
  }, [defaultSize]);

  useEffect(() => {
    setMinimalPointer(defaultMinimal);
  }, [defaultMinimal]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    items.slice(0, 8).forEach((i) => initial.add(`item:${i.id}`));
    locations.slice(0, 4).forEach((l) => initial.add(`loc:${l.id}`));
    return initial;
  });

  const allEntries = useMemo(() => {
    const hwEntries = items.map((item) => ({
      key: `item:${item.id}`,
      kind: 'hardware' as const,
      code: item.assetTag,
      title: item.name,
      subtitle: [item.manufacturer, item.model].filter(Boolean).join(' ') || getCategoryLabel(item.category),
      metaLine: item.locationLabel || 'Unassigned',
      qrPayload: resolveEffectiveQrPayload('item', item.id, item.qrPayload),
      kindLabel: 'Hardware Asset',
    }));

    const locEntries = locations.map((loc) => ({
      key: `loc:${loc.id}`,
      kind: 'locations' as const,
      code: loc.code,
      title: loc.name,
      subtitle: [loc.room, loc.position].filter(Boolean).join(' · ') || LOCATION_TYPE_LABELS[loc.locationType],
      metaLine: LOCATION_TYPE_LABELS[loc.locationType],
      qrPayload: resolveEffectiveQrPayload('loc', loc.id, loc.qrPayload),
      kindLabel: LOCATION_TYPE_LABELS[loc.locationType],
    }));

    return [...hwEntries, ...locEntries];
    // savedBaseUrl triggers recalculation when the user saves a custom self-hosted host
  }, [items, locations, savedBaseUrl]);

  const visibleEntries = useMemo(() => {
    if (filterKind === 'all') return allEntries;
    return allEntries.filter((e) => e.kind === filterKind);
  }, [allEntries, filterKind]);

  const queuedEntries = useMemo(
    () => visibleEntries.filter((e) => selectedIds.has(e.key)),
    [visibleEntries, selectedIds]
  );

  const toggleKey = (key: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      visibleEntries.forEach((e) => next.add(e.key));
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleSaveBaseUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = setQrBaseUrl(baseUrlInput);
    setBaseUrlInput(cleaned);
    setSavedBaseUrl(cleaned);
    onQrBaseUrlSaved?.(cleaned);
    setUrlSavedFlash(true);
    setTimeout(() => setUrlSavedFlash(false), 2000);
  };

  const nextBlankPreview =
    blankKind === 'item'
      ? getNextAssetTag(items, assetTagPrefix)
      : getNextLocationCode(locations, 'box', boxCodePrefix);

  const handleGenerateBlankSheet = async () => {
    setGeneratingBlank(true);
    try {
      const created = await generateBlankStickers(
        blankKind,
        blankCount,
        'box',
        blankKind === 'item' ? assetTagPrefix : boxCodePrefix
      );
      const printable: PrintableStickerData[] =
        blankKind === 'item'
          ? created.items.map((item) => ({
              key: `item:${item.id}`,
              code: item.assetTag,
              title: item.name,
              subtitle: 'Unclaimed hardware sticker',
              metaLine: 'Scan to claim',
              qrPayload: resolveEffectiveQrPayload('item', item.id, item.qrPayload),
              kindLabel: 'Hardware Asset',
              minimal: true,
            }))
          : created.locations.map((loc) => ({
              key: `loc:${loc.id}`,
              code: loc.code,
              title: loc.name,
              subtitle: 'Unclaimed box sticker',
              metaLine: 'Scan to claim',
              qrPayload: resolveEffectiveQrPayload('loc', loc.id, loc.qrPayload),
              kindLabel: 'Storage Box',
              minimal: true,
            }));

      if (printable.length > 0) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          printable.forEach((p) => next.add(p.key));
          return next;
        });
        onPrintStickers(printable, stickerSize);
      }
    } finally {
      setGeneratingBlank(false);
    }
  };

  const handlePrintQueued = () => {
    const toPrint = (queuedEntries.length > 0 ? queuedEntries : visibleEntries).map((entry) => ({
      key: entry.key,
      code: entry.code,
      title: entry.title,
      subtitle: entry.subtitle,
      metaLine: entry.metaLine,
      qrPayload: entry.qrPayload,
      kindLabel: entry.kindLabel,
      minimal: minimalPointer,
    }));
    if (toPrint.length > 0) {
      onPrintStickers(toPrint, stickerSize);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">QR Sticker Print Studio</h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Print just the QR code and a quick code like BOX-03—scan anytime to open and edit every field in the database without reprinting.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              {(['all', 'hardware', 'locations'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilterKind(k)}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                    filterKind === k
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {k === 'all' ? 'All Tags' : k === 'hardware' ? 'Hardware' : 'Boxes & Rigs'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setMinimalPointer(true)}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  minimalPointer
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Code Only
              </button>
              <button
                type="button"
                onClick={() => setMinimalPointer(false)}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  !minimalPointer
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Full Details
              </button>
            </div>

            <select
              value={stickerSize}
              onChange={(e) => setStickerSize(e.target.value as StickerSize)}
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800"
              aria-label="Sticker label format"
            >
              <option value="sheet">Letter Sheet Grid (3-Col)</option>
              <option value="2x1">Compact 2&quot; × 1&quot; Thermal</option>
              <option value="2.25x1.25">Standard 2.25&quot; × 1.25&quot;</option>
              <option value="3x2">Large Box Label 3&quot; × 2&quot;</option>
            </select>
          </div>
        </div>

        {/* Self-Hosted QR Target Host & Print Actions */}
        <div className="pt-4 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <form onSubmit={handleSaveBaseUrl} className="flex flex-wrap sm:flex-nowrap items-center gap-2 flex-1 max-w-xl">
            <div className="relative flex-1 min-w-[200px]">
              <Globe className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="url"
                value={baseUrlInput}
                onChange={(e) => setBaseUrlInput(e.target.value)}
                placeholder="Self-hosted URL (e.g. https://racktag.home.lan)"
                className="w-full min-h-[38px] pl-8 pr-3 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {urlSavedFlash && <Check className="w-3.5 h-3.5 text-emerald-600" />}
              {urlSavedFlash ? 'Host Saved' : 'Set QR Host'}
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={selectAllVisible}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              Select All
            </button>

            <button
              type="button"
              onClick={clearSelection}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Square className="w-3.5 h-3.5" />
              Clear
            </button>

            <button
              type="button"
              disabled={queuedEntries.length === 0}
              onClick={handlePrintQueued}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              Print Queued ({queuedEntries.length})
            </button>
          </div>
        </div>
      </div>

      {/* Pre-Printed Blank Sticker Pool ("Stick First, Fill Later") */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200/70 flex items-center justify-center shrink-0">
            <Tag className="w-5 h-5 text-blue-600" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Pre-Print Blank Sticker Sheet
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Generate spare Code Only tags starting at <span className="font-mono font-semibold text-slate-800">{nextBlankPreview}</span>—stick them onto gear or boxes first, then scan anytime to fill in details.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={blankKind}
            onChange={(e) => setBlankKind(e.target.value as 'item' | 'loc')}
            className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800"
            aria-label="Blank sticker type"
          >
            <option value="item">Hardware Tags ({assetTagPrefix}-xxx)</option>
            <option value="loc">Box Tags ({boxCodePrefix}-xx)</option>
          </select>

          <select
            value={blankCount}
            onChange={(e) => setBlankCount(Number(e.target.value))}
            className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 tabular-nums"
            aria-label="Number of blank stickers"
          >
            {[5, 10, 15, 20, 30].map((n) => (
              <option key={n} value={n}>
                {n} blank tags
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={generatingBlank}
            onClick={() => void handleGenerateBlankSheet()}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {generatingBlank ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
            Generate &amp; Print Blank
          </button>
        </div>
      </div>

      {visibleEntries.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
          Add hardware items or storage boxes first to generate printable QR stickers.
        </div>
      ) : (
        <div
          className={`grid gap-3.5 ${
            minimalPointer
              ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
              : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
          }`}
        >
          {visibleEntries.map((entry) => (
            <QRStickerCard
              key={entry.key}
              code={entry.code}
              title={entry.title}
              subtitle={entry.subtitle}
              metaLine={entry.metaLine}
              qrPayload={entry.qrPayload}
              kindLabel={entry.kindLabel}
              size={stickerSize}
              minimal={minimalPointer}
              selected={selectedIds.has(entry.key)}
              onToggleSelect={() => toggleKey(entry.key)}
              onPrint={(sticker) => onPrintStickers([sticker], stickerSize)}
            />
          ))}
        </div>
      )}
    </div>
  );
};
