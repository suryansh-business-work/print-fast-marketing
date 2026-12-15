import { api } from './client';
import type { MediaFile } from '../types';

export async function uploadMedia(file: File): Promise<MediaFile> {
  const { file: uploaded } = await api.uploadFile<{ file: MediaFile }>('/media', file);
  return uploaded;
}
