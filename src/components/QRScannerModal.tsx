import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, ImageUp, QrCode, X } from 'lucide-react';
import { parseQrPayload } from '../lib/qr';
import type { ParsedScanTarget } from '../lib/qr';

interface QRScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScanResolved: (target: ParsedScanTarget) => void;
}

export const QRScannerModal: React.FC<QRScannerModalProps> = ({
  isOpen,
  onClose,
  onScanResolved,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [statusMessage, setStatusMessage] = useState('Point your camera at a hardware or storage box QR sticker.');

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setCameraError(null);
    setStatusMessage('Point your camera at a hardware or storage box QR sticker.');

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Live camera streaming is not available in this browser. Upload a QR photo or enter a code below.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          scanLoop();
        }
      } catch {
        if (!cancelled) {
          setCameraError('Camera access was blocked or unavailable. You can still upload a photo of a QR sticker below.');
        }
      }
    }

    function scanLoop() {
      if (cancelled) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imgData.data, imgData.width, imgData.height, {
            inversionAttempts: 'dontInvert',
          });
          if (code?.data) {
            const parsed = parseQrPayload(code.data);
            if (parsed) {
              stopCamera();
              onScanResolved(parsed);
              return;
            }
            setStatusMessage(`Detected QR ("${code.data.slice(0, 40)}"), waiting for a RackTag sticker...`);
          }
        }
      }
      rafRef.current = requestAnimationFrame(scanLoop);
    }

    void startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, onScanResolved]);

  function stopCamera() {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imgData.data, imgData.width, imgData.height);
      if (decoded?.data) {
        const parsed = parseQrPayload(decoded.data);
        if (parsed) {
          stopCamera();
          onScanResolved(parsed);
          return;
        }
        setCameraError(`QR decoded ("${decoded.data.slice(0, 40)}"), but it is not a RackTag sticker.`);
      } else {
        setCameraError('Could not detect a QR code in that photo. Try moving closer with even lighting.');
      }
    };
    img.src = url;
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseQrPayload(manualInput);
    if (parsed) {
      stopCamera();
      onScanResolved(parsed);
    } else {
      setCameraError('Enter a valid RackTag payload (e.g. racktag:item:hw_123 or a scanned sticker URL).');
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm sm:p-4">
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <QrCode className="w-5 h-5 text-blue-600" />
            <h2 className="text-base font-semibold text-slate-900">Scan QR Sticker</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
            aria-label="Close scanner"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative aspect-[4/3] w-full rounded-2xl bg-slate-950 overflow-hidden flex items-center justify-center">
            {!cameraError ? (
              <>
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-48 h-48 border-2 border-white/80 rounded-2xl shadow-[0_0_0_9999px_rgba(15,23,42,0.38)]" />
                </div>
              </>
            ) : (
              <div className="p-6 text-center text-slate-300 space-y-2">
                <Camera className="w-8 h-8 mx-auto text-slate-400" />
                <p className="text-sm leading-relaxed">{cameraError}</p>
              </div>
            )}
            <canvas ref={canvasRef} className="hidden" />
          </div>

          <p className="text-xs text-slate-600 text-center">{statusMessage}</p>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <label className="flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-sm font-medium text-slate-800 cursor-pointer transition-colors">
              <ImageUp className="w-4 h-4 text-blue-600" />
              Scan from Photo
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoUpload}
                className="hidden"
              />
            </label>
          </div>

          <form onSubmit={handleManualSubmit} className="flex gap-2">
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="Paste QR URL or racktag:loc:..."
              className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            <button
              type="submit"
              className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Open
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
