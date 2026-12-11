'use client';

import Link from 'next/link';
import type { Notification } from '@careloop/shared';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/Card';
import { ListView } from '@/components/ui/ListView';
import { errorText, useAction, useList } from '@/lib/api/hooks';
import { useAuth } from '@/lib/auth/AuthProvider';
import { HOME_FOR_ROLE } from '@/lib/auth/roles';
import { formatDateTime } from '@/lib/format';

export function NotificationCentre() {
  const role = useAuth().session?.role;
  const list = useList<Notification>('/notifications');
  const read = useAction((api, id: string) => api.send('POST', `/notifications/${id}/read`));
  const readAll = useAction((api) => api.send('POST', '/notifications/read-all'));
  const error = read.error ?? readAll.error;
  return (
    <>
      <PageHeader
        title="Notifications"
        action={
          <Button
            variant="secondary"
            busy={readAll.isPending}
            disabled={list.items.every((n) => n.read)}
            onClick={() => readAll.mutate()}
          >
            Mark all as read
          </Button>
        }
      />
      {error ? <Alert>{errorText(error)}</Alert> : null}
      <ListView list={list} empty="Nothing new.">
        {(items) => (
          <ul className="flex flex-col gap-3">
            {items.map((n) => (
              <li
                key={n.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4 shadow-sm dark:bg-zinc-900 ${
                  n.read
                    ? 'border-zinc-200 dark:border-zinc-800'
                    : 'border-teal-600 dark:border-teal-500'
                }`}
              >
                <div>
                  <p className={n.read ? '' : 'font-semibold'}>{n.title}</p>
                  <p className="text-sm">{n.body}</p>
                  <p className="text-sm text-zinc-600 dark:text-zinc-400">
                    {formatDateTime(n.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-4">
                  {n.read ? null : (
                    <Button variant="link" onClick={() => read.mutate(n.id)}>
                      Mark as read
                    </Button>
                  )}
                  {role && n.entityType === 'APPOINTMENT' ? (
                    <Link
                      href={`${HOME_FOR_ROLE[role]}/appointments/${n.entityId}`}
                      onClick={() => {
                        if (!n.read) read.mutate(n.id);
                      }}
                      className="text-sm font-medium text-teal-700 hover:underline dark:text-teal-400"
                    >
                      View appointment
                    </Link>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </ListView>
    </>
  );
}
