import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Copy,
  Database,
  Download,
  Globe,
  HardDrive,
  Loader2,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  Sparkles,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react';
import { buildAgentContext } from '../lib/agentExport';
import { getNextAssetTag, getNextLocationCode } from '../lib/inventoryService';
import { downloadObsidianVaultZip } from '../lib/obsidianExport';
import type {
  AiProviderType,
  AppSettings,
  HardwareItem,
  ServerEnvStatus,
  StickerSize,
  StorageLocation,
  StorageStats,
} from '../types/inventory';
import { DEFAULT_APP_SETTINGS } from '../types/inventory';

interface SettingsViewProps {
  settings: AppSettings;
  envStatus: ServerEnvStatus;
  storageStats: StorageStats | null;
  items: HardwareItem[];
  locations: StorageLocation[];
  onSettingsSaved: (
    next: AppSettings,
    env: ServerEnvStatus,
    stats: StorageStats | null
  ) => void;
  onImportJsonFile: (file: File) => Promise<void>;
  onRequestClearData: () => void;
  onLoadStarter: () => Promise<void>;
}

const DOCKER_COMPOSE_SNIPPET = `environment:
  # Optional: Google Gemini vision & build advisor
  - GEMINI_API_KEY=your_gemini_key_here

  # Optional: OpenAI-compatible server (OpenAI, OpenRouter, vLLM, etc.)
  - OPENAI_API_KEY=your_openai_key_here
  # - AI_API_KEY=your_custom_key_here

  # Optional: Default self-hosted Ollama settings
  - OLLAMA_BASE_URL=http://192.168.1.10:11434
  - OLLAMA_VISION_MODEL=qwen2.5vl:7b

  # Optional: Public or LAN URL encoded into QR stickers
  - APP_URL=https://racktag.home.lan`;

const PROVIDER_OPTIONS: Array<{
  id: AiProviderType;
  label: string;
  desc: string;
}> = [
  {
    id: 'off',
    label: 'Off (Manual Only)',
    desc: '100% local, zero external AI calls',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    desc: 'Cloud vision & advisor via server key',
  },
  {
    id: 'ollama',
    label: 'Self-Hosted Ollama',
    desc: 'Local LAN vision model (private)',
  },
  {
    id: 'openai-compat',
    label: 'OpenAI-Compatible',
    desc: 'LM Studio, vLLM, OpenRouter, OpenAI',
  },
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  envStatus,
  storageStats,
  items,
  locations,
  onSettingsSaved,
  onImportJsonFile,
  onRequestClearData,
  onLoadStarter,
}) => {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [saveFlash, setSaveFlash] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);

  const [testingAi, setTestingAi] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const [snippetCopied, setSnippetCopied] = useState(false);
  const [loadingStarter, setLoadingStarter] = useState(false);
  const [exportingObsidian, setExportingObsidian] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const isDirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(settings),
    [draft, settings]
  );

  const updateField = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setSaveFlash(false);
    setSaveError(null);
    if (
      key === 'aiProvider' ||
      key === 'geminiModel' ||
      key === 'ollamaBaseUrl' ||
      key === 'ollamaVisionModel' ||
      key === 'openaiBaseUrl' ||
      key === 'openaiModel'
    ) {
      setTestResult(null);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    setSaveFlash(false);
    try {
      const resp = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const data = (await resp.json()) as {
        settings?: AppSettings;
        envStatus?: ServerEnvStatus;
        storageStats?: StorageStats;
        error?: string;
      };
      if (!resp.ok || !data.settings) {
        throw new Error(data.error || 'Could not save settings.');
      }
      setDraft(data.settings);
      onSettingsSaved(
        data.settings,
        data.envStatus ?? envStatus,
        data.storageStats ?? storageStats
      );
      setSaveFlash(true);
      setTimeout(() => setSaveFlash(false), 3000);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    setDraft({
      ...DEFAULT_APP_SETTINGS,
      qrBaseUrl: draft.qrBaseUrl,
    });
    setSaveFlash(false);
    setTestResult(null);
  };

  const handleFetchOllamaModels = async () => {
    setFetchingModels(true);
    setModelsError(null);
    try {
      const resp = await fetch('/api/settings/ollama-models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: draft.ollamaBaseUrl }),
      });
      const data = (await resp.json()) as { models?: string[]; error?: string };
      if (!resp.ok || !Array.isArray(data.models)) {
        throw new Error(data.error || 'Could not list Ollama models.');
      }
      setOllamaModels(data.models);
      if (data.models.length === 0) {
        setModelsError('Connected, but no models are pulled yet on this Ollama server.');
      }
    } catch (err) {
      setModelsError(err instanceof Error ? err.message : 'Failed to reach Ollama.');
    } finally {
      setFetchingModels(false);
    }
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    setTestResult(null);
    try {
      const resp = await fetch('/api/settings/test-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const data = (await resp.json()) as { ok?: boolean; message?: string; error?: string };
      if (!resp.ok || !data.ok) {
        setTestResult({ ok: false, text: data.error || 'Connection test failed.' });
      } else {
        setTestResult({ ok: true, text: data.message || 'Connection verified.' });
      }
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTestingAi(false);
    }
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(DOCKER_COMPOSE_SNIPPET);
    } catch {
      const el = document.createElement('textarea');
      el.value = DOCKER_COMPOSE_SNIPPET;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setSnippetCopied(true);
    setTimeout(() => setSnippetCopied(false), 2000);
  };

  const handleExport = (target: 'json' | 'csv') => {
    const exported = buildAgentContext(target, items, locations, {
      includeInstalled: true,
      includeStored: true,
      includeOtherStatuses: true,
      includeLocations: true,
      focusPrompt: '',
    });
    const blob = new Blob([exported.content], { type: exported.mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = exported.filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleUseCurrentOrigin = () => {
    if (typeof window !== 'undefined' && window.location.origin) {
      updateField('qrBaseUrl', window.location.origin);
    }
  };

  const nextHwPreview = useMemo(
    () => getNextAssetTag(items, draft.assetTagPrefix),
    [items, draft.assetTagPrefix]
  );
  const nextBoxPreview = useMemo(
    () => getNextLocationCode(locations, 'box', draft.boxCodePrefix),
    [locations, draft.boxCodePrefix]
  );
  const nextRigPreview = useMemo(
    () => getNextLocationCode(locations, 'machine', draft.rigCodePrefix),
    [locations, draft.rigCodePrefix]
  );

  const openAiKeyConfigured = envStatus.openaiKeySet || envStatus.aiKeySet;

  return (
    <div className="space-y-6 pb-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 tracking-tight">Settings</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Configure AI hardware recognition, self-hosted QR links, tagging prefixes, and local backups. Changes save to your server and sync across all devices.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : saveFlash ? (
              <Check className="w-4 h-4" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            {saveFlash ? 'Saved' : isDirty ? 'Save Changes' : 'Save Settings'}
          </button>
        </div>
      </div>

      {saveError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {saveError}
        </div>
      )}

      {saveFlash && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          Settings saved to server and synced to this browser.
        </div>
      )}

      {/* 1. AI Image Recognition & Build Advisor */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200/70 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-blue-600" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                AI Image Recognition &amp; Build Advisor
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Pick how RackTag identifies snapped hardware photos and generates build ideas. API keys stay strictly inside server environment variables.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={testingAi}
            onClick={() => void handleTestAi()}
            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {testingAi ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <PlugZap className="w-3.5 h-3.5 text-blue-600" />
            )}
            Test Connection
          </button>
        </div>

        {/* 4-Way Provider Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {PROVIDER_OPTIONS.map((option) => {
            const active = draft.aiProvider === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => updateField('aiProvider', option.id)}
                className={`rounded-xl border p-3.5 text-left transition-colors ${
                  active
                    ? 'border-blue-600 bg-blue-50/50 ring-2 ring-blue-600/15'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="text-sm font-semibold text-slate-900">{option.label}</div>
                <div className="text-xs text-slate-500 mt-0.5 leading-snug">{option.desc}</div>
              </button>
            );
          })}
        </div>

        {/* Provider-Specific Fields */}
        {draft.aiProvider === 'off' && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 leading-relaxed">
            Inventory tracking, photo uploads, QR stickers, scanning, CSV/JSON imports, and Hermes/Radako exports all work 100% locally without calling any AI endpoint.
          </div>
        )}

        {draft.aiProvider === 'gemini' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Gemini Model Name
              </label>
              <input
                type="text"
                value={draft.geminiModel}
                onChange={(e) => updateField('geminiModel', e.target.value)}
                placeholder="gemini-4-hydrogen"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <div className="flex flex-col justify-end">
              <div className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-2 text-xs">
                <span className="font-mono text-slate-700">GEMINI_API_KEY</span>
                <span
                  className={`font-semibold ${
                    envStatus.geminiKeySet ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {envStatus.geminiKeySet ? 'Configured on server' : 'Not set in container env'}
                </span>
              </div>
            </div>
          </div>
        )}

        {draft.aiProvider === 'ollama' && (
          <div className="space-y-4 pt-1">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
              <div className="md:col-span-8">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ollama Server URL
                </label>
                <input
                  type="url"
                  value={draft.ollamaBaseUrl}
                  onChange={(e) => updateField('ollamaBaseUrl', e.target.value)}
                  placeholder="http://192.168.1.10:11434"
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Use your Unraid/LAN IP (or <span className="font-mono">http://host.docker.internal:11434</span> if Ollama runs on the same host).
                </p>
              </div>
              <div className="md:col-span-4 flex items-start md:items-end md:pb-5">
                <button
                  type="button"
                  disabled={fetchingModels}
                  onClick={() => void handleFetchOllamaModels()}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-xl bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-60 transition-colors"
                >
                  {fetchingModels ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                  Fetch Installed Models
                </button>
              </div>
            </div>

            {modelsError && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                {modelsError}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Vision Model (for photo ID)
                </label>
                <input
                  type="text"
                  list="ollama-models-list"
                  value={draft.ollamaVisionModel}
                  onChange={(e) => updateField('ollamaVisionModel', e.target.value)}
                  placeholder="qwen2.5vl:7b, llama3.2-vision, gemma3:12b"
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
                {ollamaModels.length > 0 && (
                  <select
                    value={ollamaModels.includes(draft.ollamaVisionModel) ? draft.ollamaVisionModel : ''}
                    onChange={(e) => {
                      if (e.target.value) updateField('ollamaVisionModel', e.target.value);
                    }}
                    className="mt-1.5 w-full min-h-[38px] px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono text-slate-800"
                    aria-label="Pick discovered Ollama vision model"
                  >
                    <option value="">Choose from {ollamaModels.length} discovered models…</option>
                    {ollamaModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Advisor / Text Model (optional)
                </label>
                <input
                  type="text"
                  list="ollama-models-list"
                  value={draft.ollamaTextModel}
                  onChange={(e) => updateField('ollamaTextModel', e.target.value)}
                  placeholder="Leave blank to reuse vision model"
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
                {ollamaModels.length > 0 && (
                  <select
                    value={ollamaModels.includes(draft.ollamaTextModel) ? draft.ollamaTextModel : ''}
                    onChange={(e) => updateField('ollamaTextModel', e.target.value)}
                    className="mt-1.5 w-full min-h-[38px] px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono text-slate-800"
                    aria-label="Pick discovered Ollama text model"
                  >
                    <option value="">Same as vision model</option>
                    {ollamaModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <datalist id="ollama-models-list">
                {ollamaModels.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>
          </div>
        )}

        {draft.aiProvider === 'openai-compat' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Base URL (include <span className="font-mono">/v1</span>)
              </label>
              <input
                type="url"
                value={draft.openaiBaseUrl}
                onChange={(e) => updateField('openaiBaseUrl', e.target.value)}
                placeholder="https://api.openai.com/v1 or http://192.168.1.20:1234/v1"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Model Name
              </label>
              <input
                type="text"
                value={draft.openaiModel}
                onChange={(e) => updateField('openaiModel', e.target.value)}
                placeholder="gpt-4o-mini"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div className="md:col-span-3">
              <div className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-mono text-slate-700">OPENAI_API_KEY / AI_API_KEY</span>
                <span
                  className={`font-semibold ${
                    openAiKeyConfigured ? 'text-emerald-700' : 'text-slate-600'
                  }`}
                >
                  {openAiKeyConfigured
                    ? 'Configured on server'
                    : 'Not set (fine for local LM Studio / vLLM / llama.cpp)'}
                </span>
              </div>
            </div>
          </div>
        )}

        {draft.aiProvider !== 'off' && (
          <label className="flex items-start gap-3 pt-2 border-t border-slate-100 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.autoIdentifyPhotos}
              onChange={(e) => updateField('autoIdentifyPhotos', e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span>
              <span className="block text-sm font-medium text-slate-800">
                Auto-identify hardware right after taking a photo
              </span>
              <span className="block text-xs text-slate-500">
                Turn off if you prefer saving photos first and tapping &quot;Identify with AI&quot; manually.
              </span>
            </span>
          </label>
        )}

        {testResult && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              testResult.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            {testResult.text}
          </div>
        )}
      </section>

      {/* 2. Self-Hosted QR Host & Sticker Defaults */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
            <Globe className="w-5 h-5 text-slate-700" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Self-Hosted QR Links &amp; Sticker Defaults
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Set the address your phone should open when scanning a sticker printed from your desktop. Synced across every device.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-6">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              QR Sticker Host URL
            </label>
            <div className="flex gap-2">
              <input
                type="url"
                value={draft.qrBaseUrl}
                onChange={(e) => updateField('qrBaseUrl', e.target.value)}
                placeholder="https://racktag.home.lan or http://192.168.1.50:3000"
                className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-slate-200 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
              <button
                type="button"
                onClick={handleUseCurrentOrigin}
                className="min-h-[42px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                Use Current
              </button>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Leave blank to use whatever address the browser is currently on. Use HTTPS (e.g. reverse proxy or Tailscale) for direct mobile camera scanning.
            </p>
          </div>

          <div className="lg:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Default Sticker Style
            </label>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => updateField('defaultStickerMinimal', true)}
                className={`min-h-[34px] rounded-lg text-xs font-medium transition-colors ${
                  draft.defaultStickerMinimal
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Code Only
              </button>
              <button
                type="button"
                onClick={() => updateField('defaultStickerMinimal', false)}
                className={`min-h-[34px] rounded-lg text-xs font-medium transition-colors ${
                  !draft.defaultStickerMinimal
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Full Details
              </button>
            </div>
          </div>

          <div className="lg:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Default Sticker Format
            </label>
            <select
              value={draft.defaultStickerSize}
              onChange={(e) =>
                updateField('defaultStickerSize', e.target.value as StickerSize)
              }
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              <option value="sheet">Letter Sheet Grid</option>
              <option value="2x1">Compact 2&quot; × 1&quot;</option>
              <option value="2.25x1.25">Standard 2.25&quot; × 1.25&quot;</option>
              <option value="3x2">Large 3&quot; × 2&quot;</option>
            </select>
          </div>
        </div>
      </section>

      {/* 3. Tagging Prefixes, Sort & Capture Defaults */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
              <Tag className="w-5 h-5 text-slate-700" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Tagging &amp; Inventory Defaults
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Customize auto-increment prefixes for new gear, storage bins, and servers.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Asset Prefix
              </label>
              <input
                type="text"
                maxLength={12}
                value={draft.assetTagPrefix}
                onChange={(e) =>
                  updateField(
                    'assetTagPrefix',
                    e.target.value.toUpperCase().replace(/[^A-Z0-9_-]+/g, '')
                  )
                }
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
              <p className="mt-1 text-[11px] text-slate-500 font-mono">
                Next: {nextHwPreview}
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Box Prefix
              </label>
              <input
                type="text"
                maxLength={12}
                value={draft.boxCodePrefix}
                onChange={(e) =>
                  updateField(
                    'boxCodePrefix',
                    e.target.value.toUpperCase().replace(/[^A-Z0-9_-]+/g, '')
                  )
                }
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
              <p className="mt-1 text-[11px] text-slate-500 font-mono">
                Next: {nextBoxPreview}
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Machine Prefix
              </label>
              <input
                type="text"
                maxLength={12}
                value={draft.rigCodePrefix}
                onChange={(e) =>
                  updateField(
                    'rigCodePrefix',
                    e.target.value.toUpperCase().replace(/[^A-Z0-9_-]+/g, '')
                  )
                }
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
              <p className="mt-1 text-[11px] text-slate-500 font-mono">
                Next: {nextRigPreview}
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Default Inventory Sort
            </label>
            <select
              value={draft.defaultSort}
              onChange={(e) =>
                updateField('defaultSort', e.target.value as AppSettings['defaultSort'])
              }
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              <option value="updated">Recently Updated</option>
              <option value="tag">Asset Tag (Numeric)</option>
              <option value="name">Name (A–Z)</option>
              <option value="quantity">Quantity (High–Low)</option>
            </select>
          </div>

          <label className="flex items-start gap-3 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.warnDuplicateTags}
              onChange={(e) => updateField('warnDuplicateTags', e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span>
              <span className="block text-sm font-medium text-slate-800">
                Warn when saving duplicate tags
              </span>
              <span className="block text-xs text-slate-500">
                Non-blocking popup reminding you if a code like HW-101 already exists.
              </span>
            </span>
          </label>
        </section>

        <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
              <Camera className="w-5 h-5 text-slate-700" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Photo &amp; Rapid Capture Defaults
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Balance photo clarity vs. disk space on your Unraid volume and set your default bench workflow.
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Max Saved Photo Dimension
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  [1024, '1024 px', 'Compact'],
                  [1600, '1600 px', 'Sharp'],
                  [2048, '2048 px', 'Detailed'],
                ] as const
              ).map(([dim, label, hint]) => {
                const active = draft.photoMaxDimension === dim;
                return (
                  <button
                    key={dim}
                    type="button"
                    onClick={() => updateField('photoMaxDimension', dim)}
                    className={`rounded-xl border py-2.5 px-2 text-center transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50/50 text-blue-900 ring-2 ring-blue-600/15'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <div className="font-mono text-xs font-semibold">{label}</div>
                    <div className="text-[11px] text-slate-500">{hint}</div>
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">
              Higher resolution helps read tiny PCB silkscreens and serial stickers during AI recognition.
            </p>
          </div>

          <div className="space-y-3 pt-1">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.defaultContinuousSnap}
                onChange={(e) => updateField('defaultContinuousSnap', e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span>
                <span className="block text-sm font-medium text-slate-800">
                  Start in Continuous Snap Mode
                </span>
                <span className="block text-xs text-slate-500">
                  Keep the capture modal open after saving to catalog an entire tote quickly.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.defaultOpenStickerAfterSave}
                onChange={(e) => updateField('defaultOpenStickerAfterSave', e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span>
                <span className="block text-sm font-medium text-slate-800">
                  Open QR sticker right after saving
                </span>
                <span className="block text-xs text-slate-500">
                  Jump straight to the sticker preview when logging single items.
                </span>
              </span>
            </label>
          </div>
        </section>
      </div>

      {/* 4. Local Storage, Backups & Maintenance */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
            <Database className="w-5 h-5 text-slate-700" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Local Storage &amp; Backups
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Everything lives in plain JSON and JPEG files inside your mounted <span className="font-mono">/data</span> volume.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-[11px] text-slate-500">Hardware Records</div>
            <div className="mt-0.5 font-display text-lg font-bold text-slate-900 tabular-nums">
              {storageStats ? storageStats.itemCount : items.length}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-[11px] text-slate-500">Boxes &amp; Machines</div>
            <div className="mt-0.5 font-display text-lg font-bold text-slate-900 tabular-nums">
              {storageStats ? storageStats.locationCount : locations.length}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-[11px] text-slate-500">Saved Photos</div>
            <div className="mt-0.5 font-display text-lg font-bold text-slate-900 tabular-nums">
              {storageStats ? `${storageStats.photoCount} (${formatBytes(storageStats.photoBytes)})` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-[11px] text-slate-500">Database File</div>
            <div className="mt-0.5 font-display text-lg font-bold text-slate-900 tabular-nums">
              {storageStats ? formatBytes(storageStats.dbBytes) : '—'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => handleExport('json')}
            className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 transition-colors"
          >
            <Download className="w-4 h-4" />
            Export JSON Backup
          </button>

          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 transition-colors"
          >
            <HardDrive className="w-4 h-4 text-slate-600" />
            Export CSV Sheet
          </button>

          <button
            type="button"
            disabled={exportingObsidian}
            onClick={async () => {
              setExportingObsidian(true);
              try {
                await downloadObsidianVaultZip(items, locations, {
                  includeInstalled: true,
                  includeStored: true,
                  includeOtherStatuses: true,
                  includeLocations: true,
                  focusPrompt: '',
                });
              } finally {
                setExportingObsidian(false);
              }
            }}
            className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 disabled:opacity-60 transition-colors"
          >
            {exportingObsidian ? (
              <Loader2 className="w-4 h-4 animate-spin text-slate-600" />
            ) : (
              <Download className="w-4 h-4 text-slate-600" />
            )}
            {exportingObsidian ? 'Packing Vault...' : 'Export Obsidian (.zip)'}
          </button>

          <label className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 cursor-pointer transition-colors">
            <Upload className="w-4 h-4 text-slate-600" />
            Import JSON Backup
            <input
              type="file"
              accept="application/json,.json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void onImportJsonFile(file);
                }
                e.target.value = '';
              }}
              className="hidden"
            />
          </label>

          {items.length === 0 && locations.length === 0 && (
            <button
              type="button"
              disabled={loadingStarter}
              onClick={async () => {
                setLoadingStarter(true);
                try {
                  await onLoadStarter();
                } finally {
                  setLoadingStarter(false);
                }
              }}
              className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 disabled:opacity-60 transition-colors"
            >
              <Server className="w-4 h-4 text-blue-600" />
              {loadingStarter ? 'Loading...' : 'Load Sample Starter'}
            </button>
          )}

          {(items.length > 0 || locations.length > 0) && (
            <button
              type="button"
              onClick={onRequestClearData}
              className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl border border-red-200 bg-red-50 text-red-700 text-xs font-medium hover:bg-red-100 transition-colors sm:ml-auto"
            >
              <Trash2 className="w-4 h-4" />
              Clear All Inventory Data
            </button>
          )}
        </div>
      </section>

      {/* 5. Docker / Unraid Environment Reference */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-slate-700" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Docker / Unraid Environment Variables
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Cloud API keys are never entered or stored in the browser. Add optional keys directly to your container&apos;s <span className="font-mono">docker-compose.yml</span> or Unraid template.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleCopySnippet()}
            className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            {snippetCopied ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {snippetCopied ? 'Copied' : 'Copy Snippet'}
          </button>
        </div>

        <pre className="w-full overflow-x-auto rounded-xl border border-slate-200 bg-slate-950 text-slate-100 p-4 font-mono text-xs leading-relaxed">
          {DOCKER_COMPOSE_SNIPPET}
        </pre>
      </section>

      {/* Bottom Save Bar */}
      <div className="flex items-center justify-between gap-3 pt-2">
        <span className="text-xs text-slate-500">
          {isDirty ? 'You have unsaved changes.' : 'All settings are synced with the server.'}
        </span>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-60 transition-colors"
        >
          {saving ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : saveFlash ? (
            <Check className="w-4 h-4" />
          ) : (
            <Save className="w-4 h-4" />
          )}
          {saveFlash ? 'Settings Saved' : 'Save Settings'}
        </button>
      </div>
    </div>
  );
};
