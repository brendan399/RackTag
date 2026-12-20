import React, { useEffect, useState } from 'react';
import { Download, Loader2, Printer, X } from 'lucide-react';
import { renderQrDataUrl } from '../lib/qr';
import type { StickerSize } from '../types/inventory';
import type { PrintableStickerData } from './QRStickerCard';

interface PrintJob {
  stickers: PrintableStickerData[];
  size: StickerSize;
  jobId: number;
}

interface PrintPortalProps {
  job: PrintJob | null;
  onFinished: () => void;
}

export type { PrintJob };

function isEmbeddedFrame(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export const PrintPortal: React.FC<PrintPortalProps> = ({ job, onFinished }) => {
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [printAttempted, setPrintAttempted] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!job || job.stickers.length === 0) {
      setQrMap({});
      setPrintAttempted(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setPrintAttempted(false);

    async function renderAll() {
      const entries = await Promise.all(
        job!.stickers.map(async (s) => {
          try {
            const url = await renderQrDataUrl(s.qrPayload, 360);
            return [s.key, url] as const;
          } catch {
            return [s.key, ''] as const;
          }
        })
      );

      if (cancelled) return;
      const nextMap: Record<string, string> = {};
      for (const [k, v] of entries) {
        nextMap[k] = v;
      }
      setQrMap(nextMap);
      setLoading(false);
    }

    void renderAll();
    return () => {
      cancelled = true;
    };
  }, [job]);

  if (!job || job.stickers.length === 0) {
    return <div id="racktag-print-portal" className="hidden" aria-hidden="true" />;
  }

  const embedded = isEmbeddedFrame();

  const allMinimal = job.stickers.every((s) => s.minimal);

  const colsClass =
    job.stickers.length === 1
      ? 'print-cols-1'
      : allMinimal
      ? job.size === '2x1'
        ? 'print-cols-6'
        : job.size === '3x2'
        ? 'print-cols-3'
        : 'print-cols-5'
      : job.size === '2x1'
      ? 'print-cols-4'
      : job.size === '3x2'
      ? 'print-cols-2'
      : 'print-cols-3';

  const screenColsClass =
    job.stickers.length === 1
      ? 'grid-cols-1 justify-items-center'
      : allMinimal
      ? job.size === '2x1'
        ? 'grid-cols-3 sm:grid-cols-4 md:grid-cols-6'
        : job.size === '3x2'
        ? 'grid-cols-2 sm:grid-cols-3'
        : 'grid-cols-2 sm:grid-cols-4 md:grid-cols-5'
      : job.size === '2x1'
      ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4'
      : job.size === '3x2'
      ? 'grid-cols-1 sm:grid-cols-2'
      : 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3';

  const getPhysicalSizeStyle = (minimal?: boolean) => {
    if (minimal) {
      return job.size === '2x1'
        ? { width: '1in', padding: '0.05in' }
        : job.size === '3x2'
        ? { width: '1.85in', padding: '0.08in' }
        : { width: '1.25in', padding: '0.06in' };
    }
    return job.size === '2x1'
      ? { width: '2in', minHeight: '1in', padding: '0.08in' }
      : job.size === '2.25x1.25'
      ? { width: '2.25in', minHeight: '1.25in', padding: '0.1in' }
      : job.size === '3x2'
      ? { width: '3in', minHeight: '2in', padding: '0.14in' }
      : { padding: '0.1in' };
  };

  const qrSizeClass =
    job.size === '2x1'
      ? 'w-14 h-14'
      : job.size === '3x2'
      ? 'w-28 h-28'
      : 'w-20 h-20';

  // Called synchronously inside the user's click handler so browsers keep the print gesture alive
  const handlePrintNow = () => {
    setPrintAttempted(true);
    try {
      window.print();
    } catch {
      // Fallback notice already shown when printAttempted is true
    }
  };

  const handleDownloadSheetPng = async () => {
    setDownloading(true);
    try {
      const stickers = job.stickers;
      const cols =
        stickers.length === 1
          ? 1
          : allMinimal
          ? job.size === '2x1'
            ? Math.min(6, stickers.length)
            : job.size === '3x2'
            ? Math.min(3, stickers.length)
            : Math.min(5, stickers.length)
          : job.size === '2x1'
          ? Math.min(4, stickers.length)
          : job.size === '3x2'
          ? Math.min(2, stickers.length)
          : Math.min(3, stickers.length);
      const rows = Math.ceil(stickers.length / cols);

      const cellW = allMinimal
        ? job.size === '2x1'
          ? 280
          : job.size === '3x2'
          ? 480
          : 340
        : job.size === '2x1'
        ? 560
        : job.size === '3x2'
        ? 840
        : 640;
      const cellH = allMinimal
        ? job.size === '2x1'
          ? 324
          : job.size === '3x2'
          ? 540
          : 390
        : job.size === '2x1'
        ? 280
        : job.size === '3x2'
        ? 560
        : 356;
      const gap = allMinimal ? 24 : 36;
      const margin = 44;

      const canvas = document.createElement('canvas');
      canvas.width = margin * 2 + cols * cellW + (cols - 1) * gap;
      canvas.height = margin * 2 + rows * cellH + (rows - 1) * gap;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      for (let i = 0; i < stickers.length; i++) {
        const s = stickers[i];
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = margin + col * (cellW + gap);
        const y = margin + row * (cellH + gap);

        // Dashed cut border
        ctx.save();
        ctx.strokeStyle = '#64748B';
        ctx.lineWidth = 3;
        ctx.setLineDash([12, 8]);
        ctx.strokeRect(x, y, cellW, cellH);
        ctx.restore();

        const dataUrl = qrMap[s.key];

        if (s.minimal) {
          const pad = Math.round(cellW * 0.06);
          const qrDim = cellW - pad * 2;
          if (dataUrl) {
            await new Promise<void>((resolve) => {
              const img = new Image();
              img.onload = () => {
                ctx.drawImage(img, x + pad, y + pad, qrDim, qrDim);
                resolve();
              };
              img.onerror = () => resolve();
              img.src = dataUrl;
            });
          }

          const maxTextW = cellW - pad * 2;
          let fontSize = Math.round(cellW * 0.125);
          ctx.fillStyle = '#0F172A';
          ctx.font = `700 ${fontSize}px monospace`;
          while (fontSize > 18 && ctx.measureText(s.code).width > maxTextW) {
            fontSize -= 2;
            ctx.font = `700 ${fontSize}px monospace`;
          }
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const stripY = y + pad + qrDim + (cellH - pad - qrDim) / 2;
          ctx.fillText(s.code, x + cellW / 2, stripY);
          ctx.textAlign = 'left';
        } else {
          const qrPad = Math.round(cellH * 0.1);
          const qrDim = cellH - qrPad * 2;
          if (dataUrl) {
            await new Promise<void>((resolve) => {
              const img = new Image();
              img.onload = () => {
                ctx.drawImage(img, x + qrPad, y + qrPad, qrDim, qrDim);
                resolve();
              };
              img.onerror = () => resolve();
              img.src = dataUrl;
            });
          }

          const textX = x + qrPad + qrDim + Math.round(cellH * 0.08);
          const maxTextW = x + cellW - textX - qrPad;

          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillStyle = '#475569';
          ctx.font = `600 ${Math.round(cellH * 0.055)}px monospace`;
          ctx.fillText(s.kindLabel.toUpperCase(), textX, y + qrPad + 4, maxTextW);

          ctx.fillStyle = '#0F172A';
          ctx.font = `700 ${Math.round(cellH * 0.11)}px monospace`;
          ctx.fillText(s.code, textX, y + qrPad + Math.round(cellH * 0.11), maxTextW);

          ctx.font = `600 ${Math.round(cellH * 0.075)}px sans-serif`;
          ctx.fillText(s.title.slice(0, 34), textX, y + qrPad + Math.round(cellH * 0.28), maxTextW);

          if (s.subtitle) {
            ctx.fillStyle = '#475569';
            ctx.font = `400 ${Math.round(cellH * 0.06)}px sans-serif`;
            ctx.fillText(s.subtitle.slice(0, 38), textX, y + qrPad + Math.round(cellH * 0.43), maxTextW);
          }

          if (s.metaLine) {
            ctx.fillStyle = '#64748B';
            ctx.font = `500 ${Math.round(cellH * 0.055)}px sans-serif`;
            ctx.fillText(s.metaLine.slice(0, 38), textX, y + cellH - qrPad - Math.round(cellH * 0.08), maxTextW);
          }
        }
      }

      const link = document.createElement('a');
      link.download =
        stickers.length === 1
          ? `${stickers[0].code.toLowerCase()}-qr-sticker.png`
          : `racktag-sticker-sheet-${stickers.length}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      id="racktag-print-portal"
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Print Sticker Sheet"
    >
      <div className="print-dialog-shell w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl bg-slate-100 border border-slate-300 shadow-2xl overflow-hidden">
        {/* Screen-only toolbar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-white border-b border-slate-200 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Print Preview ({job.stickers.length} sticker{job.stickers.length === 1 ? '' : 's'})
            </h2>
            <p className="text-xs text-slate-500">
              {embedded
                ? 'Embedded preview panes often block browser print popups—use Download PNG or open on your self-hosted URL.'
                : 'Ready to print directly or download as a high-res PNG sheet.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading || downloading}
              onClick={() => void handleDownloadSheetPng()}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              Download PNG
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={handlePrintNow}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              Print Now
            </button>
            <button
              type="button"
              onClick={onFinished}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              aria-label="Close print preview"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {printAttempted && embedded && (
          <div className="no-print px-5 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-800">
            If your browser print dialog did not open, this preview iframe is blocking <span className="font-mono">window.print()</span>. Tap <strong>Download PNG</strong> to print right away, or open RackTag directly in its own browser tab / Unraid URL.
          </div>
        )}

        {/* Scrollable white sticker sheet preview (also the exact printable content) */}
        <div className="print-sheet-scroll flex-1 overflow-y-auto p-4 sm:p-8 flex justify-center">
          <div className="print-sheet-paper bg-white rounded-xl shadow-sm border border-slate-200 p-4 sm:p-6 w-fit max-w-full">
            {loading ? (
              <div className="flex items-center gap-2 text-sm text-slate-500 py-10 px-6">
                <Loader2 className="w-4 h-4 animate-spin" />
                Rendering crisp QR codes...
              </div>
            ) : (
              <div
                className={
                  job.stickers.length === 1
                    ? 'sticker-single-wrap grid grid-cols-1 justify-items-center'
                    : `print-sticker-grid ${colsClass} grid gap-3 ${screenColsClass}`
                }
              >
                {job.stickers.map((s) => (
                  <div
                    key={s.key}
                    className="sticker-card bg-white border border-dashed border-slate-500 rounded-lg"
                    style={getPhysicalSizeStyle(s.minimal)}
                  >
                    {s.minimal ? (
                      <div className="flex flex-col items-center">
                        <div className="w-full aspect-square bg-white rounded flex items-center justify-center">
                          {qrMap[s.key] ? (
                            <img
                              src={qrMap[s.key]}
                              alt={`QR for ${s.code}`}
                              className="w-full h-full object-contain"
                            />
                          ) : null}
                        </div>
                        <div
                          className={`w-full text-center font-mono font-bold text-black tracking-wide leading-tight break-words tabular-nums pt-0.5 ${
                            job.size === '2x1' ? 'text-[10px]' : job.size === '3x2' ? 'text-sm' : 'text-[11px]'
                          }`}
                        >
                          {s.code}
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2.5 h-full">
                        <div
                          className={`${qrSizeClass} shrink-0 bg-white border border-slate-200 rounded p-0.5 flex items-center justify-center`}
                        >
                          {qrMap[s.key] ? (
                            <img
                              src={qrMap[s.key]}
                              alt={`QR for ${s.code}`}
                              className="w-full h-full object-contain"
                            />
                          ) : null}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[9px] font-medium text-slate-600 uppercase tracking-wide leading-tight">
                            {s.kindLabel}
                          </div>
                          <div className="font-mono text-sm font-bold text-black truncate tabular-nums leading-tight mt-0.5">
                            {s.code}
                          </div>
                          <div className="text-[11px] font-semibold text-black leading-snug line-clamp-2 mt-0.5">
                            {s.title}
                          </div>
                          {s.subtitle && (
                            <div className="text-[9px] text-slate-700 truncate mt-0.5">
                              {s.subtitle}
                            </div>
                          )}
                          {s.metaLine && (
                            <div className="text-[8px] text-slate-600 truncate mt-0.5">
                              {s.metaLine}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
