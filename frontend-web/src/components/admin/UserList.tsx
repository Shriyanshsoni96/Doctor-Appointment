'use client';

import Link from 'next/link';
import { useDeferredValue, useState } from 'react';
import type { Account } from '@careloop/shared';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { SelectField } from '@/components/ui/Inputs';
import { ListView, Table } from '@/components/ui/ListView';
import { Choice } from '@/components/ui/Tabs';
import { useList } from '@/lib/api/hooks';
import { formatDate } from '@/lib/format';
import { CreateDoctorDialog } from './CreateDoctorDialog';

const ROLES = [
  { value: 'DOCTOR', label: 'Doctors' },
  { value: 'PATIENT', label: 'Patients' },
] as const;

export function UserList() {
  const [role, setRole] = useState<'DOCTOR' | 'PATIENT'>('DOCTOR');
  const [name, setName] = useState('');
  const [status, setStatus] = useState('');
  const [creating, setCreating] = useState(false);
  const q = useDeferredValue(name.trim());
  const users = useList<Account>('/admin/users', {
    role,
    q: q || undefined,
    status: status || undefined,
  });
  return (
    <>
      <PageHeader
        title="Users"
        action={<Button onClick={() => setCreating(true)}>Add a doctor</Button>}
      />
      <div className="flex flex-wrap items-end gap-4">
        <Choice label="Role" options={ROLES} value={role} onChange={setRole} />
        <Field label="Name" type="search" value={name} onChange={(e) => setName(e.target.value)} />
        <SelectField label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any</option>
          <option value="ACTIVE">Active</option>
          <option value="DISABLED">Disabled</option>
        </SelectField>
      </div>
      <ListView list={users} empty="Nobody matches.">
        {(items) => (
          <Table caption="Users" head={['Name', 'Email', 'Joined', 'Status']}>
            {items.map((u) => (
              <tr key={u.id}>
                <td>
                  <Link
                    href={`/admin/users/${u.id}`}
                    className="font-medium text-teal-700 hover:underline dark:text-teal-400"
                  >
                    {u.name}
                  </Link>
                </td>
                <td>{u.email}</td>
                <td className="whitespace-nowrap">{formatDate(u.createdAt)}</td>
                <td>
                  <Badge tone={u.status === 'ACTIVE' ? 'good' : 'bad'}>
                    {u.status === 'ACTIVE' ? 'Active' : 'Disabled'}
                  </Badge>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </ListView>
      {creating ? <CreateDoctorDialog onClose={() => setCreating(false)} /> : null}
    </>
  );
}
