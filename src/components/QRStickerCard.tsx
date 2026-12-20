import React, { useEffect, useState } from 'react';
import { Check, Download, Printer } from 'lucide-react';
import { renderQrDataUrl } from '../lib/qr';
import type { StickerSize } from '../types/inventory';

export interface PrintableStickerData {
  key: string;
  code: string;
  title: string;
  subtitle: string;
  metaLine: string;
  qrPayload: string;
  kindLabel: string;
  minimal?: boolean;
}

interface QRStickerCardProps {
  code: string;
  title: string;
  subtitle: string;
  metaLine: string;
  qrPayload: string;
  kindLabel: string;
  size?: StickerSize;
  minimal?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
  onPrint?: (data: PrintableStickerData) => void;
  showActions?: boolean;
}

export const QRStickerCard: React.FC<QRStickerCardProps> = ({
  code,
  title,
  subtitle,
  metaLine,
  qrPayload,
  kindLabel,
  size = '2.25x1.25',
  minimal = false,
  selected = false,
  onToggleSelect,
  onPrint,
  showActions = true,
}) => {
  const [qrUrl, setQrUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    renderQrDataUrl(qrPayload, 280)
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => {
        if (active) setQrUrl('');
      });
    return () => {
      active = false;
    };
  }, [qrPayload]);

  const handleDownloadStickerPng = async () => {
    if (!qrUrl) return;
    const canvas = document.createElement('canvas');
    canvas.width = minimal ? 380 : 720;
    canvas.height = minimal ? 430 : 400;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

    const qrImg = new Image();
    qrImg.onload = () => {
      if (minimal) {
        const pad = 26;
        const qrDim = canvas.width - pad * 2;
        ctx.drawImage(qrImg, pad, pad - 4, qrDim, qrDim);

        const maxTextW = canvas.width - 36;
        let fontSize = 44;
        ctx.fillStyle = '#0F172A';
        ctx.font = `700 ${fontSize}px monospace`;
        while (fontSize > 22 && ctx.measureText(code).width > maxTextW) {
          fontSize -= 2;
          ctx.font = `700 ${fontSize}px monospace`;
        }
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(code, canvas.width / 2, canvas.height - 46);
      } else {
        const qrDim = 320;
        ctx.drawImage(qrImg, 36, 40, qrDim, qrDim);

        const textX = 380;
        const maxTextW = canvas.width - textX - 32;

        ctx.fillStyle = '#475569';
        ctx.font = '600 20px monospace';
        ctx.fillText(kindLabel.toUpperCase(), textX, 74);

        ctx.fillStyle = '#0F172A';
        ctx.font = '700 40px monospace';
        ctx.fillText(code, textX, 128);

        ctx.font = '600 28px sans-serif';
        const titleLines = wrapText(ctx, title, maxTextW);
        titleLines.slice(0, 2).forEach((line, idx) => {
          ctx.fillText(line, textX, 184 + idx * 36);
        });

        ctx.fillStyle = '#475569';
        ctx.font = '400 22px sans-serif';
        const subLines = wrapText(ctx, subtitle, maxTextW);
        subLines.slice(0, 2).forEach((line, idx) => {
          ctx.fillText(line, textX, 274 + idx * 30);
        });

        ctx.fillStyle = '#64748B';
        ctx.font = '500 20px sans-serif';
        ctx.fillText(metaLine.slice(0, 36), textX, 352);
      }

      const link = document.createElement('a');
      link.download = `${code.toLowerCase()}-qr-sticker.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    };
    qrImg.src = qrUrl;
  };

  const sizeClasses: Record<StickerSize, string> = {
    '2x1': 'max-w-[280px] p-2.5',
    '2.25x1.25': 'max-w-[340px] p-3',
    '3x2': 'max-w-[400px] p-4',
    sheet: 'w-full p-3',
  };

  const qrSizeClasses: Record<StickerSize, string> = {
    '2x1': 'w-20 h-20',
    '2.25x1.25': 'w-24 h-24',
    '3x2': 'w-28 h-28',
    sheet: 'w-24 h-24',
  };

  const handlePrintClick = () => {
    const stickerData: PrintableStickerData = {
      key: `${code}-${qrPayload}`,
      code,
      title,
      subtitle,
      metaLine,
      qrPayload,
      kindLabel,
      minimal,
    };
    if (onPrint) {
      onPrint(stickerData);
    } else {
      window.print();
    }
  };

  return (
    <div
      className={`sticker-card bg-white border rounded-xl transition-colors ${
        selected ? 'border-blue-600 ring-2 ring-blue-600/15' : 'border-slate-300'
      } ${minimal ? (size === 'sheet' ? 'w-full p-2.5' : 'max-w-[210px] p-2.5') : sizeClasses[size]}`}
    >
      {minimal ? (
        <div className="flex flex-col items-center">
          <div className="w-28 h-28 bg-white rounded-lg p-0.5 flex items-center justify-center">
            {qrUrl ? (
              <img src={qrUrl} alt={`QR sticker for ${code}`} className="w-full h-full object-contain" />
            ) : (
              <div className="w-full h-full bg-slate-100 rounded" />
            )}
          </div>
          <div className="w-full border-t border-slate-200 mt-1 pt-1 text-center font-mono text-sm font-bold text-slate-950 tracking-wide leading-tight break-words tabular-nums">
            {code}
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-3.5">
          <div
            className={`${qrSizeClasses[size]} shrink-0 bg-white border border-slate-200 rounded-lg p-1 flex items-center justify-center`}
          >
            {qrUrl ? (
              <img src={qrUrl} alt={`QR sticker for ${code}`} className="w-full h-full object-contain" />
            ) : (
              <div className="w-full h-full bg-slate-100 rounded" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-slate-500 tracking-wide">
              {kindLabel}
            </div>
            <div className="font-mono text-base font-semibold text-slate-950 truncate tabular-nums">
              {code}
            </div>
            <div className="mt-0.5 text-sm font-semibold text-slate-900 leading-snug line-clamp-2">
              {title}
            </div>
            {subtitle && (
              <div className="mt-0.5 text-xs text-slate-600 truncate">
                {subtitle}
              </div>
            )}
            {metaLine && (
              <div className="mt-1 text-[11px] text-slate-500 truncate">
                {metaLine}
              </div>
            )}
          </div>
        </div>
      )}

      {showActions && (
        <div className="no-print mt-2.5 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1.5">
          {onToggleSelect ? (
            <button
              type="button"
              onClick={onToggleSelect}
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-lg text-xs font-medium transition-colors ${
                selected
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Check className={`w-3.5 h-3.5 ${selected ? 'opacity-100' : 'opacity-40'}`} />
              {selected ? 'Queued' : 'Queue Print'}
            </button>
          ) : (
            <span className="text-[11px] font-mono text-slate-400">
              {minimal ? 'Code only' : 'Full details'}
            </span>
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleDownloadStickerPng()}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              PNG
            </button>
            <button
              type="button"
              onClick={handlePrintClick}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}
