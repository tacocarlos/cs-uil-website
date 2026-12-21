"use client";

import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { useEffect } from "react";
import { useSession } from "auth-client";
import { cleanUpLocalCopies } from "~/components/collab/local-copies";
import { Button } from "~/components/ui/button";
import { StartRoomDialog } from "~/components/collab/start-room-dialog";
import { PendingInvites } from "~/components/collab/pending-invites";
import { RULESET_LABELS } from "~/lib/collab/rulesets";
import { api } from "~/trpc/react";

/** The signed-in user's collaborative rooms, and a way to start one. */
export default function RoomsPage() {
    const { data: session, isPending } = useSession();
    const rooms = api.collab.listMine.useQuery(undefined, {
        enabled: !!session,
    });

    // Copies of rooms not opened lately, or left, stop taking up space.
    const myRooms = rooms.data;
    useEffect(() => {
        if (myRooms) cleanUpLocalCopies(new Set(myRooms.map((r) => r.id)));
    }, [myRooms]);

    if (isPending) return null;
    if (!session) {
        return (
            <main className="mx-auto max-w-2xl px-4 pt-24">
                <p>
                    <Link href="/sign-in" className="underline">
                        Sign in
                    </Link>{" "}
                    to use collaborative rooms.
                </p>
            </main>
        );
    }

    return (
        <main className="mx-auto max-w-2xl px-4 pt-24 pb-12">
            <div className="mb-6 flex items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold">Rooms</h1>
                    <p className="text-muted-foreground text-sm">
                        Write code together with teammates you invite.
                    </p>
                </div>
                <StartRoomDialog>
                    <Button>New sandbox room</Button>
                </StartRoomDialog>
            </div>

            <PendingInvites />

            {rooms.isLoading ? (
                <p className="text-muted-foreground text-sm">Loading…</p>
            ) : !rooms.data?.length ? (
                <p className="text-muted-foreground text-sm">
                    No rooms yet. Start one here, or from a problem page.
                </p>
            ) : (
                <ul className="divide-y rounded-md border">
                    {rooms.data.map((room) => (
                        <li key={room.id}>
                            <Link
                                href={`/rooms/${room.id}`}
                                className="hover:bg-accent flex items-center justify-between gap-4 px-4 py-3"
                            >
                                <div className="min-w-0">
                                    <p className="truncate font-medium">
                                        {room.name}
                                    </p>
                                    <p className="text-muted-foreground text-xs">
                                        {RULESET_LABELS[room.ruleset]} ·{" "}
                                        {room.memberCount}{" "}
                                        {room.memberCount === 1
                                            ? "member"
                                            : "members"}
                                        {room.isHost ? " · You started it" : ""}
                                    </p>
                                </div>
                                <span className="text-muted-foreground shrink-0 text-xs">
                                    {formatDistanceToNow(room.lastActiveAt, {
                                        addSuffix: true,
                                    })}
                                </span>
                            </Link>
                        </li>
                    ))}
                </ul>
            )}
        </main>
    );
}
