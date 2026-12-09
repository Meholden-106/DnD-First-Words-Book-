import JSZip from 'jszip';
import { BookPage, IllustrationAsset } from '../types/book';
import {
  formatExportFilename,
  slugifyPageFolder,
  slugifyProjectFolder,
  triggerBlobDownload,
} from './imageUtils';
import { getImageFile } from './storageDb';

export type ExportScope =
  | { type: 'all' }
  | { type: 'approved' }
  | { type: 'page'; pageId: string }
  | { type: 'theme'; theme: string };

export interface ExportPreviewItem {
  asset: IllustrationAsset;
  page: BookPage;
  fileId: string;
  githubPath?: string;
  folderPath: string;
  exportFilename: string;
  fileSize: number;
  isAlternate?: boolean;
}

export function buildExportManifest(
  projectTitle: string,
  pages: BookPage[],
  assets: IllustrationAsset[],
  scope: ExportScope,
  includeAllOptions = false
): ExportPreviewItem[] {
  const pageMap = new Map(pages.map((p) => [p.id, p]));
  const rootFolder = slugifyProjectFolder(projectTitle);

  const eligibleAssets = assets.filter((asset) => {
    if (!asset.image) return false;
    const page = pageMap.get(asset.pageId);
    if (!page) return false;

    if (scope.type === 'approved') {
      return asset.status === 'approved';
    }
    if (scope.type === 'page') {
      return asset.pageId === scope.pageId;
    }
    if (scope.type === 'theme') {
      return page.theme === scope.theme;
    }
    return true;
  });

  // Sort by page number then asset order
  eligibleAssets.sort((a, b) => {
    const pageA = pageMap.get(a.pageId)?.pageNumber ?? 0;
    const pageB = pageMap.get(b.pageId)?.pageNumber ?? 0;
    if (pageA !== pageB) return pageA - pageB;
    return a.order - b.order;
  });

  const usedPaths = new Map<string, number>();
  const items: ExportPreviewItem[] = [];

  const reserveUniqueFilename = (folderPath: string, baseFilename: string): string => {
    const fullCandidate = `${folderPath}/${baseFilename}`;
    const count = usedPaths.get(fullCandidate) ?? 0;
    usedPaths.set(fullCandidate, count + 1);
    if (count === 0) return baseFilename;
    const dotIndex = baseFilename.lastIndexOf('.');
    const stem = dotIndex >= 0 ? baseFilename.slice(0, dotIndex) : baseFilename;
    const ext = dotIndex >= 0 ? baseFilename.slice(dotIndex) : '';
    return `${stem}_${count + 1}${ext}`;
  };

  for (const asset of eligibleAssets) {
    const page = pageMap.get(asset.pageId)!;
    const img = asset.image!;
    const pageFolder = slugifyPageFolder(page.pageNumber, page.title);
    const folderPath = `${rootFolder}/${pageFolder}`;
    const baseFilename = formatExportFilename(
      page.pageNumber,
      asset.name,
      img.fileName,
      img.mimeType
    );

    items.push({
      asset,
      page,
      fileId: img.fileId,
      githubPath: img.githubPath,
      folderPath,
      exportFilename: reserveUniqueFilename(folderPath, baseFilename),
      fileSize: img.fileSize,
      isAlternate: false,
    });

    if (includeAllOptions && Array.isArray(asset.options)) {
      const alternates = asset.options.filter(
        (opt) => opt.optionId !== asset.selectedOptionId && opt.fileId !== img.fileId
      );
      alternates.forEach((opt, idx) => {
        const optFolder = `${folderPath}/_options`;
        const optBase = formatExportFilename(
          page.pageNumber,
          asset.name,
          opt.fileName,
          opt.mimeType
        );
        const dotIndex = optBase.lastIndexOf('.');
        const stem = dotIndex >= 0 ? optBase.slice(0, dotIndex) : optBase;
        const ext = dotIndex >= 0 ? optBase.slice(dotIndex) : '';
        const numberedBase = `${stem}_opt${idx + 2}${ext}`;

        items.push({
          asset,
          page,
          fileId: opt.fileId,
          githubPath: opt.githubPath,
          folderPath: optFolder,
          exportFilename: reserveUniqueFilename(optFolder, numberedBase),
          fileSize: opt.fileSize,
          isAlternate: true,
        });
      });
    }
  }

  return items;
}

export async function downloadExportZip(
  projectTitle: string,
  manifest: ExportPreviewItem[],
  zipBaseName: string,
  onProgress?: (processed: number, total: number) => void
): Promise<{ exportedCount: number; missingFiles: string[] }> {
  const zip = new JSZip();
  const missingFiles: string[] = [];
  let processed = 0;

  for (const item of manifest) {
    const blob = await getImageFile(item.fileId, item.githubPath);
    if (blob) {
      zip.file(`${item.folderPath}/${item.exportFilename}`, blob, {
        binary: true,
      });
    } else {
      missingFiles.push(`${item.folderPath}/${item.exportFilename}`);
    }
    processed += 1;
    onProgress?.(processed, manifest.length);
  }

  const zipBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'STORE',
  });

  const rootSlug = slugifyProjectFolder(projectTitle);
  triggerBlobDownload(zipBlob, `${rootSlug}_${zipBaseName}.zip`);

  return {
    exportedCount: processed - missingFiles.length,
    missingFiles,
  };
}
