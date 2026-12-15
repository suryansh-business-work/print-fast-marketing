import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import AudiotrackOutlinedIcon from '@mui/icons-material/AudiotrackOutlined';
import MovieOutlinedIcon from '@mui/icons-material/MovieOutlined';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import type { SvgIconComponent } from '@mui/icons-material';
import type { MediaFile, MediaFolder, MediaKind } from '../../types';

export const KINDS: MediaKind[] = ['image', 'audio', 'video', 'document'];

/** Colours clear 3:1 against white (non-text contrast) and differ from each other. */
export const KIND_META: Record<MediaKind, { label: string; plural: string; Icon: SvgIconComponent; color: string }> = {
  image: { label: 'Image', plural: 'Images', Icon: ImageOutlinedIcon, color: '#c8161d' },
  audio: { label: 'Audio', plural: 'Audio', Icon: AudiotrackOutlinedIcon, color: '#1565c0' },
  video: { label: 'Video', plural: 'Videos', Icon: MovieOutlinedIcon, color: '#6a1b9a' },
  document: { label: 'PDF', plural: 'PDFs', Icon: PictureAsPdfOutlinedIcon, color: '#b45309' },
};

export const kindOf = (f: Pick<MediaFile, 'kind' | 'mime'>): MediaKind =>
  f.kind ??
  (f.mime.startsWith('image/') ? 'image' : f.mime.startsWith('audio/') ? 'audio' : f.mime.startsWith('video/') ? 'video' : 'document');

/** Everything the library accepts (server: lib/uploads.ts MEDIA_TYPES). */
export const LIBRARY_ACCEPT = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/flac',
  'audio/mp4',
  'audio/x-m4a',
  '.m4a',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'application/pdf',
].join(',');

export const LIMITS_TEXT = 'Images up to 10 MB · audio 100 MB · video 500 MB · PDF 50 MB';

export const fileName = (f: MediaFile) => f.originalName || f.filename;

/** Selection keys: folders and files share one selection. */
export const folderKey = (id: string) => `d:${id}`;
export const fileKey = (id: string) => `f:${id}`;
export const splitKeys = (keys: Iterable<string>) => {
  const folderIds: string[] = [];
  const fileIds: string[] = [];
  for (const k of keys) {
    if (k.startsWith('d:')) folderIds.push(k.slice(2));
    else if (k.startsWith('f:')) fileIds.push(k.slice(2));
  }
  return { folderIds, fileIds };
};

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "3 files and 1 folder" */
export function countText(files: number, folders: number): string {
  const parts = [];
  if (files) parts.push(plural(files, 'file'));
  if (folders) parts.push(plural(folders, 'folder'));
  return parts.join(' and ') || 'nothing';
}

export interface FolderNode extends MediaFolder {
  depth: number;
  path: string;
}

/** Depth-first flattened tree with indentation depth and a readable path. */
export function flattenTree(folders: MediaFolder[]): FolderNode[] {
  const byParent = new Map<string | null, MediaFolder[]>();
  const ids = new Set(folders.map((f) => f.id));
  for (const f of folders) {
    const parent = f.parentId && ids.has(f.parentId) ? f.parentId : null;
    const list = byParent.get(parent) ?? [];
    list.push(f);
    byParent.set(parent, list);
  }
  const out: FolderNode[] = [];
  const walk = (parent: string | null, depth: number, path: string) => {
    const kids = (byParent.get(parent) ?? []).slice().sort((a, b) => a.name.localeCompare(b.name));
    for (const k of kids) {
      const p = path ? `${path} › ${k.name}` : k.name;
      out.push({ ...k, depth, path: p });
      if (depth < 40) walk(k.id, depth + 1, p);
    }
  };
  walk(null, 0, '');
  return out;
}

/** The given folders plus everything inside them. */
export function withDescendants(folders: MediaFolder[], rootIds: string[]): Set<string> {
  const out = new Set(rootIds);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parentId && out.has(f.parentId) && !out.has(f.id)) {
        out.add(f.id);
        grew = true;
      }
    }
  }
  return out;
}

export const DRAG_TYPE = 'application/x-printfast-media';
