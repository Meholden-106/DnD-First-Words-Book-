import { useEffect, useState } from 'react';
import { getImageFile } from '../lib/storageDb';

const objectUrlCache = new Map<string, string>();

export function invalidateCachedImageUrl(fileId: string): void {
  const existing = objectUrlCache.get(fileId);
  if (existing) {
    URL.revokeObjectURL(existing);
    objectUrlCache.delete(fileId);
  }
}

export function useStoredImageUrl(fileId: string | null | undefined): {
  url: string | null;
  loading: boolean;
  error: boolean;
} {
  const [url, setUrl] = useState<string | null>(() =>
    fileId ? (objectUrlCache.get(fileId) ?? null) : null
  );
  const [loading, setLoading] = useState<boolean>(() => Boolean(fileId && !objectUrlCache.has(fileId)));
  const [error, setError] = useState<boolean>(false);

  useEffect(() => {
    let active = true;

    if (!fileId) {
      setUrl(null);
      setLoading(false);
      setError(false);
      return;
    }

    const cached = objectUrlCache.get(fileId);
    if (cached) {
      setUrl(cached);
      setLoading(false);
      setError(false);
      return;
    }

    setLoading(true);
    setError(false);

    getImageFile(fileId)
      .then((blob) => {
        if (!active) return;
        if (!blob) {
          setUrl(null);
          setError(true);
          setLoading(false);
          return;
        }
        const objectUrl = URL.createObjectURL(blob);
        objectUrlCache.set(fileId, objectUrl);
        setUrl(objectUrl);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setUrl(null);
        setError(true);
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fileId]);

  return { url, loading, error };
}
