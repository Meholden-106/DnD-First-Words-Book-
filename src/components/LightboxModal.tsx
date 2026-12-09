import { Download, ExternalLink, X } from 'lucide-react';
import { useEffect } from 'react';
import { formatBytes, triggerBlobDownload } from '../lib/imageUtils';
import { getImageFile } from '../lib/storageDb';
import { ImageMetadata } from '../types/book';
import { StoredImage } from './StoredImage';

export interface LightboxItem {
  title: string;
  subtitle?: string;
  image: ImageMetadata;
  exportName?: string;
  onNavigateToPage?: () => void;
}

interface LightboxModalProps {
  item: LightboxItem | null;
  onClose: () => void;
}

export function LightboxModal({ item, onClose }: LightboxModalProps) {
  useEffect(() => {
    if (!item) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [item, onClose]);

  if (!item) return null;

  const handleDownload = async () => {
    const blob = await getImageFile(item.image.fileId, item.image.githubPath);
    if (!blob) return;
    triggerBlobDownload(blob, item.exportName || item.image.fileName);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#141715]/85 backdrop-blur-xs flex items-center justify-center p-4 md:p-8"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Artwork preview: ${item.title}`}
    >
      <div
        className="relative w-full max-w-5xl max-h-[92vh] bg-[#FAF8F4] border border-[#DFD8CA] rounded-xl overflow-hidden flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#E6E0D4] bg-white">
          <div className="min-w-0">
            <h3 className="font-editorial text-lg font-semibold text-[#1B3B2B] truncate">
              {item.title}
            </h3>
            {item.subtitle && (
              <p className="text-xs text-[#616763] mt-0.5 truncate">{item.subtitle}</p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {item.onNavigateToPage && (
              <button
                type="button"
                onClick={() => {
                  item.onNavigateToPage?.();
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1F2421] bg-[#F3EFE6] hover:bg-[#EAE3D4] rounded-lg transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Page
              </button>
            )}
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#1B3B2B] hover:bg-[#142D20] rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download Original
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="p-2 text-[#616763] hover:text-[#1F2421] hover:bg-[#F3EFE6] rounded-lg transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 bg-[#EFEAE0] flex items-center justify-center p-4 md:p-6 overflow-auto">
          <div className="max-w-full max-h-[68vh] flex items-center justify-center">
            <StoredImage
              fileId={item.image.fileId}
              alt={item.title}
              className="max-w-full max-h-[68vh] w-auto h-auto object-contain rounded-lg shadow-sm"
            />
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[#E6E0D4] bg-white flex flex-wrap items-center justify-between gap-3 text-xs text-[#616763]">
          <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
            <span>{item.image.fileName}</span>
            <span aria-hidden="true">·</span>
            <span>
              {item.image.width > 0 && item.image.height > 0
                ? `${item.image.width} × ${item.image.height} px`
                : 'Original resolution'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatBytes(item.image.fileSize)}</span>
          </div>
          <span>Uploaded {new Date(item.image.uploadedAt).toLocaleString()}</span>
        </div>
      </div>
    </div>
  );
}
