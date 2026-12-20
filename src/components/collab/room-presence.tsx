"use client";

import { useState } from "react";
import { Crown, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "~/components/ui/popover";
import { cn } from "~/lib/utils";
import { api } from "~/trpc/react";
import type { CollabStatus } from "./use-collab-document";
import { colorFor, type Peer } from "./presence";

const STATUS_LABELS: Partial<Record<CollabStatus, string>> = {
    connecting: "Connecting…",
    reconnecting: "Reconnecting…",
    unavailable: "Live editing unavailable",
};

/**
 * The room's members: coloured (matching their cursor) when connected,
 * grey when not, with a crown on whoever has host control.
 */
export function RoomPresence({
    members,
    peers,
    host,
    status,
}: {
    members: { userId: string; name: string }[];
    peers: Peer[];
    host: string | undefined;
    status: CollabStatus;
}) {
    const online = new Set(peers.map((p) => p.userId));
    const label = STATUS_LABELS[status];
    return (
        <div className="flex items-center gap-3">
            {label && (
                <span className="text-muted-foreground text-xs">{label}</span>
            )}
            <ul className="flex items-center -space-x-1.5" aria-label="Members">
                {members.map((member) => {
                    const here = online.has(member.userId);
                    return (
                        <li
                            key={member.userId}
                            title={`${member.name}${member.userId === host ? " (host)" : ""}${here ? "" : " (away)"}`}
                            className={cn(
                                "border-background relative flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-semibold text-white",
                                !here && "opacity-40",
                            )}
                            style={{
                                backgroundColor: here
                                    ? colorFor(member.userId)
                                    : "#888",
                            }}
                        >
                            {member.name.slice(0, 1).toUpperCase()}
                            {member.userId === host && (
                                <Crown
                                    className="absolute -top-2.5 h-3.5 w-3.5 text-amber-500"
                                    aria-label="Host"
                                />
                            )}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

/** Invites someone to the room by their exact username or email. */
export function InviteButton({ roomId }: { roomId: string }) {
    const [open, setOpen] = useState(false);
    const [identifier, setIdentifier] = useState("");
    const utils = api.useUtils();
    const invite = api.collab.invite.useMutation({
        onSuccess: async (result) => {
            toast(`Invited ${result.name}.`);
            setIdentifier("");
            setOpen(false);
            await utils.collab.get.invalidate({ roomId });
        },
        onError: (error) => toast.error(error.message),
    });

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button variant="outline" size="sm">
                    <UserPlus className="h-4 w-4" />
                    Invite
                </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72">
                <form
                    className="flex flex-col gap-2"
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (identifier.trim()) {
                            invite.mutate({ roomId, identifier });
                        }
                    }}
                >
                    <label className="text-sm font-medium" htmlFor="invitee">
                        Username or email
                    </label>
                    <Input
                        id="invitee"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="@username"
                        autoComplete="off"
                    />
                    <Button type="submit" size="sm" disabled={invite.isPending}>
                        {invite.isPending ? "Inviting…" : "Send invite"}
                    </Button>
                    <p className="text-muted-foreground text-xs">
                        They&apos;ll get a notification with a link to join.
                    </p>
                </form>
            </PopoverContent>
        </Popover>
    );
}
