"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { Check, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "auth-client";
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
import { colorFor } from "~/components/collab/presence";
import { api, type RouterOutputs } from "~/trpc/react";

type Person = { userId: string; name: string; username: string | null };
type Relation = RouterOutputs["friend"]["classmates"][number]["relation"];

/** Friends, friend requests, and the students at your school to add. */
export default function FriendsPage() {
    const { data: session, isPending } = useSession();
    if (isPending) return null;
    if (!session) {
        return (
            <main className="mx-auto max-w-2xl px-4 pt-24">
                <p>
                    <Link href="/sign-in" className="underline">
                        Sign in
                    </Link>{" "}
                    to add friends.
                </p>
            </main>
        );
    }
    return <Friends />;
}

function useFriendActions() {
    const utils = api.useUtils();
    const refresh = () => utils.friend.invalidate();
    const onError = (error: { message: string }) => toast.error(error.message);
    const request = api.friend.request.useMutation({
        onSuccess: async ({ result, name }) => {
            const them = name ?? "them";
            toast(
                {
                    accepted: `You and ${name ?? "they"} are now friends.`,
                    "already-friends": `You're already friends with ${them}.`,
                    "already-requested": `You've already asked ${them}.`,
                    requested: `Friend request sent${name ? ` to ${name}` : ""}.`,
                }[result],
            );
            await refresh();
        },
        onError,
    });
    const respond = api.friend.respond.useMutation({
        onSuccess: refresh,
        onError,
    });
    const cancel = api.friend.cancel.useMutation({
        onSuccess: refresh,
        onError,
    });
    const remove = api.friend.remove.useMutation({
        onSuccess: refresh,
        onError,
    });
    const busy =
        request.isPending ||
        respond.isPending ||
        cancel.isPending ||
        remove.isPending;
    return { request, respond, cancel, remove, busy };
}

function Friends() {
    const friends = api.friend.list.useQuery();
    const classmates = api.friend.classmates.useQuery();
    const actions = useFriendActions();
    const [filter, setFilter] = useState("");

    const incoming = friends.data?.incoming ?? [];
    const outgoing = friends.data?.outgoing ?? [];
    const query = filter.trim().toLowerCase();
    const shown = (classmates.data ?? []).filter(
        (s) =>
            !query ||
            s.name.toLowerCase().includes(query) ||
            s.username?.toLowerCase().includes(query),
    );

    return (
        <main className="mx-auto flex max-w-2xl flex-col gap-8 px-4 pt-24 pb-12">
            <div>
                <h1 className="text-2xl font-bold">Friends</h1>
                <p className="text-muted-foreground text-sm">
                    Friends are quick to invite to a room.
                </p>
            </div>

            {incoming.length > 0 && (
                <Section title="Friend requests">
                    {incoming.map((p) => (
                        <PersonRow key={p.userId} person={p}>
                            <Button
                                size="sm"
                                disabled={actions.busy}
                                onClick={() =>
                                    actions.respond.mutate({
                                        userId: p.userId,
                                        accept: true,
                                    })
                                }
                            >
                                Accept
                            </Button>
                            <Button
                                size="sm"
                                variant="ghost"
                                disabled={actions.busy}
                                onClick={() =>
                                    actions.respond.mutate({
                                        userId: p.userId,
                                        accept: false,
                                    })
                                }
                            >
                                Decline
                            </Button>
                        </PersonRow>
                    ))}
                </Section>
            )}

            <AddByIdentifier actions={actions} />

            <Section title="Your friends">
                {friends.isLoading ? (
                    <Empty>Loading…</Empty>
                ) : !friends.data?.friends.length ? (
                    <Empty>
                        No friends yet. Add classmates below, or anyone by
                        username or email.
                    </Empty>
                ) : (
                    friends.data.friends.map((p) => (
                        <PersonRow key={p.userId} person={p}>
                            <AlertDialog>
                                <AlertDialogTrigger asChild>
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        disabled={actions.busy}
                                    >
                                        Remove
                                    </Button>
                                </AlertDialogTrigger>
                                <AlertDialogContent>
                                    <AlertDialogHeader>
                                        <AlertDialogTitle>
                                            Remove {p.name} from your friends?
                                        </AlertDialogTitle>
                                        <AlertDialogDescription>
                                            They won&apos;t be told. Either of
                                            you can send a new request later.
                                        </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter>
                                        <AlertDialogCancel>
                                            Cancel
                                        </AlertDialogCancel>
                                        <AlertDialogAction
                                            onClick={() =>
                                                actions.remove.mutate({
                                                    userId: p.userId,
                                                })
                                            }
                                        >
                                            Remove
                                        </AlertDialogAction>
                                    </AlertDialogFooter>
                                </AlertDialogContent>
                            </AlertDialog>
                        </PersonRow>
                    ))
                )}
            </Section>

            {outgoing.length > 0 && (
                <Section title="Sent requests">
                    {outgoing.map((p) => (
                        <PersonRow
                            key={p.userId}
                            person={p}
                            note={
                                p.askAgainAt
                                    ? `Not accepted. You can ask again after ${format(p.askAgainAt, "MMMM d")}.`
                                    : "Waiting for them to answer"
                            }
                        >
                            {!p.askAgainAt && (
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={actions.busy}
                                    onClick={() =>
                                        actions.cancel.mutate({
                                            userId: p.userId,
                                        })
                                    }
                                >
                                    Cancel
                                </Button>
                            )}
                        </PersonRow>
                    ))}
                </Section>
            )}

            <Section
                title="Your school"
                action={
                    (classmates.data?.length ?? 0) > 8 && (
                        <Input
                            value={filter}
                            onChange={(e) => setFilter(e.target.value)}
                            placeholder="Filter by name"
                            className="h-8 w-48"
                            aria-label="Filter students by name"
                        />
                    )
                }
            >
                {classmates.isLoading ? (
                    <Empty>Loading…</Empty>
                ) : !classmates.data?.length ? (
                    <Empty>
                        No other students at your school yet.{" "}
                        <Link href="/join" className="underline">
                            Join a school
                        </Link>{" "}
                        to see your classmates.
                    </Empty>
                ) : shown.length === 0 ? (
                    <Empty>Nobody matches “{filter}”.</Empty>
                ) : (
                    shown.map((s) => (
                        <PersonRow key={s.userId} person={s}>
                            <RelationAction
                                person={s}
                                relation={s.relation}
                                actions={actions}
                            />
                        </PersonRow>
                    ))
                )}
            </Section>
        </main>
    );
}

/** The button(s) for a classmate, depending on where you stand. */
function RelationAction({
    person,
    relation,
    actions,
}: {
    person: Person;
    relation: Relation;
    actions: ReturnType<typeof useFriendActions>;
}) {
    switch (relation.kind) {
        case "friends":
            return (
                <span className="text-muted-foreground flex items-center gap-1 text-sm">
                    <Check className="h-4 w-4" /> Friends
                </span>
            );
        case "outgoing":
            return (
                <Button
                    size="sm"
                    variant="ghost"
                    disabled={actions.busy}
                    title="Cancel your request"
                    onClick={() =>
                        actions.cancel.mutate({ userId: person.userId })
                    }
                >
                    Requested · Cancel
                </Button>
            );
        case "incoming":
            return (
                <Button
                    size="sm"
                    disabled={actions.busy}
                    onClick={() =>
                        actions.respond.mutate({
                            userId: person.userId,
                            accept: true,
                        })
                    }
                >
                    Accept request
                </Button>
            );
        case "declined":
            return (
                <span
                    className="text-muted-foreground text-xs"
                    title={`You can ask again after ${format(relation.askAgainAt, "MMMM d")}`}
                >
                    Not accepted
                </span>
            );
        case "none":
            return (
                <Button
                    size="sm"
                    variant="outline"
                    disabled={actions.busy}
                    onClick={() =>
                        actions.request.mutate({ userId: person.userId })
                    }
                >
                    <UserPlus className="h-4 w-4" />
                    Add friend
                </Button>
            );
    }
}

function AddByIdentifier({
    actions,
}: {
    actions: ReturnType<typeof useFriendActions>;
}) {
    const [identifier, setIdentifier] = useState("");
    return (
        <section className="flex flex-col gap-2">
            <label htmlFor="friend-identifier" className="text-sm font-medium">
                Add someone by username or email
            </label>
            <form
                className="flex gap-2"
                onSubmit={(e) => {
                    e.preventDefault();
                    if (!identifier.trim()) return;
                    actions.request.mutate(
                        { identifier },
                        { onSuccess: () => setIdentifier("") },
                    );
                }}
            >
                <Input
                    id="friend-identifier"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="@username or email"
                    autoComplete="off"
                />
                <Button type="submit" disabled={actions.busy}>
                    Send request
                </Button>
            </form>
            <p className="text-muted-foreground text-xs">
                Works for anyone, even at another school. Type their exact
                username or email.
            </p>
        </section>
    );
}

function Section({
    title,
    action,
    children,
}: {
    title: string;
    action?: ReactNode;
    children: ReactNode;
}) {
    return (
        <section className="flex flex-col gap-2">
            <div className="flex min-h-8 items-center justify-between gap-4">
                <h2 className="text-muted-foreground text-xs font-semibold uppercase">
                    {title}
                </h2>
                {action}
            </div>
            <ul className="divide-y rounded-md border">{children}</ul>
        </section>
    );
}

function Empty({ children }: { children: ReactNode }) {
    return (
        <li className="text-muted-foreground px-4 py-3 text-sm">{children}</li>
    );
}

function PersonRow({
    person,
    note,
    children,
}: {
    person: Person;
    note?: string;
    children?: ReactNode;
}) {
    return (
        <li className="flex items-center gap-3 px-4 py-2.5">
            <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white"
                style={{ backgroundColor: colorFor(person.userId) }}
                aria-hidden
            >
                {person.name.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{person.name}</p>
                <p className="text-muted-foreground truncate text-xs">
                    {note ?? (person.username ? `@${person.username}` : "")}
                </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">{children}</div>
        </li>
    );
}
