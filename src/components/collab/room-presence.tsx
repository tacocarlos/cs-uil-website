"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Copy, Crown, Download, UserPlus } from "lucide-react";
import { toast } from "sonner";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from "~/components/ui/sheet";
import {
    RULE_CHOICES,
    RULE_SWITCHES,
    RULESET_LABELS,
    type ChoiceRule,
    type RoomPermissions,
    type SwitchRule,
} from "~/lib/collab/rulesets";
import { Switch } from "~/components/ui/switch";
import { cn } from "~/lib/utils";
import { api, type RouterOutputs } from "~/trpc/react";
import type { CollabStatus } from "./use-collab-document";
import { colorFor, type Peer } from "./presence";
import type { SaveCopyActions } from "./save-copy-dialog";

type Room = RouterOutputs["collab"]["get"];

const STATUS_LABELS: Partial<Record<CollabStatus, string>> = {
    connecting: "Connecting…",
    reconnecting: "Reconnecting…",
    unavailable: "Live editing unavailable",
};

/**
 * The room's members, coloured (matching their cursor) when connected and
 * grey when not, with a crown on whoever has host control. Opens the
 * members panel.
 */
export function RoomPresence({
    room,
    me,
    peers,
    host,
    status,
    can,
    copies,
}: {
    room: Room;
    me: string;
    peers: Peer[];
    host: string | undefined;
    status: CollabStatus;
    /** From live host control. */
    can: RoomPermissions;
    copies: SaveCopyActions;
}) {
    const online = new Set(peers.map((p) => p.userId));
    const label = STATUS_LABELS[status];
    return (
        <div className="flex items-center gap-3">
            {label && (
                <span className="text-muted-foreground text-xs">{label}</span>
            )}
            <Sheet>
                <SheetTrigger asChild>
                    <button
                        type="button"
                        className="hover:bg-accent flex items-center gap-2 rounded-md px-1.5 py-1"
                        title="Members and rules"
                    >
                        <ul
                            className="flex items-center -space-x-1.5"
                            aria-label="Members"
                        >
                            {room.members.map((member) => (
                                <li key={member.userId}>
                                    <Avatar
                                        member={member}
                                        here={online.has(member.userId)}
                                        isHost={member.userId === host}
                                    />
                                </li>
                            ))}
                        </ul>
                        {can.invite && (
                            <UserPlus className="text-muted-foreground h-4 w-4" />
                        )}
                    </button>
                </SheetTrigger>
                <SheetContent className="flex flex-col gap-0 overflow-y-auto">
                    <SheetHeader>
                        <SheetTitle>{room.name}</SheetTitle>
                        <SheetDescription>
                            {RULESET_LABELS[room.ruleset]} room ·{" "}
                            {room.members.length} of{" "}
                            {room.rules.maxParticipants} people
                        </SheetDescription>
                    </SheetHeader>
                    <MembersPanel
                        room={room}
                        me={me}
                        online={online}
                        host={host}
                        can={can}
                        copies={copies}
                    />
                </SheetContent>
            </Sheet>
        </div>
    );
}

function Avatar({
    member,
    here,
    isHost,
}: {
    member: { userId: string; name: string };
    here: boolean;
    isHost: boolean;
}) {
    return (
        <span
            title={`${member.name}${isHost ? " (host)" : ""}${here ? "" : " (away)"}`}
            className={cn(
                "border-background relative flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-semibold text-white",
                !here && "opacity-40",
            )}
            style={{ backgroundColor: here ? colorFor(member.userId) : "#888" }}
        >
            {member.name.slice(0, 1).toUpperCase()}
            {isHost && (
                <Crown
                    className="absolute -top-2.5 h-3.5 w-3.5 text-amber-500"
                    aria-label="Host"
                />
            )}
        </span>
    );
}

function MembersPanel({
    room,
    me,
    online,
    host,
    can,
    copies,
}: {
    room: Room;
    me: string;
    online: Set<string>;
    host: string | undefined;
    can: RoomPermissions;
    copies: SaveCopyActions;
}) {
    const utils = api.useUtils();
    const refresh = () => utils.collab.get.invalidate({ roomId: room.id });
    const onError = (error: { message: string }) => toast.error(error.message);
    const remove = api.collab.removeMember.useMutation({
        onSuccess: refresh,
        onError,
    });
    const revoke = api.collab.revokeInvite.useMutation({
        onSuccess: refresh,
        onError,
    });
    const restore = api.collab.restoreInvite.useMutation({
        onSuccess: refresh,
        onError,
    });
    const busy = remove.isPending || revoke.isPending || restore.isPending;
    const pending = room.invites.filter((i) => i.status === "pending");
    const revoked = room.invites.filter((i) => i.status === "revoked");

    return (
        <div className="flex flex-col gap-6 px-4 pb-6">
            {can.invite && (
                <>
                    {room.rules.join === "invited" && (
                        <JoinLinkSection room={room} can={can} />
                    )}
                    <InviteFriends room={room} />
                    <InviteForm roomId={room.id} />
                </>
            )}

            <Section title="Members">
                {room.members.map((member) => {
                    const notes = [
                        member.userId === me && "you",
                        member.userId === room.hostId && "started the room",
                        member.userId === host && "host",
                        !online.has(member.userId) && "away",
                    ].filter(Boolean);
                    return (
                        <Row
                            key={member.userId}
                            start={
                                <Avatar
                                    member={member}
                                    here={online.has(member.userId)}
                                    isHost={member.userId === host}
                                />
                            }
                            name={member.name}
                            note={notes.join(" · ")}
                        >
                            {can.manageMembers &&
                                member.userId !== me &&
                                member.userId !== room.hostId && (
                                    <Confirm
                                        title={`Remove ${member.name}?`}
                                        description="They'll be disconnected and lose access to the room and its code. You can undo this from the invites below."
                                        action="Remove"
                                        onConfirm={() =>
                                            remove.mutate({
                                                roomId: room.id,
                                                userId: member.userId,
                                            })
                                        }
                                    >
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            disabled={busy}
                                        >
                                            Remove
                                        </Button>
                                    </Confirm>
                                )}
                        </Row>
                    );
                })}
            </Section>

            {can.manageMembers && pending.length > 0 && (
                <Section title="Invited">
                    {pending.map((invite) => (
                        <Row
                            key={invite.userId}
                            name={invite.name}
                            note="hasn't answered yet"
                        >
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                onClick={() =>
                                    revoke.mutate({
                                        roomId: room.id,
                                        userId: invite.userId,
                                    })
                                }
                            >
                                Revoke
                            </Button>
                        </Row>
                    ))}
                </Section>
            )}

            {can.manageMembers && revoked.length > 0 && (
                <Section title="Revoked or removed">
                    {revoked.map((invite) => (
                        <Row
                            key={invite.userId}
                            name={invite.name}
                            note="can't join"
                        >
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                title="Invite them again"
                                onClick={() =>
                                    restore.mutate({
                                        roomId: room.id,
                                        userId: invite.userId,
                                    })
                                }
                            >
                                Undo
                            </Button>
                        </Row>
                    ))}
                </Section>
            )}

            <Section title="Rules">
                <RulesSummary rules={room.rules} />
            </Section>

            <div className="flex flex-col gap-2">
                {copies.allowed && (
                    <Button variant="outline" onClick={() => copies.offer()}>
                        <Download />
                        Save a copy to my editor
                    </Button>
                )}
                <LeaveOrDelete room={room} me={me} copies={copies} />
            </div>
        </div>
    );
}

function LinkSection({ children }: { children: ReactNode }) {
    return (
        <section className="flex flex-col gap-2">
            <h3 className="text-muted-foreground text-xs font-semibold uppercase">
                Join link
            </h3>
            {children}
        </section>
    );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-2">
            <h3 className="text-muted-foreground text-xs font-semibold uppercase">
                {title}
            </h3>
            <ul className="flex flex-col gap-1">{children}</ul>
        </section>
    );
}

function Row({
    start,
    name,
    note,
    children,
}: {
    start?: ReactNode;
    name: string;
    note?: string;
    children?: ReactNode;
}) {
    return (
        <li className="flex min-h-9 items-center gap-3">
            {start}
            <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{name}</p>
                {note && (
                    <p className="text-muted-foreground text-xs">{note}</p>
                )}
            </div>
            {children}
        </li>
    );
}

function RulesSummary({ rules }: { rules: Room["rules"] }) {
    return (
        <>
            {(Object.keys(RULE_CHOICES) as ChoiceRule[]).map((rule) => {
                const { label, options } = RULE_CHOICES[rule];
                return (
                    <li key={rule} className="flex justify-between text-sm">
                        <span className="text-muted-foreground">{label}</span>
                        <span>
                            {(options as Record<string, string>)[rules[rule]]}
                        </span>
                    </li>
                );
            })}
            {(Object.keys(RULE_SWITCHES) as SwitchRule[]).map((rule) => (
                <li key={rule} className="flex justify-between text-sm">
                    <span className="text-muted-foreground">
                        {RULE_SWITCHES[rule]}
                    </span>
                    <span>{rules[rule] ? "On" : "Off"}</span>
                </li>
            ))}
        </>
    );
}

/** Leave the room, or delete it for everyone if you started it. */
function LeaveOrDelete({
    room,
    me,
    copies,
}: {
    room: Room;
    me: string;
    copies: SaveCopyActions;
}) {
    const router = useRouter();
    const utils = api.useUtils();
    const [keepCopy, setKeepCopy] = useState(true);
    const done = async () => {
        await utils.collab.listMine.invalidate();
        router.push("/rooms");
    };
    const onError = (error: { message: string }) => toast.error(error.message);
    // Leaving offers a copy of the work before going.
    const leave = api.collab.leave.useMutation({
        onSuccess: () => copies.offer(() => void done()),
        onError,
    });
    const remove = api.collab.delete.useMutation({ onSuccess: done, onError });
    const isCreator = room.hostId === me;

    return isCreator ? (
        <Confirm
            title="Delete this room?"
            description="Everyone is disconnected, and the room and its code are deleted. Submissions already made still count."
            action="Delete room"
            onConfirm={async () => {
                copies.markDeleting();
                if (copies.allowed && keepCopy) await copies.saveNow();
                remove.mutate({ roomId: room.id });
            }}
            extra={
                copies.allowed && (
                    <div className="flex items-center justify-between gap-4">
                        <Label htmlFor="delete-keep-copy">
                            Save a copy to my editor
                        </Label>
                        <Switch
                            id="delete-keep-copy"
                            checked={keepCopy}
                            onCheckedChange={setKeepCopy}
                        />
                    </div>
                )
            }
        >
            <Button variant="destructive" disabled={remove.isPending}>
                Delete room
            </Button>
        </Confirm>
    ) : (
        <Confirm
            title="Leave this room?"
            description="You'll need a new invite to come back."
            action="Leave"
            onConfirm={() => leave.mutate({ roomId: room.id })}
        >
            <Button variant="outline" disabled={leave.isPending}>
                Leave room
            </Button>
        </Confirm>
    );
}

function Confirm({
    title,
    description,
    action,
    onConfirm,
    extra,
    children,
}: {
    title: string;
    description: string;
    action: string;
    onConfirm: () => void | Promise<void>;
    /** More choices, under the description. */
    extra?: ReactNode;
    children: ReactNode;
}) {
    return (
        <AlertDialog>
            <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{title}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {description}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                {extra}
                <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={() => void onConfirm()}>
                        {action}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

/**
 * The room's join link: anyone signed in who opens it can join (until the
 * room is full). The host can reset it, so copies already shared stop
 * working, or turn it off.
 */
function JoinLinkSection({ room, can }: { room: Room; can: RoomPermissions }) {
    const utils = api.useUtils();
    const joinLink = api.collab.joinLink.useMutation({
        onSuccess: async (result, input) => {
            await utils.collab.get.invalidate({ roomId: room.id });
            if (input.action === "create" && result.code) {
                await copy(result.code);
            } else if (input.action === "reset") {
                toast("Made a new link. The old one no longer works.");
            } else if (input.action === "disable") {
                toast("Turned the join link off.");
            }
        },
        onError: (error) => toast.error(error.message),
    });

    const urlFor = (code: string) =>
        `${window.location.origin}/rooms/${room.id}?join=${code}`;
    async function copy(code: string) {
        try {
            await navigator.clipboard.writeText(urlFor(code));
            toast("Copied the join link.");
        } catch {
            toast.error("Couldn't copy. Select the link and copy it instead.");
        }
    }

    if (!room.joinCode) {
        return (
            <LinkSection>
                <p className="text-muted-foreground text-xs">
                    Anyone signed in who opens the link can join, until the room
                    is full.
                </p>
                <Button
                    variant="outline"
                    size="sm"
                    className="self-start"
                    disabled={joinLink.isPending}
                    onClick={() =>
                        joinLink.mutate({ roomId: room.id, action: "create" })
                    }
                >
                    <Copy />
                    Copy join link
                </Button>
            </LinkSection>
        );
    }

    const code = room.joinCode;
    return (
        <LinkSection>
            <div className="flex gap-2">
                <Input
                    readOnly
                    value={urlFor(code)}
                    aria-label="Join link"
                    onFocus={(e) => e.currentTarget.select()}
                />
                <Button
                    variant="outline"
                    size="icon"
                    aria-label="Copy join link"
                    onClick={() => void copy(code)}
                >
                    <Copy />
                </Button>
            </div>
            <p className="text-muted-foreground text-xs">
                Anyone signed in who opens it can join, until the room is full.
            </p>
            {can.manageMembers && (
                <div className="flex gap-2">
                    <Button
                        variant="ghost"
                        size="sm"
                        disabled={joinLink.isPending}
                        onClick={() =>
                            joinLink.mutate({
                                roomId: room.id,
                                action: "reset",
                            })
                        }
                    >
                        Reset link
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        disabled={joinLink.isPending}
                        onClick={() =>
                            joinLink.mutate({
                                roomId: room.id,
                                action: "disable",
                            })
                        }
                    >
                        Turn off
                    </Button>
                </div>
            )}
        </LinkSection>
    );
}

/** One-click invites for the caller's friends who aren't in the room yet. */
function InviteFriends({ room }: { room: Room }) {
    const friends = api.friend.list.useQuery();
    const utils = api.useUtils();
    const [invited, setInvited] = useState<Set<string>>(new Set());
    const invite = api.collab.invite.useMutation({
        onSuccess: async (result, input) => {
            toast(
                result.status === "already-invited"
                    ? `${result.name} is already invited.`
                    : `Invited ${result.name}.`,
            );
            if ("userId" in input) {
                setInvited((prev) => new Set(prev).add(input.userId));
            }
            await utils.collab.get.invalidate({ roomId: room.id });
        },
        onError: (error) => toast.error(error.message),
    });

    const inRoom = new Set(room.members.map((m) => m.userId));
    const pending = new Set(
        room.invites.filter((i) => i.status === "pending").map((i) => i.userId),
    );
    const available = (friends.data?.friends ?? []).filter(
        (f) => !inRoom.has(f.userId),
    );
    if (available.length === 0) return null;

    return (
        <Section title="Invite friends">
            {available.map((friend) => {
                const sent =
                    pending.has(friend.userId) || invited.has(friend.userId);
                return (
                    <Row
                        key={friend.userId}
                        start={<Avatar member={friend} here isHost={false} />}
                        name={friend.name}
                        note={
                            friend.username ? `@${friend.username}` : undefined
                        }
                    >
                        <Button
                            variant={sent ? "ghost" : "outline"}
                            size="sm"
                            disabled={sent || invite.isPending}
                            onClick={() =>
                                invite.mutate({
                                    roomId: room.id,
                                    userId: friend.userId,
                                })
                            }
                        >
                            {sent ? "Invited" : "Invite"}
                        </Button>
                    </Row>
                );
            })}
        </Section>
    );
}

/** Invites someone to the room by their exact username or email. */
function InviteForm({ roomId }: { roomId: string }) {
    const [identifier, setIdentifier] = useState("");
    const utils = api.useUtils();
    const invite = api.collab.invite.useMutation({
        onSuccess: async (result) => {
            toast(`Invited ${result.name}.`);
            setIdentifier("");
            await utils.collab.get.invalidate({ roomId });
        },
        onError: (error) => toast.error(error.message),
    });

    return (
        <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
                e.preventDefault();
                if (identifier.trim()) invite.mutate({ roomId, identifier });
            }}
        >
            <label className="text-sm font-medium" htmlFor="invitee">
                Or invite anyone by username or email
            </label>
            <div className="flex gap-2">
                <Input
                    id="invitee"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="@username"
                    autoComplete="off"
                />
                <Button type="submit" disabled={invite.isPending}>
                    {invite.isPending ? "Inviting…" : "Invite"}
                </Button>
            </div>
            <p className="text-muted-foreground text-xs">
                They&apos;ll get a notification with a link to join.
            </p>
        </form>
    );
}
