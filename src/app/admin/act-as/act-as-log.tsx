"use client";

import { useState } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import { format } from "date-fns";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Skeleton } from "~/components/ui/skeleton";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "~/components/ui/table";
import { api, type RouterOutputs } from "~/trpc/react";

type Entry = RouterOutputs["admin"]["listActAsLog"]["entries"][number];

function ended({ endedAt, expiresAt }: Entry): string {
    if (endedAt) return format(endedAt, "MMM d, h:mm a");
    if (expiresAt <= new Date()) {
        return `${format(expiresAt, "MMM d, h:mm a")} (expired)`;
    }
    return "In progress";
}

/** Who acted as whom, newest first, a page at a time. */
export function ActAsLog() {
    const [page, setPage] = useState(0);
    const { data, error } = api.admin.listActAsLog.useQuery(
        { page },
        { placeholderData: keepPreviousData },
    );
    const last = data ? page * data.pageSize + data.entries.length : 0;

    return (
        <Card>
            <CardHeader>
                <CardTitle>Who acted as whom</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
                {error ? (
                    <p className="text-destructive text-sm">{error.message}</p>
                ) : !data ? (
                    <Skeleton className="h-24 w-full" />
                ) : data.total === 0 ? (
                    <p className="text-muted-foreground py-8 text-center text-sm">
                        Nobody has acted as another user yet.
                    </p>
                ) : (
                    <>
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>By</TableHead>
                                    <TableHead>Acted as</TableHead>
                                    <TableHead>Access</TableHead>
                                    <TableHead>Started</TableHead>
                                    <TableHead>Ended</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {data.entries.map((entry) => (
                                    <TableRow key={entry.id}>
                                        <TableCell>{entry.actorName}</TableCell>
                                        <TableCell>{entry.userName}</TableCell>
                                        <TableCell>
                                            <Badge variant="outline">
                                                {entry.practiceOnly
                                                    ? "Practice only"
                                                    : "Full"}
                                            </Badge>
                                        </TableCell>
                                        <TableCell>
                                            {format(
                                                entry.startedAt,
                                                "MMM d, yyyy, h:mm a",
                                            )}
                                        </TableCell>
                                        <TableCell>{ended(entry)}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                        <div className="flex justify-end gap-2">
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={page === 0}
                                onClick={() => setPage(page - 1)}
                            >
                                Previous
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={last >= data.total}
                                onClick={() => setPage(page + 1)}
                            >
                                Next
                            </Button>
                        </div>
                    </>
                )}
            </CardContent>
        </Card>
    );
}
