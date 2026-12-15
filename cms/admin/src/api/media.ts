import { api, ApiError, buildUrl } from './client';
import type { MediaFile } from '../types';

/**
 * Upload one image for an image field (cover image, page images, rich editor).
 * ?accept=image makes the server refuse anything that is not an image.
 */
export async function uploadMedia(file: File): Promise<MediaFile> {
  const { file: uploaded } = await api.uploadFile<{ file: MediaFile }>('/media?accept=image', file);
  return uploaded;
}

export interface UploadResult {
  files: MediaFile[];
  failed: { name: string; error: string }[];
}

/**
 * Upload one file to the media library with progress (XHR: fetch has no upload progress).
 * `onProgress` receives 0..1.
 */
export function uploadToLibrary(file: File, opts: { folderId: string | null; onProgress?: (ratio: number) => void; signal?: AbortSignal }): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', buildUrl('/media', { folder: opts.folderId ?? undefined }));
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) opts.onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(xhr.responseText || '{}');
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ files: (body.files as MediaFile[]) ?? (body.file ? [body.file as MediaFile] : []), failed: (body.failed as UploadResult['failed']) ?? [] });
      } else {
        const message =
          (typeof body.error === 'string' && body.error) || (xhr.status === 413 ? 'This file is too large' : `Upload failed (${xhr.status})`);
        reject(new ApiError(xhr.status, message, body.details as Record<string, string> | undefined, body));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, 'Network error: could not reach the server.'));
    xhr.onabort = () => reject(new ApiError(0, 'Upload cancelled'));
    opts.signal?.addEventListener('abort', () => xhr.abort());
    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  });
}
