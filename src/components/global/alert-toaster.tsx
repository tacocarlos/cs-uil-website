"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { useSession } from "auth-client";
import { useAcceptInvite } from "~/components/collab/pending-invites";
import { api } from "~/trpc/react";
import { noticeFor } from "./alert-notices";

/**
 * How often open tabs check for new alerts. Faster than the bell's badge,
 * so "join me" lands while the inviter is waiting; paused while the tab
 * is hidden.
 */
const POLL_MS = 10_000;

/**
 * Pops up a toast when a time-sensitive alert (a room invite or friend
 * request) arrives while the site is open, and refreshes the bell and
 * the lists it affects. Alerts already waiting on page load are left to
 * the bell.
 */
export function AlertToaster() {
    const { data: session } = useSession();
    const pathname = usePathname();
    const router = useRouter();
    const utils = api.useUtils();
    // Stable across renders, unlike the mutation objects.
    const { mutate: acceptInvite } = useAcceptInvite();
    const { mutate: markRead } = api.alert.markRead.useMutation({
        onSettled: () => utils.alert.invalidate(),
    });
    const recent = api.alert.recent.useQuery(undefined, {
        enabled: !!session,
        refetchInterval: POLL_MS,
    });
    const seen = useRef<Set<number> | null>(null);

    const data = recent.data;
    useEffect(() => {
        if (!data) return;
        if (seen.current === null) {
            seen.current = new Set(data.map((a) => a.id));
            return;
        }
        const fresh = data.filter((a) => !seen.current!.has(a.id));
        for (const a of fresh) seen.current.add(a.id);
        if (fresh.length === 0) return;

        void utils.alert.unreadCount.invalidate();
        void utils.alert.list.invalidate();
        const kinds = new Set(fresh.map((a) => a.metadata?.kind));
        if (kinds.has("room-invite")) {
            void utils.collab.pendingInvites.invalidate();
            void utils.collab.invitation.invalidate();
        }
        if (kinds.has("friend-request") || kinds.has("friend-accepted")) {
            void utils.friend.invalidate();
        }

        // Oldest first, so the newest ends up on top.
        for (const a of [...fresh].reverse()) {
            const notice = noticeFor(a);
            if (!notice) continue;
            // Already looking at it.
            if (a.redirectUrl && pathname === a.redirectUrl) continue;
            const action = notice.action;
            toast(notice.text, {
                id: `alert-${a.id}`,
                duration: 20_000,
                action:
                    action?.kind === "join"
                        ? {
                              label: "Join",
                              onClick: () => {
                                  markRead({ ids: [a.id] });
                                  acceptInvite({
                                      roomId: action.roomId,
                                      accept: true,
                                  });
                              },
                          }
                        : action?.kind === "open"
                          ? {
                                label: action.label,
                                onClick: () => {
                                    markRead({ ids: [a.id] });
                                    router.push(action.href);
                                },
                            }
                          : undefined,
            });
        }
    }, [data, pathname, router, utils, acceptInvite, markRead]);

    return null;
}
