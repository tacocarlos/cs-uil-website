"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useSession } from "auth-client";
import { Button } from "~/components/ui/button";
import type { Problem } from "~/server/db/schema/types";
import { api } from "~/trpc/react";
import RoomWorkspace from "./room-workspace";

/**
 * Signed-in members get the room; invitees get their invite, and people
 * with a join link are asked to join.
 */
export default function RoomPage({
    roomId,
    problem,
    joinCode,
}: {
    roomId: string;
    problem: Problem | null;
    /** From a join link (`?join=`). */
    joinCode?: string;
}) {
    const { data: session, isPending } = useSession();
    const room = api.collab.get.useQuery(
        { roomId },
        // Members and invites change rarely; this keeps the list current.
        { enabled: !!session, retry: false, refetchInterval: 30_000 },
    );

    if (isPending) return <Centered>Loading…</Centered>;
    if (!session) {
        return (
            <Centered>
                <p>Sign in to join this room.</p>
                <Button asChild>
                    <Link
                        href={`/sign-in?next=${encodeURIComponent(
                            joinCode
                                ? `/rooms/${roomId}?join=${joinCode}`
                                : `/rooms/${roomId}`,
                        )}`}
                    >
                        Sign in
                    </Link>
                </Button>
            </Centered>
        );
    }
    if (room.error?.data?.code === "NOT_FOUND") {
        return joinCode ? (
            <JoinLink roomId={roomId} code={joinCode} />
        ) : (
            <Invitation roomId={roomId} />
        );
    }
    if (room.error) return <Centered>{room.error.message}</Centered>;
    if (!room.data) return <Centered>Loading room…</Centered>;

    return (
        <RoomWorkspace
            room={room.data}
            me={{ userId: session.user.id, name: session.user.name }}
            problem={problem}
        />
    );
}

function Invitation({ roomId }: { roomId: string }) {
    const router = useRouter();
    const utils = api.useUtils();
    const invitation = api.collab.invitation.useQuery({ roomId });
    const respond = api.collab.respondToInvite.useMutation({
        onError: (error) => toast.error(error.message),
    });

    if (invitation.isLoading) return <Centered>Loading…</Centered>;
    if (!invitation.data) {
        return (
            <Centered>
                <p>This room doesn&apos;t exist, or you&apos;re not in it.</p>
                <Button asChild variant="outline">
                    <Link href="/rooms">Your rooms</Link>
                </Button>
            </Centered>
        );
    }

    return (
        <Centered>
            <p>
                <span className="font-semibold">
                    {invitation.data.inviterName}
                </span>{" "}
                invited you to{" "}
                <span className="font-semibold">
                    {invitation.data.roomName}
                </span>
                .
            </p>
            <div className="flex gap-2">
                <Button
                    disabled={respond.isPending}
                    onClick={async () => {
                        await respond.mutateAsync({ roomId, accept: true });
                        // A full refresh, so the server fetches the problem.
                        await utils.collab.invalidate();
                        router.refresh();
                    }}
                >
                    Join
                </Button>
                <Button
                    variant="outline"
                    disabled={respond.isPending}
                    onClick={async () => {
                        await respond.mutateAsync({ roomId, accept: false });
                        router.push("/rooms");
                    }}
                >
                    Decline
                </Button>
            </div>
        </Centered>
    );
}

/** Asks before joining a room through its join link. */
function JoinLink({ roomId, code }: { roomId: string; code: string }) {
    const router = useRouter();
    const utils = api.useUtils();
    const info = api.collab.joinLinkInfo.useQuery(
        { roomId, code },
        { retry: false },
    );
    const join = api.collab.joinByLink.useMutation({
        onError: (error) => toast.error(error.message),
    });

    if (info.isLoading) return <Centered>Loading…</Centered>;
    if (!info.data) {
        return (
            <Centered>
                <p>This join link no longer works. Ask for a new one.</p>
                <Button asChild variant="outline">
                    <Link href="/rooms">Your rooms</Link>
                </Button>
            </Centered>
        );
    }
    const { outcome, roomName, hostName } = info.data;
    if (outcome === "removed" || outcome === "full") {
        return (
            <Centered>
                <p>
                    {outcome === "removed"
                        ? "The host removed you from this room."
                        : `${roomName} is full.`}
                </p>
                <Button asChild variant="outline">
                    <Link href="/rooms">Your rooms</Link>
                </Button>
            </Centered>
        );
    }

    return (
        <Centered>
            <p>
                <span className="font-semibold">{hostName}</span> invited you to{" "}
                <span className="font-semibold">{roomName}</span>.
            </p>
            <div className="flex gap-2">
                <Button
                    disabled={join.isPending}
                    onClick={async () => {
                        await join.mutateAsync({ roomId, code });
                        await utils.collab.invalidate();
                        // Drop the code from the address bar; the refresh
                        // lets the server fetch the problem.
                        router.replace(`/rooms/${roomId}`);
                        router.refresh();
                    }}
                >
                    Join
                </Button>
                <Button asChild variant="outline">
                    <Link href="/rooms">Not now</Link>
                </Button>
            </div>
        </Centered>
    );
}

export function Centered({ children }: { children: React.ReactNode }) {
    return (
        <div className="flex h-dvh flex-col items-center justify-center gap-4 px-4 pt-16 text-center md:pt-[10vh]">
            {children}
        </div>
    );
}
