import { AlertTriangle, Archive, Trash2, X } from 'lucide-react';
import { DuplicateMatch } from '../types/book';

interface DuplicateWarningModalProps {
  open: boolean;
  fileName: string;
  targetAssetName: string;
  matches: DuplicateMatch[];
  onProceed: () => void;
  onCancel: () => void;
}

export function DuplicateWarningModal({
  open,
  fileName,
  targetAssetName,
  matches,
  onProceed,
  onCancel,
}: DuplicateWarningModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#141715]/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg bg-white border border-[#DFD8CA] rounded-xl shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#ECE6DA] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-[#A67C2E]" />
            <h3 className="font-editorial text-lg font-semibold text-[#1F2421]">
              Duplicate Artwork Detected
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="p-1.5 text-[#616763] hover:text-[#1F2421] rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-sm text-[#3F4541] leading-relaxed">
            The file <span className="font-mono text-xs bg-[#F3EFE6] px-1.5 py-0.5 rounded">{fileName}</span>{' '}
            is identical to artwork already uploaded for another illustration. Do you still want to attach it to{' '}
            <span className="font-semibold text-[#1B3B2B]">{targetAssetName}</span>?
          </p>

          <div className="bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg p-3.5 space-y-2">
            <p className="text-xs font-semibold text-[#616763]">Already assigned to</p>
            <ul className="space-y-1.5 text-sm text-[#1F2421]">
              {matches.map((m) => (
                <li key={m.assetId} className="flex items-center justify-between gap-2">
                  <span className="font-medium">{m.assetName}</span>
                  <span className="text-xs text-[#616763] font-mono tabular-nums">
                    Page {String(m.pageNumber).padStart(2, '0')} · {m.pageTitle}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="px-6 py-4 bg-[#FAF8F4] border-t border-[#ECE6DA] flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium text-[#3F4541] hover:bg-[#EAE3D4] rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onProceed}
            className="px-4 py-2 text-sm font-medium text-white bg-[#1B3B2B] hover:bg-[#142D20] rounded-lg transition-colors"
          >
            Upload Anyway
          </button>
        </div>
      </div>
    </div>
  );
}

interface ReplaceVersionModalProps {
  open: boolean;
  assetName: string;
  newFileName: string;
  onAddAsOption: () => void;
  onArchiveAndReplace: () => void;
  onDiscardAndReplace: () => void;
  onCancel: () => void;
}

export function ReplaceVersionModal({
  open,
  assetName,
  newFileName,
  onAddAsOption,
  onArchiveAndReplace,
  onDiscardAndReplace,
  onCancel,
}: ReplaceVersionModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#141715]/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-xl bg-white border border-[#DFD8CA] rounded-xl shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#ECE6DA] flex items-center justify-between">
          <h3 className="font-editorial text-lg font-semibold text-[#1F2421]">
            Add or Replace Illustration Artwork
          </h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="p-1.5 text-[#616763] hover:text-[#1F2421] rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-3">
          <p className="text-sm text-[#3F4541] leading-relaxed">
            <span className="font-semibold text-[#1B3B2B]">{assetName}</span> already has a primary image. Choose how to save{' '}
            <span className="font-mono text-xs bg-[#F3EFE6] px-1.5 py-0.5 rounded">{newFileName}</span>:
          </p>
        </div>

        <div className="px-6 py-4 bg-[#FAF8F4] border-t border-[#ECE6DA] flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-2 text-xs font-medium text-[#3F4541] hover:bg-[#EAE3D4] rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onDiscardAndReplace}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#9B2C2C] bg-[#FDF2F2] hover:bg-[#FBE4E4] border border-[#F3C6C6] rounded-lg transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Discard Previous
          </button>
          <button
            type="button"
            onClick={onAddAsOption}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1B3B2B] bg-white hover:bg-[#F3EFE6] border border-[#DFD8CA] rounded-lg transition-colors"
          >
            Add as Option
          </button>
          <button
            type="button"
            onClick={onArchiveAndReplace}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1B3B2B] hover:bg-[#142D20] rounded-lg transition-colors"
          >
            <Archive className="w-3.5 h-3.5" />
            Keep Previous as Option &amp; Set Primary
          </button>
        </div>
      </div>
    </div>
  );
}

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel,
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#141715]/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md bg-white border border-[#DFD8CA] rounded-xl shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#ECE6DA] flex items-center justify-between">
          <h3 className="font-editorial text-lg font-semibold text-[#1F2421]">{title}</h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="p-1.5 text-[#616763] hover:text-[#1F2421] rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6">
          <p className="text-sm text-[#3F4541] leading-relaxed">{message}</p>
        </div>
        <div className="px-6 py-4 bg-[#FAF8F4] border-t border-[#ECE6DA] flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium text-[#3F4541] hover:bg-[#EAE3D4] rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors ${
              destructive
                ? 'bg-[#9B2C2C] hover:bg-[#7F2323]'
                : 'bg-[#1B3B2B] hover:bg-[#142D20]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
