import { Skeleton } from "~/components/ui/skeleton";
import { cn } from "~/lib/utils";

/**
 * The problem workspace's shape while it loads: the statement column, and
 * on wider screens the editor column (toolbar, editor, I/O, footer). Plain
 * markup, so it renders on the server and before any script runs.
 */
export function WorkspaceColumnsSkeleton({
    className,
}: {
    className?: string;
}) {
    return (
        <div className={cn("flex min-h-0 flex-1", className)}>
            {/* Statement column */}
            <div className="flex w-full flex-col md:w-2/5 md:border-r">
                <div className="flex h-9 items-center gap-4 border-b px-4">
                    <Skeleton className="h-5 w-24" />
                    <Skeleton className="h-5 w-24" />
                </div>
                <div className="space-y-4 p-6">
                    <Skeleton className="h-8 w-2/3" />
                    <Skeleton className="h-4 w-1/3" />
                    <Skeleton className="h-4 w-1/4" />
                    <Skeleton className="mt-8 h-6 w-1/3" />
                    {Array.from({ length: 6 }, (_, i) => (
                        <Skeleton
                            key={i}
                            className={i === 5 ? "h-4 w-1/2" : "h-4 w-full"}
                        />
                    ))}
                    <Skeleton className="mt-8 h-6 w-1/4" />
                    <Skeleton className="h-24 w-full" />
                </div>
            </div>

            {/* Editor column */}
            <div className="hidden min-w-0 flex-1 flex-col md:flex">
                <div className="flex items-center gap-2 p-4">
                    <Skeleton className="h-8 w-36" />
                    <Skeleton className="h-8 w-48" />
                    <Skeleton className="ml-auto h-8 w-32" />
                </div>
                <Skeleton className="min-h-0 flex-[3] rounded-none" />
                <div className="flex-1 space-y-3 border-t p-4">
                    <Skeleton className="h-6 w-48" />
                    <Skeleton className="h-full max-h-32 w-full" />
                </div>
                <div className="flex justify-between border-t p-4">
                    <Skeleton className="h-9 w-16" />
                    <Skeleton className="h-9 w-20" />
                </div>
            </div>
        </div>
    );
}

/** A problem page while its problem loads: the page frame around the columns. */
export function WorkspaceSkeleton() {
    return (
        <div
            className="flex h-dvh w-full flex-col pt-16 md:pt-[10vh]"
            aria-busy="true"
            aria-label="Loading problem"
        >
            <WorkspaceColumnsSkeleton />
        </div>
    );
}
