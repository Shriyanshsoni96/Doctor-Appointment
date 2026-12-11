'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import type { Notification, PageMeta } from '@careloop/shared';
import { useApi } from '@/lib/api/ApiProvider';

/** Polling fallback from ARCHITECTURE (D4) until the WebSocket exists. */
const POLL_MS = 60_000;

export function NotificationLink() {
  const api = useApi();
  const { data } = useQuery({
    queryKey: ['unread-count'],
    queryFn: () =>
      api.request<{ data: Notification[]; meta: PageMeta & { unreadCount: number } }>(
        'GET',
        '/notifications',
        { query: { limit: 1 } },
      ),
    refetchInterval: POLL_MS,
  });
  const unread = data?.meta.unreadCount ?? 0;
  return (
    <Link href="/notifications" className="flex items-center gap-1.5 text-sm hover:underline">
      Notifications
      {unread > 0 ? (
        <span className="rounded-full bg-teal-700 px-1.5 text-xs font-medium text-white">
          {unread}
          <span className="sr-only"> unread</span>
        </span>
      ) : null}
    </Link>
  );
}
