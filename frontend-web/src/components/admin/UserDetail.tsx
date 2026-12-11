'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import type { Account, AdminReportMetadata, AdminUserDetail } from '@careloop/shared';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader, StatTile } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { Loaded, Table } from '@/components/ui/ListView';
import { errorText, useAction, useResource } from '@/lib/api/hooks';
import { formatBytes, formatDateTime, formatMoney, humanize } from '@/lib/format';

export function UserDetail() {
  const { userId } = useParams<{ userId: string }>();
  const user = useResource<AdminUserDetail>(`/admin/users/${userId}`);
  return (
    <>
      <Link
        href="/admin/users"
        className="text-sm text-teal-700 hover:underline dark:text-teal-400"
      >
        All users
      </Link>
      <Loaded state={user}>{user.data ? <Detail user={user.data} /> : null}</Loaded>
    </>
  );
}

function Detail({ user: { account, doctorProfile, counts } }: { user: AdminUserDetail }) {
  const [confirming, setConfirming] = useState(false);
  const active = account.status === 'ACTIVE';
  const setStatus = useAction((api) =>
    api.send('POST', `/admin/users/${account.id}/${active ? 'disable' : 'enable'}`),
  );
  return (
    <>
      <PageHeader
        title={account.name}
        description={account.email}
        action={
          <div className="flex items-center gap-3">
            <Badge tone={active ? 'good' : 'bad'}>{active ? 'Active' : 'Disabled'}</Badge>
            <Button
              variant="secondary"
              busy={setStatus.isPending}
              onClick={() => (active ? setConfirming(true) : setStatus.mutate())}
            >
              {active ? 'Disable account' : 'Enable account'}
            </Button>
          </div>
        }
      />
      {setStatus.error ? <Alert>{errorText(setStatus.error)}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <StatTile label="Appointments" value={counts.appointments} />
        {doctorProfile ? null : <StatTile label="Reports" value={counts.reports} />}
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <EditAccount account={account} />
        {doctorProfile ? (
          <Card title="Public profile">
            <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm [&_dt]:text-zinc-600 dark:[&_dt]:text-zinc-400">
              <dt>Specialty</dt>
              <dd>{doctorProfile.specialty}</dd>
              <dt>City</dt>
              <dd>{doctorProfile.city}</dd>
              <dt>Qualifications</dt>
              <dd>{doctorProfile.qualifications.join(', ')}</dd>
              <dt>Experience</dt>
              <dd>{doctorProfile.experienceYears} years</dd>
              <dt>Fee</dt>
              <dd>{formatMoney(doctorProfile.feePaise)}</dd>
            </dl>
          </Card>
        ) : (
          <ReportMetadata userId={account.id} />
        )}
      </div>
      {confirming ? (
        <Dialog title={`Disable ${account.name}?`} onClose={() => setConfirming(false)}>
          <p>They are signed out everywhere and cannot sign in until you enable them again.</p>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Go back
            </Button>
            <Button
              onClick={() => {
                setConfirming(false);
                setStatus.mutate();
              }}
            >
              Disable account
            </Button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}

function EditAccount({ account }: { account: Account }) {
  const [name, setName] = useState(account.name);
  const [phone, setPhone] = useState(account.phone ?? '');
  // Disabling the account also raises its version, so the edit follows the latest one unless
  // the name or phone itself changed elsewhere.
  const [base, setBase] = useState(account);
  const unchangedElsewhere = base.name === account.name && base.phone === account.phone;
  const save = useAction((api) =>
    api.send<Account>('PATCH', `/admin/users/${account.id}`, {
      body: {
        name: name.trim(),
        phone: phone.trim() || null,
        expectedVersion: unchangedElsewhere ? account.version : base.version,
      },
    }),
  );
  return (
    <Card title="Account">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(undefined, { onSuccess: setBase });
        }}
      >
        <Field
          label="Full name"
          required
          minLength={2}
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Field
          label="Mobile number"
          type="tel"
          pattern="\+[1-9][0-9]{6,14}"
          hint="International format, e.g. +919812345678"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        {save.error ? <Alert>{errorText(save.error)}</Alert> : null}
        {save.isSuccess ? <Alert tone="success">Account saved.</Alert> : null}
        <div>
          <Button type="submit" busy={save.isPending}>
            Save account
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** Admins see that reports exist, never what they are (D8). */
function ReportMetadata({ userId }: { userId: string }) {
  const reports = useResource<AdminReportMetadata[]>(`/admin/users/${userId}/reports`);
  return (
    <Card title="Reports">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Titles, file names and files are private to the patient and the doctors they share with.
      </p>
      <Loaded state={reports}>
        {reports.data && reports.data.length > 0 ? (
          <Table caption="Report metadata" head={['Added', 'Type', 'Size', 'Shares', 'Status']}>
            {reports.data.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
                <td>{r.contentType.split('/')[1]?.toUpperCase()}</td>
                <td className="whitespace-nowrap">{formatBytes(r.sizeBytes)}</td>
                <td>{r.shareCount}</td>
                <td>{humanize(r.status)}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="text-sm">No reports.</p>
        )}
      </Loaded>
    </Card>
  );
}
