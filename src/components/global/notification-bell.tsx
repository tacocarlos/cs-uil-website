"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { Bell, X } from "lucide-react";
import { useSession } from "auth-client";
import { Button } from "~/components/ui/button";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "~/components/ui/popover";
import { cn } from "~/lib/utils";
import { api, type RouterOutputs } from "~/trpc/react";

type AlertItem = RouterOutputs["alert"]["list"][number];

/** How often the unread count is refreshed while the tab is visible. */
const POLL_MS = 30_000;

/**
 * The signed-in user's notifications: a bell with an unread badge that opens
 * a list. Renders nothing when signed out.
 */
export function NotificationBell() {
    const { data: session } = useSession();
    const [open, setOpen] = useState(false);
    const router = useRouter();
    const utils = api.useUtils();

    const { data: unread = 0 } = api.alert.unreadCount.useQuery(undefined, {
        enabled: !!session,
        refetchInterval: POLL_MS,
    });
    const { data: alerts, isLoading } = api.alert.list.useQuery(undefined, {
        // Fetched when opened, and again when new ones arrive.
        enabled: !!session && open,
    });

    const refresh = () => utils.alert.invalidate();
    const markRead = api.alert.markRead.useMutation({ onSettled: refresh });
    const dismiss = api.alert.dismiss.useMutation({ onSettled: refresh });

    if (!session) return null;

    function openAlert(item: AlertItem) {
        if (!item.readAt) markRead.mutate({ ids: [item.id] });
        if (item.redirectUrl) {
            setOpen(false);
            router.push(item.redirectUrl);
        }
    }

    const label =
        unread > 0 ? `Notifications, ${unread} unread` : "Notifications";

    return (
        <Popover
            open={open}
            onOpenChange={(next) => {
                setOpen(next);
                if (next) void utils.alert.list.invalidate();
            }}
        >
            <PopoverTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label={label}
                    className="relative"
                >
                    <Bell className="h-5 w-5" />
                    {unread > 0 && (
                        <span className="bg-destructive absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-semibold text-white">
                            {unread > 99 ? "99+" : unread}
                        </span>
                    )}
                </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 p-0">
                <div className="flex items-center justify-between border-b px-4 py-2">
                    <p className="text-sm font-semibold">Notifications</p>
                    <Button
                        variant="link"
                        size="sm"
                        className="h-auto p-0 text-xs"
                        disabled={unread === 0 || markRead.isPending}
                        onClick={() => markRead.mutate({})}
                    >
                        Mark all as read
                    </Button>
                </div>
                <div className="max-h-96 overflow-y-auto">
                    {isLoading ? (
                        <p className="text-muted-foreground p-4 text-sm">
                            Loading…
                        </p>
                    ) : !alerts?.length ? (
                        <p className="text-muted-foreground p-4 text-sm">
                            No notifications.
                        </p>
                    ) : (
                        <ul className="divide-y">
                            {alerts.map((item) => (
                                <li
                                    key={item.id}
                                    className={cn(
                                        "group flex items-start gap-2 px-4 py-3",
                                        !item.readAt && "bg-accent/40",
                                    )}
                                >
                                    <button
                                        type="button"
                                        className="min-w-0 flex-1 text-left"
                                        onClick={() => openAlert(item)}
                                    >
                                        <p
                                            className={cn(
                                                "text-sm break-words",
                                                !item.readAt && "font-medium",
                                            )}
                                        >
                                            {item.content}
                                        </p>
                                        <p className="text-muted-foreground mt-1 text-xs">
                                            {formatDistanceToNow(
                                                item.createdAt,
                                                { addSuffix: true },
                                            )}
                                        </p>
                                    </button>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-6 w-6 shrink-0"
                                        aria-label="Dismiss notification"
                                        onClick={() =>
                                            dismiss.mutate({ id: item.id })
                                        }
                                    >
                                        <X className="h-3.5 w-3.5" />
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            </PopoverContent>
        </Popover>
    );
}
