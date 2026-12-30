"use client";

import { useCallback, useEffect, useState } from "react";
import { Eye, UserCog } from "lucide-react";
import { toast } from "sonner";
import { actAs, useSession } from "auth-client";
import { Button } from "~/components/ui/button";
import { api } from "~/trpc/react";

/** Starts acting as a user, then opens their dashboard. */
export function ActAsButton({
    userId,
    name,
    label = "Act as",
    variant = "ghost",
}: {
    userId: string;
    name: string;
    label?: string;
    variant?: "ghost" | "outline";
}) {
    const [starting, setStarting] = useState(false);

    async function start() {
        setStarting(true);
        const { error } = await actAs.start({ userId });
        if (error) {
            setStarting(false);
            toast.error(error.message ?? `Couldn't act as ${name}`);
            return;
        }
        // A full page load, so nothing of the previous user's stays cached.
        window.location.assign("/dashboard");
    }

    return (
        <Button
            variant={variant}
            size="sm"
            disabled={starting}
            aria-label={`${label} ${name}`}
            onClick={() => void start()}
        >
            {starting ? "Switching…" : label}
        </Button>
    );
}

/**
 * Shown on every page while acting as someone: who, whether changes are
 * possible, and the way back. Goes back by itself when time runs out.
 */
export function ActingBanner() {
    const { data: session } = useSession();
    const { data: acting } = api.user.getActing.useQuery(undefined, {
        enabled: !!session?.session.impersonatedBy,
    });
    const [stopping, setStopping] = useState(false);
    const viewOnly = acting?.viewOnly;
    const endsAt = acting?.expiresAt.getTime();

    const stop = useCallback(async () => {
        setStopping(true);
        const { data, error } = await actAs.stop();
        if (error) {
            setStopping(false);
            toast.error(error.message ?? "Couldn't stop acting as them");
            return;
        }
        window.location.assign(
            !data.restored
                ? "/sign-in"
                : viewOnly
                  ? "/dashboard/teacher"
                  : "/admin/users",
        );
    }, [viewOnly]);

    useEffect(() => {
        if (endsAt === undefined) return;
        const timer = setTimeout(() => void stop(), endsAt - Date.now());
        return () => clearTimeout(timer);
    }, [endsAt, stop]);

    if (!acting) return null;
    const Icon = acting.viewOnly ? Eye : UserCog;
    return (
        // Above the full-screen editor (z-50).
        <div
            role="status"
            className="bg-primary text-primary-foreground fixed bottom-4 left-1/2 z-[60] flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-full py-2 pr-2 pl-4 text-sm shadow-lg"
        >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="min-w-0 truncate">
                {acting.viewOnly ? "Viewing as " : "Acting as "}
                <strong>{acting.userName}</strong>
                {acting.viewOnly && " (view only)"}
            </span>
            <Button
                size="sm"
                variant="secondary"
                className="shrink-0 rounded-full"
                disabled={stopping}
                onClick={() => void stop()}
            >
                {stopping ? "Stopping…" : "Stop"}
            </Button>
        </div>
    );
}
