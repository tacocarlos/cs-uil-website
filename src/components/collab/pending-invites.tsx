"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { useSession } from "auth-client";
import { Button } from "~/components/ui/button";
import { api, type RouterOutputs } from "~/trpc/react";

type Invite = RouterOutputs["collab"]["pendingInvites"][number];

/**
 * How often open tabs check for new room invites. Faster than the
 * notification bell, so "join me" lands while the inviter is waiting;
 * paused while the tab is hidden.
 */
const INVITE_POLL_MS = 10_000;

const inviteKey = (invite: Invite) =>
    `${invite.roomId}:${new Date(invite.invitedAt).getTime()}`;

/** Accepts an invite and opens the room. */
function useAcceptInvite() {
    const router = useRouter();
    const utils = api.useUtils();
    return api.collab.respondToInvite.useMutation({
        onSuccess: async ({ roomId }) => {
            await utils.collab.invalidate();
            await utils.alert.invalidate();
            router.push(`/rooms/${roomId}`);
        },
        onError: (error) => toast.error(error.message),
    });
}

/**
 * Pops up a toast, with a Join button, when a room invite arrives while
 * the site is open. Invites already waiting on page load are left to the
 * bell and the Rooms page.
 */
export function InviteToaster() {
    const { data: session } = useSession();
    const pathname = usePathname();
    const utils = api.useUtils();
    // Stable across renders, unlike the mutation object.
    const { mutate: acceptInvite } = useAcceptInvite();
    const invites = api.collab.pendingInvites.useQuery(undefined, {
        enabled: !!session,
        refetchInterval: INVITE_POLL_MS,
    });
    const seen = useRef<Set<string> | null>(null);

    const data = invites.data;
    useEffect(() => {
        if (!data) return;
        const keys = data.map(inviteKey);
        if (seen.current === null) {
            seen.current = new Set(keys);
            return;
        }
        const fresh = data.filter((i) => !seen.current!.has(inviteKey(i)));
        for (const key of keys) seen.current.add(key);
        if (fresh.length === 0) return;

        // The bell's badge and an open invite page catch up too.
        void utils.alert.invalidate();
        void utils.collab.invitation.invalidate();
        for (const invite of fresh) {
            // Already looking at it.
            if (pathname === `/rooms/${invite.roomId}`) continue;
            toast(`${invite.inviterName} invited you to a room`, {
                id: `room-invite-${invite.roomId}`,
                description: invite.roomName,
                duration: 20_000,
                action: {
                    label: "Join",
                    onClick: () =>
                        acceptInvite({ roomId: invite.roomId, accept: true }),
                },
            });
        }
    }, [data, pathname, utils, acceptInvite]);

    return null;
}

/** The caller's open room invites, to accept or decline. */
export function PendingInvites() {
    const utils = api.useUtils();
    const invites = api.collab.pendingInvites.useQuery(undefined, {
        refetchInterval: INVITE_POLL_MS,
    });
    const accept = useAcceptInvite();
    const decline = api.collab.respondToInvite.useMutation({
        onSuccess: async () => {
            await utils.collab.pendingInvites.invalidate();
            await utils.alert.invalidate();
        },
        onError: (error) => toast.error(error.message),
    });

    if (!invites.data?.length) return null;
    const busy = accept.isPending || decline.isPending;

    return (
        <section className="mb-8">
            <h2 className="mb-2 text-sm font-semibold">Invites</h2>
            <ul className="divide-y rounded-md border">
                {invites.data.map((invite) => (
                    <li
                        key={invite.roomId}
                        className="flex items-center justify-between gap-4 px-4 py-3"
                    >
                        <div className="min-w-0">
                            <Link
                                href={`/rooms/${invite.roomId}`}
                                className="block truncate font-medium hover:underline"
                            >
                                {invite.roomName}
                            </Link>
                            <p className="text-muted-foreground text-xs">
                                From {invite.inviterName} ·{" "}
                                {formatDistanceToNow(invite.invitedAt, {
                                    addSuffix: true,
                                })}
                            </p>
                        </div>
                        <div className="flex shrink-0 gap-2">
                            <Button
                                size="sm"
                                disabled={busy}
                                onClick={() =>
                                    accept.mutate({
                                        roomId: invite.roomId,
                                        accept: true,
                                    })
                                }
                            >
                                Join
                            </Button>
                            <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() =>
                                    decline.mutate({
                                        roomId: invite.roomId,
                                        accept: false,
                                    })
                                }
                            >
                                Decline
                            </Button>
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
}
