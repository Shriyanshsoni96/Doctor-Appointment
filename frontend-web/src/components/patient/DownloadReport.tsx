'use client';

import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { useApi } from '@/lib/api/ApiProvider';
import { errorText } from '@/lib/api/hooks';
import { saveFile } from '@/lib/api/transfer';

/** Asks for a fresh 5-minute link each time; links are never stored (PAT-9). */
export function DownloadReport({ id, title }: { id: string; title: string }) {
  const api = useApi();
  const download = useMutation({
    mutationFn: () => api.getData<{ url: string }>(`/reports/${id}/download-url`),
    onSuccess: ({ url }) => saveFile(url, title),
  });
  return (
    <>
      <Button
        variant="link"
        busy={download.isPending}
        aria-label={`Download ${title}`}
        onClick={() => download.mutate()}
      >
        Download
      </Button>
      {download.error ? (
        <span role="alert" className="text-sm text-red-700 dark:text-red-400">
          {errorText(download.error)}
        </span>
      ) : null}
    </>
  );
}
