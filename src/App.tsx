import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Box,
  Camera,
  Cpu,
  HardDrive,
  ListPlus,
  MapPin,
  Plus,
  QrCode,
  Search,
  Server,
  Share2,
  Upload,
  WifiOff,
} from 'lucide-react';
import { AgentShareView } from './components/AgentShareView';
import { DetailInspectorModal } from './components/DetailInspectorModal';
import { HardwareCaptureModal } from './components/HardwareCaptureModal';
import { LocationModal } from './components/LocationModal';
import { PrintPortal } from './components/PrintPortal';
import type { PrintJob } from './components/PrintPortal';
import { PrintStudioView } from './components/PrintStudioView';
import { PWAInstallButton } from './components/PWAInstallButton';
import type { PrintableStickerData } from './components/QRStickerCard';
import { QRScannerModal } from './components/QRScannerModal';
import { QuickImportModal } from './components/QuickImportModal';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  getNextAssetTag,
  getNextLocationCode,
  importPortableBackup,
  seedHomelabStarter,
  subscribeInventory,
  syncInventoryFromServer,
} from './lib/inventoryService';
import { getItemPhoto } from './lib/photoStore';
import { parseQrPayload } from './lib/qr';
import type { ParsedScanTarget } from './lib/qr';
import type {
  HardwareCategory,
  HardwareItem,
  HardwareStatus,
  StickerSize,
  StorageLocation,
} from './types/inventory';
import {
  CATEGORY_LABELS,
  LOCATION_TYPE_LABELS,
  STATUS_LABELS,
} from './types/inventory';

type ActiveView = 'inventory' | 'locations' | 'print' | 'share';

export default function App() {
  const isOnline = useOnlineStatus();

  const [locations, setLocations] = useState<StorageLocation[]>([]);
  const [items, setItems] = useState<HardwareItem[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<ActiveView>('inventory');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | HardwareStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | HardwareCategory>('all');
  const [locationTabFilter, setLocationTabFilter] = useState<'all' | 'box' | 'machine'>('all');

  const [captureModalOpen, setCaptureModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<HardwareItem | null>(null);
  const [duplicateSource, setDuplicateSource] = useState<HardwareItem | null>(null);
  const [captureDefaultLocId, setCaptureDefaultLocId] = useState<string>('');

  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [editingLocation, setEditingLocation] = useState<StorageLocation | null>(null);

  const [quickImportOpen, setQuickImportOpen] = useState(false);
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);
  const [scanNotice, setScanNotice] = useState<string | null>(null);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [inspectedItem, setInspectedItem] = useState<HardwareItem | null>(null);
  const [inspectedLocation, setInspectedLocation] = useState<StorageLocation | null>(null);
  const [pendingDeepScan, setPendingDeepScan] = useState<ParsedScanTarget | null>(() => {
    if (typeof window === 'undefined') return null;
    const param = new URLSearchParams(window.location.search).get('scan');
    return param ? parseQrPayload(param) : null;
  });

  const [thumbMap, setThumbMap] = useState<Record<string, string>>({});

  useEffect(() => {
    const unsubscribe = subscribeInventory((state) => {
      setLocations(state.locations);
      setItems(state.items);
    });
    void syncInventoryFromServer().finally(() => {
      setDataLoading(false);
    });
    return unsubscribe;
  }, []);

  // Hydrate hardware thumbnails (from IndexedDB or local self-hosted server)
  useEffect(() => {
    let active = true;
    async function loadThumbs() {
      const updates: Record<string, string> = {};
      for (const item of items.slice(0, 80)) {
        if (!thumbMap[item.id]) {
          const url = await getItemPhoto(item.id);
          if (url) updates[item.id] = url;
        }
      }
      if (active && Object.keys(updates).length > 0) {
        setThumbMap((prev) => ({ ...prev, ...updates }));
      }
    }
    if (items.length > 0) {
      void loadThumbs();
    }
    return () => {
      active = false;
    };
  }, [items, thumbMap]);

  // Keep inspected modal synced with state updates
  useEffect(() => {
    if (inspectedItem) {
      const fresh = items.find((i) => i.id === inspectedItem.id);
      if (fresh) setInspectedItem(fresh);
    }
  }, [items, inspectedItem]);

  useEffect(() => {
    if (inspectedLocation) {
      const fresh = locations.find((l) => l.id === inspectedLocation.id);
      if (fresh) setInspectedLocation(fresh);
    }
  }, [locations, inspectedLocation]);

  const resolveScanTarget = useCallback(
    (target: ParsedScanTarget) => {
      setScannerOpen(false);
      if (target.kind === 'item') {
        const found = items.find((i) => i.id === target.id);
        if (found) {
          setInspectedLocation(null);
          setInspectedItem(found);
          return true;
        }
      } else {
        const foundLoc = locations.find((l) => l.id === target.id);
        if (foundLoc) {
          setInspectedItem(null);
          setInspectedLocation(foundLoc);
          return true;
        }
      }
      setScanNotice(`No item or location matched QR code "${target.kind}:${target.id}".`);
      setTimeout(() => setScanNotice(null), 5000);
      return false;
    },
    [items, locations]
  );

  // Resolve ?scan=... deep link from phone camera once inventory loads
  useEffect(() => {
    if (!pendingDeepScan || dataLoading) return;
    if (items.length === 0 && locations.length === 0) return;
    resolveScanTarget(pendingDeepScan);
    setPendingDeepScan(null);
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [pendingDeepScan, dataLoading, items.length, locations.length, resolveScanTarget]);

  const handlePrintStickers = useCallback(
    (stickers: PrintableStickerData[], size: StickerSize = '2.25x1.25') => {
      if (stickers.length === 0) return;
      setPrintJob({ stickers, size, jobId: Date.now() });
    },
    []
  );

  const handlePrintFinished = useCallback(() => {
    setPrintJob(null);
  }, []);

  const nextAssetTag = useMemo(() => getNextAssetTag(items), [items]);
  const nextBoxCode = useMemo(() => getNextLocationCode(locations, 'box'), [locations]);
  const nextRigCode = useMemo(() => getNextLocationCode(locations, 'machine'), [locations]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.assetTag.toLowerCase().includes(q) ||
        item.manufacturer.toLowerCase().includes(q) ||
        item.model.toLowerCase().includes(q) ||
        item.specs.toLowerCase().includes(q) ||
        item.locationLabel.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [items, searchQuery, statusFilter, categoryFilter]);

  const filteredLocations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return locations.filter((loc) => {
      if (locationTabFilter === 'machine' && loc.locationType !== 'machine') return false;
      if (locationTabFilter === 'box' && loc.locationType === 'machine') return false;
      if (!q) return true;
      return (
        loc.name.toLowerCase().includes(q) ||
        loc.code.toLowerCase().includes(q) ||
        loc.room.toLowerCase().includes(q) ||
        loc.position.toLowerCase().includes(q) ||
        loc.description.toLowerCase().includes(q)
      );
    });
  }, [locations, locationTabFilter, searchQuery]);

  const totalUnits = useMemo(() => items.reduce((acc, i) => acc + i.quantity, 0), [items]);
  const boxCount = useMemo(
    () => locations.filter((l) => l.locationType !== 'machine').length,
    [locations]
  );
  const machineCount = useMemo(
    () => locations.filter((l) => l.locationType === 'machine').length,
    [locations]
  );

  const handleLoadStarter = async () => {
    setSeeding(true);
    try {
      await seedHomelabStarter();
    } finally {
      setSeeding(false);
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const result = await importPortableBackup(text);
      setImportNotice(
        `Imported ${result.addedItems} hardware item${result.addedItems === 1 ? '' : 's'} and ${result.addedLocations} location${result.addedLocations === 1 ? '' : 's'}.`
      );
      setTimeout(() => setImportNotice(null), 4000);
    } catch {
      setImportNotice('Could not parse that JSON backup file.');
      setTimeout(() => setImportNotice(null), 4000);
    }
    e.target.value = '';
  };

  const openNewCapture = (defaultLocationId = '') => {
    setEditingItem(null);
    setDuplicateSource(null);
    setCaptureDefaultLocId(defaultLocationId);
    setCaptureModalOpen(true);
  };

  return (
    <>
      <div id="racktag-app-shell" className="min-h-screen bg-slate-50 text-slate-900 pb-24 md:pb-12">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="no-print sticky top-0 z-30 h-14 md:h-16 bg-white/90 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveView('inventory')}
            className="font-display text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0"
          >
            RackTag
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {(
              [
                ['inventory', 'Inventory'],
                ['locations', 'Boxes & Rigs'],
                ['print', 'Print Stickers'],
                ['share', 'Hermes & Radako'],
              ] as const
            ).map(([view, label]) => (
              <button
                key={view}
                type="button"
                onClick={() => setActiveView(view)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  activeView === view
                    ? 'text-slate-950 border-blue-600'
                    : 'text-slate-500 border-transparent hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => openNewCapture()}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl bg-blue-600 text-white text-xs sm:text-sm font-medium hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Camera className="w-4 h-4" />
              Snap Hardware
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {/* Workspace Utility Toolbar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex items-center gap-2 min-h-[40px] px-3.5 rounded-xl bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <QrCode className="w-4 h-4" />
              Scan QR Sticker
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingLocation(null);
                setLocationModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4 text-blue-600" />
              Add Box / Machine
            </button>
            <PWAInstallButton />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <button
              type="button"
              onClick={() => setQuickImportOpen(true)}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <ListPlus className="w-3.5 h-3.5 text-blue-600" />
              Quick Import
            </button>
            <label className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors whitespace-nowrap">
              <Upload className="w-3.5 h-3.5 text-slate-500" />
              Import JSON
              <input
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleImportJson(e)}
                className="hidden"
              />
            </label>
            <span className="hidden sm:inline text-slate-400">Local Self-Hosted Storage</span>
          </div>
        </div>

        {importNotice && (
          <div className="no-print rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-800">
            {importNotice}
          </div>
        )}

        {scanNotice && (
          <div className="no-print rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-800">
            {scanNotice}
          </div>
        )}

        {/* 4-Column Summary Strip */}
        <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500">Tracked Hardware</div>
            <div className="mt-1 font-display text-2xl font-bold text-slate-950 tabular-nums">
              {items.length}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500">Total Units</div>
            <div className="mt-1 font-display text-2xl font-bold text-slate-950 tabular-nums">
              {totalUnits}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500">Storage Boxes &amp; Shelves</div>
            <div className="mt-1 font-display text-2xl font-bold text-slate-950 tabular-nums">
              {boxCount}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500">Machines &amp; Cluster Nodes</div>
            <div className="mt-1 font-display text-2xl font-bold text-slate-950 tabular-nums">
              {machineCount}
            </div>
          </div>
        </div>

        {/* View Content */}
        {activeView === 'inventory' && (
          <section className="space-y-4">
            <div className="flex flex-col md:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search hardware, asset tags (HW-102), boxes, Unraid, Proxmox..."
                  className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
                  {(
                    [
                      ['all', 'All'],
                      ['stored', 'In Storage'],
                      ['installed', 'Installed'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setStatusFilter(val)}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        statusFilter === val
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value as 'all' | HardwareCategory)}
                  className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800"
                  aria-label="Filter by category"
                >
                  <option value="all">All Categories</option>
                  {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {dataLoading && items.length === 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-36 rounded-2xl bg-white border border-slate-200 animate-pulse" />
                ))}
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-12 text-center space-y-4">
                <HardDrive className="w-10 h-10 mx-auto text-slate-400" />
                <div className="max-w-md mx-auto space-y-1.5">
                  <h2 className="text-base font-semibold text-slate-900">
                    {items.length === 0 ? 'Your local hardware bench is ready' : 'No matching hardware found'}
                  </h2>
                  <p className="text-sm text-slate-600">
                    {items.length === 0
                      ? 'Snap a photo of your first GPU, drive, or SBC to print a QR sticker, or load a starter setup with Unraid, Proxmox, and sample boxes.'
                      : 'Try clearing your search or status filter.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => openNewCapture()}
                    className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 transition-colors"
                  >
                    <Camera className="w-4 h-4" />
                    Snap First Hardware
                  </button>
                  {items.length === 0 && locations.length === 0 && (
                    <button
                      type="button"
                      disabled={seeding}
                      onClick={() => void handleLoadStarter()}
                      className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 disabled:opacity-50 transition-colors"
                    >
                      <Server className="w-4 h-4 text-blue-600" />
                      {seeding ? 'Setting up...' : 'Load Unraid & Proxmox Starter'}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredItems.map((item) => {
                  const thumb = thumbMap[item.id];
                  const loc = item.locationId
                    ? locations.find((l) => l.id === item.locationId)
                    : undefined;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setInspectedLocation(null);
                        setInspectedItem(item);
                      }}
                      className="group bg-white border border-slate-200 hover:border-slate-300 rounded-2xl p-4 text-left transition-colors flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start gap-3.5">
                        <div className="w-16 h-16 rounded-xl border border-slate-200 bg-slate-50 overflow-hidden shrink-0 flex items-center justify-center">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={item.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Cpu className="w-6 h-6 text-slate-400" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-xs text-slate-500">
                            <span className="font-mono font-semibold text-slate-800">
                              {item.assetTag}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{CATEGORY_LABELS[item.category]}</span>
                          </div>
                          <h3 className="text-sm font-semibold text-slate-900 line-clamp-2 mt-0.5 group-hover:text-blue-600 transition-colors">
                            {item.name}
                          </h3>
                          {(item.manufacturer || item.model) && (
                            <div className="text-xs text-slate-500 truncate mt-0.5">
                              {[item.manufacturer, item.model].filter(Boolean).join(' ')}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-600 truncate inline-flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">
                            {loc ? `${loc.code} · ${loc.name}` : item.locationLabel || 'Unassigned'}
                          </span>
                        </span>
                        <span className="font-medium text-slate-700 whitespace-nowrap shrink-0 tabular-nums">
                          {STATUS_LABELS[item.status]} · x{item.quantity}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {activeView === 'locations' && (
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-fit">
                {(
                  [
                    ['all', 'All Locations'],
                    ['box', 'Storage Boxes & Shelves'],
                    ['machine', 'Machines & Cluster'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setLocationTabFilter(val)}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      locationTabFilter === val
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  setEditingLocation(null);
                  setLocationModalOpen(true);
                }}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                New Box or Machine
              </button>
            </div>

            {filteredLocations.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
                <Box className="w-9 h-9 mx-auto text-slate-400" />
                <h2 className="text-base font-semibold text-slate-900">No storage boxes or machines yet</h2>
                <p className="text-sm text-slate-600 max-w-md mx-auto">
                  Create QR-labeled storage totes (with room and shelf details) or register your Unraid server and Proxmox cluster nodes to track installed parts.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredLocations.map((loc) => {
                  const count = items.filter((i) => i.locationId === loc.id).length;
                  return (
                    <button
                      key={loc.id}
                      type="button"
                      onClick={() => {
                        setInspectedItem(null);
                        setInspectedLocation(loc);
                      }}
                      className="group bg-white border border-slate-200 hover:border-slate-300 rounded-2xl p-5 text-left transition-colors flex flex-col justify-between gap-4"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                          <span className="font-mono font-semibold text-slate-800">{loc.code}</span>
                          <span>{LOCATION_TYPE_LABELS[loc.locationType]}</span>
                        </div>
                        <h3 className="text-base font-semibold text-slate-900 mt-1 group-hover:text-blue-600 transition-colors">
                          {loc.name}
                        </h3>
                        {(loc.room || loc.position) && (
                          <div className="text-xs text-slate-600 mt-1">
                            {[loc.room, loc.position].filter(Boolean).join(' · ')}
                          </div>
                        )}
                        {loc.specs && (
                          <div className="text-xs text-slate-500 mt-2 line-clamp-2">{loc.specs}</div>
                        )}
                      </div>

                      <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700 tabular-nums">
                          {count} hardware item{count === 1 ? '' : 's'}
                        </span>
                        <span className="text-blue-600 font-medium">Open QR &amp; Contents</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {activeView === 'print' && (
          <PrintStudioView
            items={items}
            locations={locations}
            onPrintStickers={handlePrintStickers}
          />
        )}

        {activeView === 'share' && (
          <AgentShareView items={items} locations={locations} />
        )}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="no-print md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe">
        <div className="grid grid-cols-4 h-14 items-center">
          <button
            type="button"
            onClick={() => setActiveView('inventory')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
              activeView === 'inventory' ? 'text-blue-600' : 'text-slate-500'
            }`}
          >
            <Cpu className="w-5 h-5" />
            <span className="text-[10px] font-medium">Inventory</span>
          </button>

          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-slate-700"
          >
            <QrCode className="w-5 h-5" />
            <span className="text-[10px] font-medium">Scan QR</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveView('locations')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
              activeView === 'locations' ? 'text-blue-600' : 'text-slate-500'
            }`}
          >
            <Box className="w-5 h-5" />
            <span className="text-[10px] font-medium">Boxes</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveView('share')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
              activeView === 'share' ? 'text-blue-600' : 'text-slate-500'
            }`}
          >
            <Share2 className="w-5 h-5" />
            <span className="text-[10px] font-medium">Hermes</span>
          </button>
        </div>
      </nav>

      {/* Offline Banner */}
      {!isOnline && (
        <div className="no-print fixed bottom-16 md:bottom-4 left-4 z-50 inline-flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg">
          <WifiOff className="w-4 h-4" />
          Offline Mode — Local device cache active
        </div>
      )}

      {/* Modals */}
      <HardwareCaptureModal
        isOpen={captureModalOpen}
        locations={locations}
        existingItems={items}
        editingItem={editingItem}
        duplicateSource={duplicateSource}
        defaultLocationId={captureDefaultLocId}
        nextAssetTag={nextAssetTag}
        onClose={() => {
          setCaptureModalOpen(false);
          setEditingItem(null);
          setDuplicateSource(null);
        }}
        onSaved={(savedItem, openSticker, stayOpen) => {
          void getItemPhoto(savedItem.id).then((url) => {
            if (url) {
              setThumbMap((prev) => ({ ...prev, [savedItem.id]: url }));
            }
          });
          if (!stayOpen) {
            setCaptureModalOpen(false);
            setEditingItem(null);
            setDuplicateSource(null);
          }
          if (openSticker && !stayOpen) {
            setInspectedLocation(null);
            setInspectedItem(savedItem);
          }
        }}
      />

      <LocationModal
        isOpen={locationModalOpen}
        editingLocation={editingLocation}
        existingLocations={locations}
        nextBoxCode={nextBoxCode}
        nextRigCode={nextRigCode}
        onClose={() => {
          setLocationModalOpen(false);
          setEditingLocation(null);
        }}
        onSaved={(savedLoc) => {
          setLocationModalOpen(false);
          setEditingLocation(null);
          setInspectedItem(null);
          setInspectedLocation(savedLoc);
        }}
      />

      <QRScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanResolved={(target) => {
          const found = resolveScanTarget(target);
          if (!found) {
            setActiveView('inventory');
          }
        }}
      />

      <QuickImportModal
        isOpen={quickImportOpen}
        locations={locations}
        existingItems={items}
        onClose={() => setQuickImportOpen(false)}
        onImported={(count) => {
          setImportNotice(
            `Imported ${count} hardware item${count === 1 ? '' : 's'} with permanent QR pointers.`
          );
          setTimeout(() => setImportNotice(null), 4000);
        }}
      />

      <DetailInspectorModal
        item={inspectedItem}
        location={inspectedLocation}
        locations={locations}
        allItems={items}
        onClose={() => {
          setInspectedItem(null);
          setInspectedLocation(null);
        }}
        onEditItem={(item) => {
          setInspectedItem(null);
          setDuplicateSource(null);
          setEditingItem(item);
          setCaptureModalOpen(true);
        }}
        onDuplicateItem={(item) => {
          setInspectedItem(null);
          setEditingItem(null);
          setDuplicateSource(item);
          setCaptureModalOpen(true);
        }}
        onEditLocation={(loc) => {
          setInspectedLocation(null);
          setEditingLocation(loc);
          setLocationModalOpen(true);
        }}
        onAddItemToLocation={(locId) => {
          setInspectedLocation(null);
          openNewCapture(locId);
        }}
        onSelectItem={(item) => {
          setInspectedLocation(null);
          setInspectedItem(item);
        }}
        onSelectLocation={(loc) => {
          setInspectedItem(null);
          setInspectedLocation(loc);
        }}
        onPrintSticker={(sticker) => handlePrintStickers([sticker], '2.25x1.25')}
      />
      </div>

      <PrintPortal job={printJob} onFinished={handlePrintFinished} />
    </>
  );
}
