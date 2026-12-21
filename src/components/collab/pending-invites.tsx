"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import { api } from "~/trpc/react";

/** How often the Rooms page refreshes its invites. */
const INVITE_POLL_MS = 10_000;

/** Accepts an invite and opens the room. */
export function useAcceptInvite() {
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
