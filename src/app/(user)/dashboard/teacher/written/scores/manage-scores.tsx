"use client";

import { useEffect, useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { Pencil, Trash2 } from "lucide-react";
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
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "~/components/ui/select";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "~/components/ui/table";
import {
    LeaderboardPagination,
    usePagination,
} from "~/app/leaderboard/pagination";
import {
    competitionLabel,
    type WrittenCompetition,
} from "~/lib/written/competitions";
import { currentSeasonYear, parseSeasonYear } from "~/lib/written/season";
import { api } from "~/trpc/react";
import { FormerBadge, IncludeFormerCheckbox } from "../former";
import { EditScoreDialog, type EditableScore } from "./edit-score-dialog";

/** Every recorded written test of the teacher's students, to fix or remove. */
export function ManageScores() {
    const [searchTerm, setSearchTerm] = useState("");
    // "all", "current" or a season year like "2027".
    const [selectedYear, setSelectedYear] = useState("current");
    const [selectedCompetition, setSelectedCompetition] = useState<
        WrittenCompetition | "all"
    >("all");
    const [includeFormer, setIncludeFormer] = useState(false);
    const [editing, setEditing] = useState<EditableScore | null>(null);
    const [deleting, setDeleting] = useState<EditableScore | null>(null);

    const year = parseSeasonYear(selectedYear);
    const { data: years } = api.written.getAvailableYears.useQuery();
    const { data: competitions } =
        api.written.getAvailableCompetitions.useQuery({ year, includeFormer });
    const { data: scores, isLoading } = api.written.getScores.useQuery({
        year,
        competition:
            selectedCompetition === "all" ? undefined : selectedCompetition,
        includeFormer,
    });

    const filtered = useMemo(() => {
        const term = searchTerm.toLowerCase();
        return (scores ?? []).filter((s) =>
            s.name.toLowerCase().includes(term),
        );
    }, [scores, searchTerm]);
    const pagination = usePagination(filtered);
    const { setPage } = pagination;
    useEffect(() => setPage(0), [selectedYear, selectedCompetition, setPage]);

    const utils = api.useUtils();
    const remove = api.written.deleteScore.useMutation({
        onSuccess: async () => {
            toast.success("Score deleted.");
            await utils.written.invalidate();
        },
        onError: (error) =>
            toast.error("Couldn't delete the score: " + error.message),
        onSettled: () => setDeleting(null),
    });

    return (
        <div className="bg-card text-card-foreground rounded-xl border p-4 shadow-sm">
            <div className="mb-4 grid gap-4 sm:grid-cols-2">
                <div>
                    <label className="mb-2 block text-sm font-medium">
                        Season Year
                    </label>
                    <Select
                        value={selectedYear}
                        onValueChange={(value) => {
                            setSelectedYear(value);
                            setSelectedCompetition("all");
                        }}
                    >
                        <SelectTrigger className="w-full">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All Years</SelectItem>
                            <SelectItem value="current">
                                Current Season ({currentSeasonYear()})
                            </SelectItem>
                            {years?.map((y) => (
                                <SelectItem key={y} value={y.toString()}>
                                    {y}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <div>
                    <label className="mb-2 block text-sm font-medium">
                        Competition
                    </label>
                    <Select
                        value={selectedCompetition}
                        onValueChange={(value) =>
                            setSelectedCompetition(
                                value as WrittenCompetition | "all",
                            )
                        }
                    >
                        <SelectTrigger className="w-full">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">
                                All Competitions
                            </SelectItem>
                            {competitions?.map((c) => (
                                <SelectItem key={c} value={c}>
                                    {competitionLabel(c)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <Input
                    type="search"
                    placeholder="Search by name"
                    aria-label="Search students by name"
                    value={searchTerm}
                    onChange={(e) => {
                        setSearchTerm(e.target.value);
                        setPage(0);
                    }}
                />
                <div className="flex items-center">
                    <IncludeFormerCheckbox
                        checked={includeFormer}
                        onChange={setIncludeFormer}
                    />
                </div>
            </div>

            <div className="overflow-x-auto">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Student</TableHead>
                            <TableHead>Competition</TableHead>
                            <TableHead>Date</TableHead>
                            <TableHead className="text-right">Score</TableHead>
                            <TableHead className="text-right">
                                Accuracy
                            </TableHead>
                            <TableHead className="w-24">
                                <span className="sr-only">Actions</span>
                            </TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {isLoading ? (
                            <TableRow>
                                <TableCell
                                    colSpan={6}
                                    className="h-24 text-center"
                                >
                                    Loading...
                                </TableCell>
                            </TableRow>
                        ) : filtered.length === 0 ? (
                            <TableRow>
                                <TableCell
                                    colSpan={6}
                                    className="h-24 text-center"
                                >
                                    No scores found.
                                </TableCell>
                            </TableRow>
                        ) : (
                            pagination.pageItems.map((s) => (
                                <TableRow key={s.id}>
                                    <TableCell>
                                        {s.name}
                                        {s.former && <FormerBadge />}
                                    </TableCell>
                                    <TableCell>
                                        {s.competition
                                            ? competitionLabel(s.competition)
                                            : "—"}
                                    </TableCell>
                                    <TableCell className="whitespace-nowrap">
                                        {format(
                                            parseISO(s.takenAt),
                                            "MMM d, yyyy",
                                        )}
                                    </TableCell>
                                    <TableCell className="text-right">
                                        {s.score}
                                    </TableCell>
                                    <TableCell className="text-right">
                                        {Math.round(s.accuracy * 100)}%
                                    </TableCell>
                                    <TableCell>
                                        <div className="flex justify-end gap-1">
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                aria-label={`Edit ${s.name}'s score`}
                                                onClick={() => setEditing(s)}
                                            >
                                                <Pencil className="h-4 w-4" />
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                aria-label={`Delete ${s.name}'s score`}
                                                onClick={() => setDeleting(s)}
                                            >
                                                <Trash2 className="text-destructive h-4 w-4" />
                                            </Button>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ))
                        )}
                    </TableBody>
                </Table>
            </div>
            <LeaderboardPagination pagination={pagination} />

            <EditScoreDialog score={editing} onClose={() => setEditing(null)} />

            <AlertDialog
                open={deleting !== null}
                onOpenChange={(open) => !open && setDeleting(null)}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete this score?</AlertDialogTitle>
                        <AlertDialogDescription>
                            {deleting &&
                                `${deleting.name}'s ${
                                    deleting.competition
                                        ? competitionLabel(deleting.competition)
                                        : "written test"
                                } score of ${deleting.score} will be removed from the leaderboards and statistics. This can't be undone.`}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={remove.isPending}>
                            Cancel
                        </AlertDialogCancel>
                        <AlertDialogAction
                            disabled={remove.isPending}
                            className="bg-destructive hover:bg-destructive/90 text-white"
                            onClick={(e) => {
                                // Stay open until the delete finishes.
                                e.preventDefault();
                                if (deleting)
                                    remove.mutate({ id: deleting.id });
                            }}
                        >
                            {remove.isPending ? "Deleting…" : "Delete"}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
