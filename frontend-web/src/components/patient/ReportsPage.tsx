'use client';

import { useRef, useState } from 'react';
import {
  REPORT_CONTENT_TYPES,
  todayInIndia,
  uploadReportRequestSchema,
  type Report,
  type ReportUpload,
  type UploadReportRequest,
} from '@careloop/shared';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { ListView } from '@/components/ui/ListView';
import { errorText, idempotencyKey, useAction, useList } from '@/lib/api/hooks';
import { uploadFile } from '@/lib/api/transfer';
import { formatBytes, formatDate } from '@/lib/format';
import { DownloadReport } from './DownloadReport';

export function ReportsPage() {
  const reports = useList<Report>('/reports');
  const [deleting, setDeleting] = useState<Report | null>(null);
  return (
    <>
      <PageHeader
        title="Medical reports"
        description="Only you can see these. Share one from an appointment to show it to that doctor."
      />
      <UploadForm />
      <ListView list={reports} empty="No reports yet.">
        {(items) => (
          <ul className="flex flex-col gap-3">
            {items.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
              >
                <div className="min-w-0">
                  <p className="font-medium">{r.title}</p>
                  <p className="text-sm break-words text-zinc-600 dark:text-zinc-400">
                    {r.fileName}, {formatBytes(r.sizeBytes)},{' '}
                    {formatDate(r.reportDate ?? r.createdAt)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <ReportState report={r} />
                  {r.status === 'AVAILABLE' ? <DownloadReport id={r.id} title={r.title} /> : null}
                  <Button
                    variant="link"
                    aria-label={`Delete ${r.title}`}
                    onClick={() => setDeleting(r)}
                  >
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </ListView>
      {deleting ? <DeleteDialog report={deleting} onClose={() => setDeleting(null)} /> : null}
    </>
  );
}

function ReportState({ report }: { report: Report }) {
  if (report.status === 'PENDING_UPLOAD') return <Badge tone="wait">Checking file</Badge>;
  if (report.status === 'REJECTED') {
    return (
      <Badge tone="bad">
        {report.rejectReason === 'CONTENT_MISMATCH'
          ? 'Not a real PDF, JPG or PNG'
          : 'File was not accepted'}
      </Badge>
    );
  }
  const shares = report.sharedAppointmentIds.length;
  return shares > 0 ? (
    <Badge tone="info">
      Shared for {shares} {shares === 1 ? 'appointment' : 'appointments'}
    </Badge>
  ) : (
    <Badge>Private</Badge>
  );
}

function DeleteDialog({ report, onClose }: { report: Report; onClose: () => void }) {
  const remove = useAction((api) => api.send('DELETE', `/reports/${report.id}`));
  return (
    <Dialog title={`Delete ${report.title}?`} onClose={onClose}>
      <p>The file is removed for good, and any doctor you shared it with loses access.</p>
      {remove.error ? <Alert>{errorText(remove.error)}</Alert> : null}
      <div className="flex justify-end gap-3">
        <Button variant="secondary" onClick={onClose}>
          Keep report
        </Button>
        <Button
          busy={remove.isPending}
          onClick={() => remove.mutate(undefined, { onSuccess: onClose })}
        >
          Delete report
        </Button>
      </div>
    </Dialog>
  );
}

function UploadForm() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [reportDate, setReportDate] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const upload = useAction(
    async (api, { file, body }: { file: File; body: UploadReportRequest }) => {
      const result = await api.send<ReportUpload>('POST', '/reports/upload-url', {
        body,
        idempotencyKey: idempotencyKey(),
      });
      await uploadFile(result.upload, file);
    },
  );

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const file = fileInput.current?.files?.[0];
    if (!file) {
      setProblem('Choose a file first.');
      return;
    }
    // Same rules as the server, for instant feedback.
    const parsed = uploadReportRequestSchema.safeParse({
      fileName: file.name,
      contentType: file.type,
      sizeBytes: file.size,
      title,
      ...(reportDate ? { reportDate } : {}),
    });
    if (!parsed.success) {
      setProblem(parsed.error.issues[0]?.message ?? 'This file cannot be uploaded.');
      return;
    }
    setProblem(null);
    upload.mutate(
      { file, body: parsed.data },
      {
        onSuccess: () => {
          setTitle('');
          setReportDate('');
          if (fileInput.current) fileInput.current.value = '';
        },
      },
    );
  }

  return (
    <Card title="Add a report">
      <form onSubmit={submit} className="grid items-start gap-4 sm:grid-cols-3">
        <Field
          label="Title"
          required
          maxLength={120}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <Field
          label="Report date (optional)"
          type="date"
          max={todayInIndia()}
          value={reportDate}
          onChange={(e) => setReportDate(e.target.value)}
        />
        <div className="flex flex-col gap-1">
          <label htmlFor="report-file" className="text-sm font-medium">
            File
          </label>
          <input
            id="report-file"
            ref={fileInput}
            type="file"
            accept={REPORT_CONTENT_TYPES.join(',')}
            className="w-full text-sm file:mr-3 file:rounded-md file:border file:border-zinc-300 file:bg-transparent file:px-3 file:py-2 file:text-sm file:font-medium dark:file:border-zinc-700"
          />
          <p className="text-sm text-zinc-500">PDF, JPG or PNG, up to 5 MB</p>
        </div>
        <div className="flex flex-col items-start gap-3 sm:col-span-3">
          {problem ? <Alert>{problem}</Alert> : null}
          {upload.error ? <Alert>{errorText(upload.error)}</Alert> : null}
          <Button type="submit" busy={upload.isPending}>
            {upload.isPending ? 'Uploading…' : 'Upload report'}
          </Button>
        </div>
      </form>
    </Card>
  );
}
