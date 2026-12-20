import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Loader2,
  Send,
  Share2,
  Sparkles,
} from 'lucide-react';
import { buildAgentContext } from '../lib/agentExport';
import type { AgentTarget } from '../lib/agentExport';
import {
  buildObsidianIndexPreview,
  downloadObsidianVaultZip,
} from '../lib/obsidianExport';
import type { AiProviderType, HardwareItem, StorageLocation } from '../types/inventory';

type ShareTarget = AgentTarget | 'obsidian';

interface AgentShareViewProps {
  items: HardwareItem[];
  locations: StorageLocation[];
  aiProvider?: AiProviderType;
  onOpenSettings?: () => void;
}

const PRESET_PROMPTS = [
  'What can I build right now with my spare hardware and my Unraid + Proxmox cluster?',
  'Which spare GPUs, NICs, or drives should go into Proxmox vs Unraid for local AI & media?',
  'Audit my spare cables, SBCs, and storage boxes for a low-power quorum / monitoring node.',
];

export const AgentShareView: React.FC<AgentShareViewProps> = ({
  items,
  locations,
  aiProvider = 'gemini',
  onOpenSettings,
}) => {
  const [target, setTarget] = useState<ShareTarget>('hermes');
  const [includeInstalled, setIncludeInstalled] = useState(true);
  const [includeStored, setIncludeStored] = useState(true);
  const [includeOtherStatuses, setIncludeOtherStatuses] = useState(false);
  const [includeLocations, setIncludeLocations] = useState(true);
  const [focusPrompt, setFocusPrompt] = useState(PRESET_PROMPTS[0]);
  const [copied, setCopied] = useState(false);
  const [zipping, setZipping] = useState(false);

  const [advising, setAdvising] = useState(false);
  const [advice, setAdvice] = useState<string>('');
  const [adviceError, setAdviceError] = useState<string | null>(null);

  const exportOptions = useMemo(
    () => ({
      includeInstalled,
      includeStored,
      includeOtherStatuses,
      includeLocations,
      focusPrompt,
    }),
    [includeInstalled, includeStored, includeOtherStatuses, includeLocations, focusPrompt]
  );

  const exported = useMemo(() => {
    if (target === 'obsidian') {
      return buildObsidianIndexPreview(items, locations, exportOptions);
    }
    return buildAgentContext(target, items, locations, exportOptions);
  }, [target, items, locations, exportOptions]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exported.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback textarea copy
      const el = document.createElement('textarea');
      el.value = exported.content;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([exported.content], { type: exported.mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = exported.filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleNativeShare = async () => {
    if (!navigator.share) {
      await handleCopy();
      return;
    }
    try {
      const file = new File([exported.content], exported.filename, { type: exported.mimeType });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          title: `RackTag Inventory for ${target.toUpperCase()}`,
          text: focusPrompt,
          files: [file],
        });
      } else {
        await navigator.share({
          title: `RackTag Inventory for ${target.toUpperCase()}`,
          text: exported.content,
        });
      }
    } catch {
      // User cancelled share sheet
    }
  };

  const handleAskAdvisor = async () => {
    setAdvising(true);
    setAdviceError(null);
    try {
      const contextDoc = buildAgentContext('hermes', items, locations, {
        includeInstalled,
        includeStored,
        includeOtherStatuses,
        includeLocations,
        focusPrompt,
      });
      const response = await fetch('/api/ai/advise', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inventorySummary: contextDoc.content,
          question: focusPrompt,
        }),
      });
      const data = (await response.json()) as { advice?: string; error?: string };
      if (!response.ok || !data.advice) {
        throw new Error(data.error || 'Advisor could not generate suggestions right now.');
      }
      setAdvice(data.advice);
    } catch (err) {
      setAdviceError(err instanceof Error ? err.message : 'Advisor request failed.');
    } finally {
      setAdvising(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Hermes / Radako Context Builder */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Share with Hermes or Radako</h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Generate a clean hardware manifest with box locations and Unraid / Proxmox installations.
            </p>
          </div>
        </div>

        {/* Target Segmented Selector */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 p-1 bg-slate-100 rounded-xl">
          {(
            [
              ['hermes', 'Hermes'],
              ['radako', 'Radako'],
              ['obsidian', 'Obsidian (.zip)'],
              ['csv', 'CSV Sheet'],
              ['json', 'JSON Backup'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setTarget(val)}
              className={`min-h-[40px] px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                target === val
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Filters & Prompt */}
        <div className="space-y-3">
          <div className="flex flex-wrap gap-4 text-xs text-slate-700">
            <label className="inline-flex items-center gap-2 cursor-pointer min-h-[36px]">
              <input
                type="checkbox"
                checked={includeStored}
                onChange={(e) => setIncludeStored(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              Spare / In Storage
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer min-h-[36px]">
              <input
                type="checkbox"
                checked={includeInstalled}
                onChange={(e) => setIncludeInstalled(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              Installed in Machines
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer min-h-[36px]">
              <input
                type="checkbox"
                checked={includeLocations}
                onChange={(e) => setIncludeLocations(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              Boxes & Rack Details
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer min-h-[36px]">
              <input
                type="checkbox"
                checked={includeOtherStatuses}
                onChange={(e) => setIncludeOtherStatuses(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              Loaned / Needs Repair
            </label>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Question or Project Goal for Hermes / Radako
            </label>
            <textarea
              rows={2}
              value={focusPrompt}
              onChange={(e) => setFocusPrompt(e.target.value)}
              className="w-full p-3 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {PRESET_PROMPTS.map((preset, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setFocusPrompt(preset)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] text-slate-700 text-left transition-colors"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Action Bar */}
        <div className="flex flex-wrap items-center gap-2.5">
          {target === 'obsidian' ? (
            <button
              type="button"
              disabled={zipping}
              onClick={async () => {
                setZipping(true);
                try {
                  await downloadObsidianVaultZip(items, locations, exportOptions);
                } finally {
                  setZipping(false);
                }
              }}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-60 transition-colors"
            >
              {zipping ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {zipping ? 'Packing Vault...' : 'Download Obsidian Vault (.zip)'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied to Clipboard' : 'Copy to Clipboard'}
            </button>
          )}

          {target === 'obsidian' && (
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-slate-600" />}
              {copied ? 'Copied Index' : 'Copy _Index.md'}
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleNativeShare()}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors"
          >
            <Share2 className="w-4 h-4 text-blue-600" />
            Share Sheet
          </button>

          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors"
          >
            <Download className="w-4 h-4 text-slate-600" />
            Download {exported.filename.split('.').pop()?.toUpperCase()}
          </button>
        </div>

        {/* Live Payload Preview */}
        <div>
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
            <span className="font-mono">{exported.filename}</span>
            <span className="tabular-nums">{exported.content.length.toLocaleString()} chars</span>
          </div>
          <pre className="w-full max-h-80 overflow-auto rounded-xl border border-slate-200 bg-slate-950 text-slate-100 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">
            {exported.content}
          </pre>
        </div>
      </div>

      {/* Right: Built-in Project Advisor */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Instant Build & Homelab Advisor</h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Preview project ideas right here using your tracked inventory before sending to Hermes or Radako.
          </p>
        </div>

        <button
          type="button"
          disabled={advising || aiProvider === 'off' || (items.length === 0 && locations.length === 0)}
          onClick={() => void handleAskAdvisor()}
          className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors"
        >
          {advising ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Sparkles className="w-4 h-4" />
          )}
          {advising ? 'Analyzing Your Hardware...' : 'Generate Build Suggestions'}
        </button>

        {aiProvider === 'off' && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 flex items-center justify-between gap-2">
            <span>AI advisor is turned off. Hermes &amp; Radako exports still work offline.</span>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="font-semibold text-blue-600 hover:underline whitespace-nowrap"
              >
                Settings
              </button>
            )}
          </div>
        )}

        {adviceError && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-700">
            {adviceError}
          </div>
        )}

        {advice ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 max-h-[520px] overflow-y-auto text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
            {advice}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 space-y-2">
            <Send className="w-5 h-5 mx-auto text-slate-400" />
            <p>
              Click &quot;Generate Build Suggestions&quot; to get tailored Unraid, Proxmox cluster, and spare-parts project ideas based on your tracked inventory.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
