"use client";

import type { ProblemSummary } from "~/lib/api/lunaghs";
import { useSession } from "auth-client";
import { ProblemCard } from "./problem-card";
import { useProblemProgress } from "./use-problem-progress";
import { usePrefetchPreviews } from "./use-problem-preview";
import {
    PROBLEM_STATUS_LABELS,
    PROBLEM_STATUSES,
    problemStatus,
} from "~/lib/problems/status";
import {
    COMPETITION_LEVEL_LABELS,
    COMPETITION_LEVELS,
} from "~/lib/problems/competition-levels";
import {
    DIFFICULTIES,
    DIFFICULTY_LABELS,
    matchesTopic,
    NO_TOPIC_FILTER,
    tagsOf,
    topicFilterFromParams,
    type TopicFilter,
} from "~/lib/problems/topics";
import { Input } from "~/components/ui/input";
import { Skeleton } from "~/components/ui/skeleton";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "~/components/ui/select";
import { useState, useMemo, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Search, Filter } from "lucide-react";
import {
    Pagination,
    PaginationContent,
    PaginationEllipsis,
    PaginationItem,
    PaginationLink,
    PaginationNext,
    PaginationPrevious,
} from "~/components/ui/pagination";

export default function ProblemList({
    problems,
    className,
}: {
    problems: ProblemSummary[];
    className?: string;
}) {
    const ITEMS_PER_PAGE = 9; // 3 rows × 3 columns

    const [searchQuery, setSearchQuery] = useState("");
    const [selectedYear, setSelectedYear] = useState<string>("all");
    const [selectedLevel, setSelectedLevel] = useState<string>("all");
    const [selectedStatus, setSelectedStatus] = useState<string>("all");
    const [topic, setTopic] = useState<TopicFilter>(NO_TOPIC_FILTER);
    const [currentPage, setCurrentPage] = useState(1);

    // Everything is "not attempted" when signed out, so the status filter
    // is only shown to signed-in users.
    const { data: session } = useSession();
    const { data: progress } = useProblemProgress();

    // Reset to page 1 whenever any filter changes
    useEffect(() => {
        setCurrentPage(1);
    }, [searchQuery, selectedYear, selectedLevel, selectedStatus, topic]);

    const years = useMemo(
        () =>
            Array.from(new Set(problems.map((p) => p.competitionYear))).sort(
                (a, b) => b - a,
            ),
        [problems],
    );

    const tags = useMemo(() => tagsOf(problems), [problems]);

    const filteredProblems = useMemo(
        () =>
            problems.filter((p) => {
                const matchesSearch = p.problemName
                    .toLowerCase()
                    .includes(searchQuery.toLowerCase());
                const matchesYear =
                    selectedYear === "all" ||
                    p.competitionYear.toString() === selectedYear;
                const matchesLevel =
                    selectedLevel === "all" ||
                    p.competitionLevel === selectedLevel;
                const matchesStatus =
                    !session ||
                    selectedStatus === "all" ||
                    problemStatus(progress?.[p.id]) === selectedStatus;
                return (
                    matchesSearch &&
                    matchesYear &&
                    matchesLevel &&
                    matchesStatus &&
                    matchesTopic(p, topic)
                );
            }),
        [
            problems,
            searchQuery,
            selectedYear,
            selectedLevel,
            selectedStatus,
            topic,
            session,
            progress,
        ],
    );

    const totalPages = Math.max(
        1,
        Math.ceil(filteredProblems.length / ITEMS_PER_PAGE),
    );
    const safePage = Math.min(currentPage, totalPages);
    const pageStart = (safePage - 1) * ITEMS_PER_PAGE;
    const visibleProblems = filteredProblems.slice(
        pageStart,
        pageStart + ITEMS_PER_PAGE,
    );
    usePrefetchPreviews(visibleProblems.map((p) => p.id));

    /** Returns page numbers (or "ellipsis" sentinels) for the pagination bar. */
    function getPageNumbers(
        current: number,
        total: number,
    ): (number | "ellipsis")[] {
        if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);

        const pages: (number | "ellipsis")[] = [1];
        if (current > 3) pages.push("ellipsis");
        const start = Math.max(2, current - 1);
        const end = Math.min(total - 1, current + 1);
        for (let i = start; i <= end; i++) pages.push(i);
        if (current < total - 2) pages.push("ellipsis");
        pages.push(total);
        return pages;
    }

    return (
        <div className={className}>
            {/* Suspense keeps the page static; the URL is read in the browser. */}
            <Suspense fallback={null}>
                <TopicFromUrl onChange={setTopic} />
            </Suspense>
            {/* Search and filter controls */}
            <div className="mb-6 space-y-4">
                <div className="relative">
                    <Search className="text-muted-foreground absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" />
                    <Input
                        placeholder="Search problems by name..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="pl-10"
                    />
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:gap-4">
                    <div className="flex flex-1 items-center gap-2">
                        <Filter className="text-muted-foreground h-4 w-4 shrink-0" />
                        <Select
                            value={selectedYear}
                            onValueChange={setSelectedYear}
                        >
                            <SelectTrigger className="w-full">
                                <SelectValue placeholder="Filter by year" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All years</SelectItem>
                                {years.map((year) => (
                                    <SelectItem
                                        key={year}
                                        value={year.toString()}
                                    >
                                        {year}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="flex-1">
                        <Select
                            value={selectedLevel}
                            onValueChange={setSelectedLevel}
                        >
                            <SelectTrigger className="w-full">
                                <SelectValue placeholder="Filter by level" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All levels</SelectItem>
                                {COMPETITION_LEVELS.map((level) => (
                                    <SelectItem key={level} value={level}>
                                        {COMPETITION_LEVEL_LABELS[level]}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    {session && (
                        <div className="flex-1">
                            <Select
                                value={selectedStatus}
                                onValueChange={setSelectedStatus}
                                disabled={!progress}
                            >
                                <SelectTrigger className="w-full">
                                    <SelectValue placeholder="Filter by status" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">
                                        All statuses
                                    </SelectItem>
                                    {PROBLEM_STATUSES.map((status) => (
                                        <SelectItem key={status} value={status}>
                                            {PROBLEM_STATUS_LABELS[status]}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    )}
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:gap-4">
                    <div className="flex-1">
                        <Select
                            value={topic.difficulty}
                            onValueChange={(difficulty) =>
                                setTopic((t) => ({
                                    ...t,
                                    difficulty:
                                        difficulty as TopicFilter["difficulty"],
                                }))
                            }
                        >
                            <SelectTrigger
                                className="w-full"
                                aria-label="Filter by difficulty"
                            >
                                <SelectValue placeholder="Filter by difficulty" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">
                                    All difficulties
                                </SelectItem>
                                {DIFFICULTIES.map((d) => (
                                    <SelectItem key={d} value={d}>
                                        {DIFFICULTY_LABELS[d]}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="flex-1">
                        <Select
                            value={topic.tag}
                            onValueChange={(tag) =>
                                setTopic((t) => ({ ...t, tag }))
                            }
                        >
                            <SelectTrigger
                                className="w-full"
                                aria-label="Filter by topic"
                            >
                                <SelectValue placeholder="Filter by topic" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All topics</SelectItem>
                                {tags.map((tag) => (
                                    <SelectItem key={tag.slug} value={tag.slug}>
                                        {tag.name} ({tag.count})
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                </div>

                <p className="text-muted-foreground text-sm">
                    Showing {pageStart + 1}–
                    {Math.min(
                        pageStart + ITEMS_PER_PAGE,
                        filteredProblems.length,
                    )}{" "}
                    of {filteredProblems.length} problem
                    {filteredProblems.length !== 1 ? "s" : ""}
                    {filteredProblems.length !== problems.length &&
                        ` (${problems.length} total)`}
                </p>
            </div>

            {/* Card grid */}
            {filteredProblems.length > 0 ? (
                <>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {visibleProblems.map((problem) => (
                            <ProblemCard key={problem.id} problem={problem} />
                        ))}
                    </div>

                    {totalPages > 1 && (
                        <Pagination className="mt-8">
                            <PaginationContent>
                                <PaginationItem>
                                    <PaginationPrevious
                                        onClick={() =>
                                            setCurrentPage((p) =>
                                                Math.max(1, p - 1),
                                            )
                                        }
                                        aria-disabled={safePage === 1}
                                        className={
                                            safePage === 1
                                                ? "pointer-events-none opacity-50"
                                                : "cursor-pointer"
                                        }
                                    />
                                </PaginationItem>

                                {getPageNumbers(safePage, totalPages).map(
                                    (entry, i) =>
                                        entry === "ellipsis" ? (
                                            <PaginationItem
                                                key={`ellipsis-${i}`}
                                            >
                                                <PaginationEllipsis />
                                            </PaginationItem>
                                        ) : (
                                            <PaginationItem key={entry}>
                                                <PaginationLink
                                                    isActive={
                                                        entry === safePage
                                                    }
                                                    onClick={() =>
                                                        setCurrentPage(entry)
                                                    }
                                                    className="cursor-pointer"
                                                >
                                                    {entry}
                                                </PaginationLink>
                                            </PaginationItem>
                                        ),
                                )}

                                <PaginationItem>
                                    <PaginationNext
                                        onClick={() =>
                                            setCurrentPage((p) =>
                                                Math.min(totalPages, p + 1),
                                            )
                                        }
                                        aria-disabled={safePage === totalPages}
                                        className={
                                            safePage === totalPages
                                                ? "pointer-events-none opacity-50"
                                                : "cursor-pointer"
                                        }
                                    />
                                </PaginationItem>
                            </PaginationContent>
                        </Pagination>
                    )}
                </>
            ) : (
                <div className="text-muted-foreground py-12 text-center">
                    <p className="text-lg">No problems found</p>
                    <p className="mt-2 text-sm">
                        Try adjusting your search or filters
                    </p>
                </div>
            )}
        </div>
    );
}

/**
 * Applies `?difficulty=` and `?tag=` (e.g. from a problem page's tag links)
 * whenever they change. Renders nothing.
 */
function TopicFromUrl({
    onChange,
}: {
    onChange: (topic: TopicFilter) => void;
}) {
    const params = useSearchParams();
    const difficulty = params.get("difficulty") ?? undefined;
    const tag = params.get("tag") ?? undefined;
    useEffect(() => {
        if (difficulty || tag)
            onChange(topicFilterFromParams({ difficulty, tag }));
    }, [difficulty, tag, onChange]);
    return null;
}

/** The list's layout while the problems load: filters, then a page of cards. */
export function ProblemListSkeleton({ className }: { className?: string }) {
    return (
        <div
            className={className}
            aria-busy="true"
            aria-label="Loading problems"
        >
            <div className="mb-6 space-y-4">
                <Skeleton className="h-9 w-full" />
                <div className="flex flex-col gap-3 sm:flex-row sm:gap-4">
                    <Skeleton className="h-9 flex-1" />
                    <Skeleton className="h-9 flex-1" />
                </div>
                <div className="flex flex-col gap-3 sm:flex-row sm:gap-4">
                    <Skeleton className="h-9 flex-1" />
                    <Skeleton className="h-9 flex-1" />
                </div>
                <Skeleton className="h-5 w-48" />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 9 }, (_, i) => (
                    <Skeleton key={i} className="h-60 rounded-xl" />
                ))}
            </div>
        </div>
    );
}
