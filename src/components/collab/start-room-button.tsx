"use client";

import { useRouter } from "next/navigation";
import { Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import { api } from "~/trpc/react";

/** Starts a Practice room for this problem and opens it. */
export function StartRoomButton({ problemId }: { problemId: number }) {
    const router = useRouter();
    const create = api.collab.create.useMutation({
        onSuccess: (room) => router.push(`/rooms/${room.id}`),
        onError: (error) => toast.error(error.message),
    });
    return (
        <Button
            variant="outline"
            size="sm"
            disabled={create.isPending}
            onClick={() => create.mutate({ ruleset: "practice", problemId })}
            title="Solve this problem together with teammates you invite"
        >
            <Users className="h-4 w-4" />
            Start a room
        </Button>
    );
}
