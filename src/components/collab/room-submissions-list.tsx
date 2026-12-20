"use client";

import { formatDistanceToNow } from "date-fns";
import { Check, X } from "lucide-react";
import { api } from "~/trpc/react";
import { countedFor, verdictOf } from "./room-submissions";

/** The room's submissions, newest first: who, the verdict, and who it counted for. */
export function RoomSubmissions({ roomId }: { roomId: string }) {
    const submissions = api.collab.listSubmissions.useQuery({ roomId });

    if (submissions.isLoading) {
        return <p className="text-muted-foreground text-sm">Loading…</p>;
    }
    if (!submissions.data?.length) {
        return (
            <p className="text-muted-foreground text-sm">
                Nothing submitted yet. The host submits for everyone connected.
            </p>
        );
    }
    return (
        <ul className="flex flex-col divide-y">
            {submissions.data.map((s) => (
                <li key={s.id} className="flex gap-3 py-3">
                    {s.accepted ? (
                        <Check className="text-success mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                        <X className="text-destructive mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1 text-sm">
                        <p>
                            <span className="font-medium">{verdictOf(s)}</span>
                            <span className="text-muted-foreground">
                                {" "}
                                · {s.submittedBy} ·{" "}
                                {formatDistanceToNow(s.createdAt, {
                                    addSuffix: true,
                                })}
                            </span>
                        </p>
                        <p className="text-muted-foreground text-xs">
                            {countedFor(s)}
                        </p>
                        {s.compileOutput && (
                            <details className="mt-1">
                                <summary className="text-muted-foreground cursor-pointer text-xs">
                                    Compiler output
                                </summary>
                                <pre className="bg-muted mt-1 max-h-48 overflow-auto rounded p-2 text-xs whitespace-pre-wrap">
                                    {s.compileOutput}
                                </pre>
                            </details>
                        )}
                    </div>
                </li>
            ))}
        </ul>
    );
}
