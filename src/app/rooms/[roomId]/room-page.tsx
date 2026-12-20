"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useSession } from "auth-client";
import { Button } from "~/components/ui/button";
import type { Problem } from "~/server/db/schema/types";
import { api } from "~/trpc/react";
import RoomWorkspace from "./room-workspace";

/** Signed-in members get the room; invitees get their invite. */
export default function RoomPage({
    roomId,
    problem,
}: {
    roomId: string;
    problem: Problem | null;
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
                    <Link href="/sign-in">Sign in</Link>
                </Button>
            </Centered>
        );
    }
    if (room.error?.data?.code === "NOT_FOUND") {
        return <Invitation roomId={roomId} />;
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

export function Centered({ children }: { children: React.ReactNode }) {
    return (
        <div className="flex h-dvh flex-col items-center justify-center gap-4 px-4 pt-16 text-center md:pt-[10vh]">
            {children}
        </div>
    );
}
