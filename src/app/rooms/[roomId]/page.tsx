import { getAppProblem } from "~/lib/api/lunaghs";
import type { Problem } from "~/server/db/schema/types";
import { api } from "~/trpc/server";
import RoomPage from "./room-page";

export default async function Page({
    params,
    searchParams,
}: {
    params: Promise<{ roomId: string }>;
    searchParams: Promise<{ join?: string | string[] }>;
}) {
    const { roomId } = await params;
    const { join } = await searchParams;

    // The problem being solved, for members of a problem room. Everyone
    // else (signed out, invited, or not in the room) is handled client-side.
    let problem: Problem | null = null;
    try {
        const room = await api.collab.get({ roomId });
        if (room.problemId !== null) {
            problem = await getAppProblem(room.problemId);
        }
    } catch {
        // Not a member (yet): the client shows the invite or an error.
    }

    return (
        <RoomPage
            roomId={roomId}
            problem={problem}
            joinCode={typeof join === "string" ? join : undefined}
        />
    );
}
