export type AssetStatus = 'not_started' | 'in_progress' | 'uploaded' | 'approved';

export type ProjectStatus = 'planning' | 'in_production' | 'review' | 'ready_for_layout';

export interface ImageMetadata {
  fileId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  width: number;
  height: number;
  sha256: string;
  uploadedAt: string;
  repoPath?: string;
  githubPath?: string;
  unsynced?: boolean;
}

export interface ImageOption extends ImageMetadata {
  optionId: string;
  addedAt: string;
}

export interface ArchivedVersion extends ImageMetadata {
  versionId: string;
  archivedAt: string;
}

export interface IllustrationAsset {
  id: string;
  pageId: string;
  name: string;
  status: AssetStatus;
  completed: boolean;
  notes: string;
  prompt: string;
  order: number;
  image: ImageMetadata | null;
  options: ImageOption[];
  selectedOptionId: string | null;
  versions: ArchivedVersion[];
  crossReferencePageIds?: string[];
  updatedAt: string;
}

export interface BookPage {
  id: string;
  pageNumber: number;
  title: string;
  theme: string;
  description: string;
  notes: string;
  updatedAt: string;
}

export interface UnassignedUpload {
  id: string;
  title: string;
  image: ImageMetadata;
  notes: string;
  createdAt: string;
}

export interface BookProject {
  id: string;
  title: string;
  subtitle: string;
  status: ProjectStatus;
  createdAt: string;
  updatedAt: string;
}

export interface StudioState {
  project: BookProject;
  pages: BookPage[];
  assets: IllustrationAsset[];
  unassigned: UnassignedUpload[];
}

export type StudioView =
  | 'dashboard'
  | 'pages'
  | 'page-detail'
  | 'library'
  | 'unassigned'
  | 'export'
  | 'settings';

export interface DuplicateMatch {
  assetId: string;
  assetName: string;
  pageNumber: number;
  pageTitle: string;
}
