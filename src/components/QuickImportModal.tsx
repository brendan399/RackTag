import React, { useMemo, useState } from 'react';
import { AlertTriangle, FileSpreadsheet, ListPlus, Loader2, Upload, X } from 'lucide-react';
import {
  bulkCreateHardwareItems,
  findDuplicateAssetTag,
  getNextAssetTag,
  normalizeCodeForCompare,
} from '../lib/inventoryService';
import type { HardwareInput } from '../lib/inventoryService';
import type {
  HardwareCategory,
  HardwareItem,
  HardwareStatus,
  StorageLocation,
} from '../types/inventory';
import { CATEGORY_LABELS, STATUS_LABELS } from '../types/inventory';

interface QuickImportModalProps {
  isOpen: boolean;
  locations: StorageLocation[];
  existingItems: HardwareItem[];
  onClose: () => void;
  onImported: (count: number) => void;
}

type ImportMode = 'paste' | 'csv';

function guessCategory(text: string): HardwareCategory {
  const s = text.toLowerCase();
  if (/\b(rtx|gtx|radeon|rx\s?\d|arc\s?a\d|quadro|tesla|gpu|graphics)\b/.test(s)) return 'gpu';
  if (/\b(ddr\d|ram|dimm|sodimm|memory|ecc)\b/.test(s)) return 'ram';
  if (/\b(nvme|ssd|hdd|sas|sata|tb|ironwolf|exos|wd\s?red|980\s?pro|990\s?pro)\b/.test(s)) return 'storage';
  if (/\b(ryzen|intel\s?i\d|xeon|epyc|core\s?i\d|cpu|processor)\b/.test(s)) return 'cpu';
  if (/\b(motherboard|mobo|z\d{3}|b\d{3}|x\d{3}|atx|itx)\b/.test(s)) return 'motherboard';
  if (/\b(nic|10gbe|2\.5g|sfp\+?|x520|x540|connectx|mellanox|switch|router|dac|fiber|transceiver)\b/.test(s)) return 'network';
  if (/\b(raspberry|rpi|pi\s?[345]|esp32|arduino|orange\s?pi|odroid|sbc)\b/.test(s)) return 'sbc';
  if (/\b(psu|power\s?supply|seasonic|corsair\s?rm|watt|\d{3,4}w)\b/.test(s)) return 'psu';
  if (/\b(hba|lsi|sff-|cable|adapter|riser|pcie\s?to|splitter)\b/.test(s)) return 'cable';
  if (/\b(server|nas|unraid|proxmox|node|nuc|optiplex|thinkcentre)\b/.test(s)) return 'machine';
  return 'component';
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function normalizeCategory(raw: string | undefined, fallbackText: string): HardwareCategory {
  if (!raw) return guessCategory(fallbackText);
  const lower = raw.trim().toLowerCase();
  if (lower in CATEGORY_LABELS) return lower as HardwareCategory;
  for (const [k, label] of Object.entries(CATEGORY_LABELS)) {
    if (label.toLowerCase().includes(lower) || lower.includes(k)) {
      return k as HardwareCategory;
    }
  }
  return guessCategory(fallbackText);
}

function normalizeStatus(raw: string | undefined, fallback: HardwareStatus): HardwareStatus {
  if (!raw) return fallback;
  const lower = raw.trim().toLowerCase();
  if (lower.includes('install')) return 'installed';
  if (lower.includes('stor') || lower.includes('spare')) return 'stored';
  if (lower.includes('loan')) return 'loaned';
  if (lower.includes('repair') || lower.includes('broken')) return 'needs-repair';
  if (lower.includes('retire')) return 'retired';
  return fallback;
}

export const QuickImportModal: React.FC<QuickImportModalProps> = ({
  isOpen,
  locations,
  existingItems,
  onClose,
  onImported,
}) => {
  const [mode, setMode] = useState<ImportMode>('paste');
  const [rawText, setRawText] = useState('');
  const [targetLocationId, setTargetLocationId] = useState('');
  const [defaultStatus, setDefaultStatus] = useState<HardwareStatus>('stored');
  const [importing, setImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const parsedPreview = useMemo<HardwareInput[]>(() => {
    const loc = locations.find((l) => l.id === targetLocationId);
    const locLabel = loc ? `${loc.code} · ${loc.name}` : '';
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return [];

    const startTagNum = Number(getNextAssetTag(existingItems).replace(/^HW-/i, '')) || 101;

    if (mode === 'paste') {
      return lines.slice(0, 100).map((line, idx) => {
        // Split optional specs after "|"
        const [mainPart, ...rest] = line.split('|');
        const specs = rest.join(' | ').trim();
        let text = mainPart.trim();
        let quantity = 1;

        // Match leading quantity: "4x 16GB DDR4 ECC", "2 × Samsung 980 Pro", "4 16GB DDR4"
        const qtyPrefix = text.match(/^(\d{1,3})\s*[x×]?\s+(.+)$/i);
        if (qtyPrefix && Number(qtyPrefix[1]) > 0 && Number(qtyPrefix[1]) <= 999) {
          quantity = Number(qtyPrefix[1]);
          text = qtyPrefix[2].trim();
        } else {
          // Match trailing quantity: "SFP+ Transceiver x4"
          const qtySuffix = text.match(/^(.+?)\s+[x×](\d{1,3})$/i);
          if (qtySuffix && Number(qtySuffix[2]) > 0 && Number(qtySuffix[2]) <= 999) {
            text = qtySuffix[1].trim();
            quantity = Number(qtySuffix[2]);
          }
        }

        const category = guessCategory(`${text} ${specs}`);
        return {
          assetTag: `HW-${startTagNum + idx}`,
          name: text,
          category,
          manufacturer: '',
          model: '',
          serialNumber: '',
          specs,
          ports: [],
          tags: [],
          status: defaultStatus,
          quantity,
          locationId: loc ? loc.id : '',
          locationLabel: locLabel,
          notes: '',
        };
      });
    }

    // CSV mode
    const firstCols = parseCsvLine(lines[0]).map((c) => c.toLowerCase());
    const hasHeader = firstCols.some((c) =>
      ['name', 'hardware', 'item', 'asset tag', 'assettag', 'category', 'qty', 'quantity'].includes(c)
    );
    const headerCols = hasHeader ? firstCols : ['name', 'qty', 'category', 'manufacturer', 'model', 'specs', 'notes'];
    const dataLines = hasHeader ? lines.slice(1) : lines;

    const getCol = (cols: string[], aliases: string[]) => {
      for (const alias of aliases) {
        const idx = headerCols.findIndex((h) => h === alias || h.includes(alias));
        if (idx !== -1 && cols[idx] !== undefined) return cols[idx];
      }
      return '';
    };

    const results: HardwareInput[] = [];
    dataLines.slice(0, 150).forEach((line, idx) => {
      const cols = parseCsvLine(line);
      const name = getCol(cols, ['name', 'hardware', 'item']) || cols[0] || '';
      if (!name.trim()) return;
      const qtyRaw = Number(getCol(cols, ['qty', 'quantity']));
      const quantity = Number.isFinite(qtyRaw) && qtyRaw >= 1 ? Math.min(9999, Math.trunc(qtyRaw)) : 1;
      const manufacturer = getCol(cols, ['manufacturer', 'brand', 'make']);
      const model = getCol(cols, ['model', 'part']);
      const specs = getCol(cols, ['specs', 'specification']);
      const notes = getCol(cols, ['notes', 'note']);
      const portsRaw = getCol(cols, ['ports', 'interface']);
      const tagsRaw = getCol(cols, ['tags', 'tag']);
      const tagOverride = getCol(cols, ['asset tag', 'assettag', 'tag id']);
      const locText = getCol(cols, ['location', 'box', 'machine']);

      let resolvedLocId = loc ? loc.id : '';
      let resolvedLocLabel = locLabel;
      if (!resolvedLocId && locText) {
        const matchLoc = locations.find(
          (l) =>
            locText.toLowerCase().includes(l.code.toLowerCase()) ||
            locText.toLowerCase().includes(l.name.toLowerCase())
        );
        if (matchLoc) {
          resolvedLocId = matchLoc.id;
          resolvedLocLabel = `${matchLoc.code} · ${matchLoc.name}`;
        }
      }

      results.push({
        assetTag: tagOverride || `HW-${startTagNum + idx}`,
        name: name.trim(),
        category: normalizeCategory(getCol(cols, ['category', 'type']), `${name} ${specs}`),
        manufacturer: manufacturer.trim(),
        model: model.trim(),
        serialNumber: '',
        specs: specs.trim(),
        ports: portsRaw
          ? portsRaw.split(/[;|]/).map((s) => s.trim()).filter(Boolean)
          : [],
        tags: tagsRaw
          ? tagsRaw.split(/[;|]/).map((s) => s.trim().toLowerCase()).filter(Boolean)
          : [],
        status: normalizeStatus(getCol(cols, ['status']), defaultStatus),
        quantity,
        locationId: resolvedLocId,
        locationLabel: resolvedLocLabel,
        notes: notes.trim(),
      });
    });

    return results;
  }, [rawText, mode, targetLocationId, defaultStatus, locations, existingItems]);

  const duplicateTagSet = useMemo(() => {
    const dupes = new Set<string>();
    const seen = new Set<string>();
    for (const row of parsedPreview) {
      const norm = normalizeCodeForCompare(row.assetTag);
      if (!norm) continue;
      if (seen.has(norm) || findDuplicateAssetTag(existingItems, norm)) {
        dupes.add(norm);
      }
      seen.add(norm);
    }
    return dupes;
  }, [parsedPreview, existingItems]);

  const handleCsvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    const text = await file.text();
    setMode('csv');
    setRawText(text);
    e.target.value = '';
  };

  const handleImport = async () => {
    if (parsedPreview.length === 0) return;
    setImporting(true);
    setErrorMsg(null);
    try {
      const created = await bulkCreateHardwareItems(parsedPreview);
      setRawText('');
      onImported(created.length);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Bulk import failed.');
    } finally {
      setImporting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm sm:p-4">
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Quick Paste &amp; CSV Import</h2>
            <p className="text-xs text-slate-500">
              Batch-create inventory items with unique permanent QR pointers in one step.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
            aria-label="Close quick import"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Mode Tabs */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setMode('paste')}
                className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg text-xs font-medium transition-colors ${
                  mode === 'paste'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ListPlus className="w-3.5 h-3.5" />
                Paste List
              </button>
              <button
                type="button"
                onClick={() => setMode('csv')}
                className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg text-xs font-medium transition-colors ${
                  mode === 'csv'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Import CSV
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-blue-600" />
              Upload .csv File
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void handleCsvFile(e)}
                className="hidden"
              />
            </label>
          </div>

          {/* Target Box / Machine & Default Status */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Assign Batch To Box or Machine
              </label>
              <select
                value={targetLocationId}
                onChange={(e) => {
                  const id = e.target.value;
                  setTargetLocationId(id);
                  const loc = locations.find((l) => l.id === id);
                  if (loc?.locationType === 'machine') setDefaultStatus('installed');
                  else if (loc) setDefaultStatus('stored');
                }}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900"
              >
                <option value="">Unassigned (or use CSV Location column)</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    [{loc.code}] {loc.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Default Status
              </label>
              <select
                value={defaultStatus}
                onChange={(e) => setDefaultStatus(e.target.value as HardwareStatus)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900"
              >
                {Object.entries(STATUS_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Input Textarea */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {mode === 'paste'
                ? 'One item per line (supports "4x ...", optional "| specs")'
                : 'Paste CSV rows (accepts RackTag CSV exports or simple name,qty,category,specs)'}
            </label>
            <textarea
              rows={6}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={
                mode === 'paste'
                  ? '4x 16GB DDR4 ECC 2666MHz\n2x Samsung 980 Pro 2TB NVMe\nIntel X520-DA2 10GbE NIC | Dual SFP+, PCIe 2.0 x8\nRaspberry Pi 5 8GB'
                  : 'name,qty,category,specs\nSamsung 980 Pro 2TB,2,storage,PCIe 4.0 M.2 NVMe\nIntel X520-DA2,1,network,Dual 10GbE SFP+'
              }
              className="w-full p-3.5 rounded-xl border border-slate-200 font-mono text-xs text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {errorMsg}
            </div>
          )}

          {/* Live Preview */}
          {parsedPreview.length > 0 && (
            <div className="space-y-2">
              {duplicateTagSet.size > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    <span className="font-semibold">Duplicate tag notice:</span>{' '}
                    {Array.from(duplicateTagSet).join(', ')} already exist{duplicateTagSet.size === 1 ? 's' : ''}. You can still import them as-is.
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="font-medium">
                  Preview ({parsedPreview.length} item{parsedPreview.length === 1 ? '' : 's'} ready)
                </span>
                <span className="tabular-nums">
                  {parsedPreview.reduce((sum, i) => sum + i.quantity, 0)} total units
                </span>
              </div>
              <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                {parsedPreview.map((item, idx) => {
                  const isDup = duplicateTagSet.has(normalizeCodeForCompare(item.assetTag));
                  return (
                    <div
                      key={`${item.assetTag}-${idx}`}
                      className={`px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs ${
                        isDup ? 'bg-amber-50/50' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">{item.name}</div>
                        <div className="text-slate-500 flex items-center gap-1.5 mt-0.5">
                          <span className={`font-mono ${isDup ? 'font-semibold text-amber-700' : 'text-slate-700'}`}>
                            {item.assetTag}
                          </span>
                          {isDup && <span className="text-amber-700">· Duplicate tag</span>}
                          <span aria-hidden="true">·</span>
                          <span>{CATEGORY_LABELS[item.category]}</span>
                          {item.specs && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{item.specs}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <span className="font-mono tabular-nums font-medium text-slate-700 shrink-0">
                        x{item.quantity}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 flex items-center justify-end gap-2.5 shrink-0 bg-white">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={importing || parsedPreview.length === 0}
            onClick={() => void handleImport()}
            className="min-h-[44px] px-5 rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-2"
          >
            {importing && <Loader2 className="w-4 h-4 animate-spin" />}
            Import {parsedPreview.length > 0 ? `${parsedPreview.length} Items` : 'Items'}
          </button>
        </div>
      </div>
    </div>
  );
};
