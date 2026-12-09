import { ImageOff, Loader2 } from 'lucide-react';
import { useStoredImageUrl } from '../hooks/useStoredImageUrl';

interface StoredImageProps {
  fileId: string | null | undefined;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export function StoredImage({
  fileId,
  alt,
  className = 'w-full h-full object-cover',
  fallbackLabel = 'Artwork unavailable',
}: StoredImageProps) {
  const { url, loading, error } = useStoredImageUrl(fileId);

  if (!fileId) {
    return null;
  }

  if (loading) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#F3EFE6] text-[#6B706B]">
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    );
  }

  if (error || !url) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-[#F3EFE6] text-[#6B706B] p-3 text-center">
        <ImageOff className="w-5 h-5 text-[#8A8578]" />
        <span className="text-xs font-medium">{fallbackLabel}</span>
      </div>
    );
  }

  return <img src={url} alt={alt} referrerPolicy="no-referrer" className={className} />;
}
