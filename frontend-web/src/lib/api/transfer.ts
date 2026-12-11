import type { ReportUpload } from '@careloop/shared';
import { DEMO_MODE } from '@/demo/accounts';

/** Sends the file straight to storage with the signed request the API returned. */
export async function uploadFile(upload: ReportUpload['upload'], file: File): Promise<void> {
  if (DEMO_MODE) {
    const { demoUpload } = await import('@/demo/server');
    return demoUpload(upload.url, file);
  }
  const response = await fetch(upload.url, {
    method: upload.method,
    headers: upload.headers,
    body: file,
  });
  if (!response.ok) throw new Error(`Upload failed with status ${response.status}`);
}

/** Starts a download from a short-lived signed URL. */
export function saveFile(url: string, fileName: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  link.target = '_blank';
  link.click();
}
