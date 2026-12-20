"use client";

import { Users } from "lucide-react";
import { Button } from "~/components/ui/button";
import { StartRoomDialog } from "./start-room-dialog";

/** Starts a room for this problem (after choosing its rules) and opens it. */
export function StartRoomButton({ problemId }: { problemId: number }) {
    return (
        <StartRoomDialog problemId={problemId}>
            <Button
                variant="outline"
                size="sm"
                title="Solve this problem together with teammates you invite"
            >
                <Users className="h-4 w-4" />
                Start a room
            </Button>
        </StartRoomDialog>
    );
}
