import React from 'react';
import { AlertTriangle } from 'lucide-react';

interface DuplicateTagDialogProps {
  isOpen: boolean;
  code: string;
  conflictKind: 'item' | 'location';
  conflictName: string;
  suggestedCode: string;
  onUseSuggested: () => void;
  onEdit: () => void;
  onSaveAnyway: () => void;
}

export const DuplicateTagDialog: React.FC<DuplicateTagDialogProps> = ({
  isOpen,
  code,
  conflictKind,
  conflictName,
  suggestedCode,
  onUseSuggested,
  onEdit,
  onSaveAnyway,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="duplicate-tag-title"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5 text-amber-600" />
          </div>
          <div className="min-w-0">
            <h3 id="duplicate-tag-title" className="text-base font-semibold text-slate-900">
              Tag already taken
            </h3>
            <p className="text-sm text-slate-600 mt-1 leading-snug">
              <span className="font-mono font-semibold text-slate-900">{code}</span> is already used by the {conflictKind === 'item' ? 'hardware item' : 'location'}{' '}
              <span className="font-medium text-slate-900">{conflictName}</span>.
            </p>
          </div>
        </div>

        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={onUseSuggested}
            className="w-full min-h-[44px] px-4 rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 transition-colors"
          >
            Use {suggestedCode} instead
          </button>
          <button
            type="button"
            onClick={onEdit}
            className="w-full min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors"
          >
            Go back &amp; edit tag
          </button>
          <button
            type="button"
            onClick={onSaveAnyway}
            className="w-full min-h-[38px] px-4 rounded-xl text-xs font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors"
          >
            Save duplicate tag anyway
          </button>
        </div>
      </div>
    </div>
  );
};
