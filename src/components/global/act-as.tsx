"use client";

import { useCallback, useEffect, useState } from "react";
import { UserCog } from "lucide-react";
import { toast } from "sonner";
import { actAs, useSession } from "auth-client";
import { Button } from "~/components/ui/button";
import { api } from "~/trpc/react";

/** Starts acting as a user, then opens their dashboard. */
export function ActAsButton({
    userId,
    name,
    variant = "ghost",
}: {
    userId: string;
    name: string;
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
            aria-label={`Act as ${name}`}
            onClick={() => void start()}
        >
            {starting ? "Switching…" : "Act as"}
        </Button>
    );
}

/**
 * In the navbar while acting as someone: who, whether only
 * practice problems work, and the way back. Goes back by itself when time runs out.
 * Not floating over the page, where it would cover the editor's buttons.
 */
export function ActingBanner() {
    const { data: session } = useSession();
    const { data: acting } = api.user.getActing.useQuery(undefined, {
        enabled: !!session?.session.impersonatedBy,
    });
    const [stopping, setStopping] = useState(false);
    const practiceOnly = acting?.practiceOnly;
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
                : practiceOnly
                  ? "/dashboard/teacher"
                  : "/admin/users",
        );
    }, [practiceOnly]);

    useEffect(() => {
        if (endsAt === undefined) return;
        const timer = setTimeout(() => void stop(), endsAt - Date.now());
        return () => clearTimeout(timer);
    }, [endsAt, stop]);

    if (!acting) return null;
    return (
        <div
            role="status"
            title={`Acting as ${acting.userName}${acting.practiceOnly ? ": only practice problems and the online editor work" : ""}`}
            className="bg-primary text-primary-foreground flex min-w-0 items-center gap-2 rounded-full py-1 pr-1 pl-3 text-sm"
        >
            <UserCog className="h-4 w-4 shrink-0" />
            {/* Hidden where the navbar has no room for it. */}
            <span className="hidden min-w-0 truncate sm:inline md:hidden xl:inline">
                Acting as <strong>{acting.userName}</strong>
                {acting.practiceOnly && (
                    <span className="hidden 2xl:inline"> (practice only)</span>
                )}
            </span>
            <Button
                size="sm"
                variant="secondary"
                className="h-7 shrink-0 rounded-full"
                disabled={stopping}
                onClick={() => void stop()}
            >
                {stopping ? "Stopping…" : "Stop"}
            </Button>
        </div>
    );
}
