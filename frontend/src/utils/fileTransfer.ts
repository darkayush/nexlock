// Moves encrypted files between the browser and NexLock's file storage.
import axios from 'axios';
import { api } from './api.js';
import { encryptFile, decryptFile, type FileItemData } from './fileCrypto.js';

export interface FilesInfo {
  storage: 'db' | 's3';
  maxBytes: number;
  quotaBytes: number;
  usedBytes: number;
}

export const getFilesInfo = async (): Promise<FilesInfo> => (await api.get('/files')).data;

/** Encrypts the file for `itemId` and uploads the ciphertext. Returns the item data to save. */
export async function uploadFile(itemId: string, file: File, onProgress?: (fraction: number) => void): Promise<FileItemData> {
  const { blob, fileKey, sha256 } = await encryptFile(await file.arrayBuffer(), itemId);

  const { blobId, upload } = (await api.post('/files/uploads', { itemId, size: blob.length })).data;
  const options = {
    headers: { 'Content-Type': 'application/octet-stream' },
    onUploadProgress: (e: { loaded: number; total?: number }) => onProgress?.(e.loaded / (e.total || blob.length)),
  };
  if (upload.direct) {
    // Pre-signed bucket URL: no cookies, no API headers
    await axios.put(upload.url, blob, { ...options, withCredentials: false });
  } else {
    await api.put(upload.url, blob, options);
  }
  await api.post(`/files/blobs/${blobId}/complete`);

  return {
    fileName: file.name,
    mimeType: file.type || 'application/octet-stream',
    size: file.size,
    blobId,
    sha256,
    fileKey,
  };
}

/** Downloads, verifies against the vault's fingerprint, and decrypts. */
export async function downloadFile(itemId: string, data: FileItemData, onProgress?: (fraction: number) => void): Promise<Blob> {
  const { url, direct } = (await api.get(`/files/blobs/${data.blobId}/download`)).data;
  const options = {
    responseType: 'arraybuffer' as const,
    onDownloadProgress: (e: { loaded: number; total?: number }) => e.total && onProgress?.(e.loaded / e.total),
  };
  const response = direct ? await axios.get(url, { ...options, withCredentials: false }) : await api.get(url, options);
  const plain = await decryptFile(response.data, data, itemId);
  return new Blob([plain], { type: data.mimeType || 'application/octet-stream' });
}

export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
