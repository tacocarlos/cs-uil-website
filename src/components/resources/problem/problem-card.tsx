"use client";

import { useState } from "react";
import Link from "next/link";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeMathjax from "rehype-mathjax";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
    Card,
    CardContent,
    CardFooter,
    CardHeader,
    CardTitle,
} from "~/components/ui/card";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "~/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import {
    CheckCircle2,
    CirclePlay,
    XCircle,
    Download,
    Code,
    FileText,
    Loader2,
} from "lucide-react";
import type { ProblemSummary } from "~/lib/api/lunaghs";
import type { Submission } from "~/server/db/schema/submission";
import {
    COMPETITION_LEVEL_BADGE_CLASSES,
    COMPETITION_LEVEL_LABELS,
} from "~/lib/problems/competition-levels";
import { useProblemProgress } from "./use-problem-progress";
import { useProblemPreview } from "./use-problem-preview";
import { DifficultyBadge, TagBadges } from "~/components/problems/topic-badges";

// ── Preview modal ─────────────────────────────────────────────────────────────

function ProblemPreviewModal({
    problem,
    mostRecentSubmission,
    started,
    open,
    onOpenChange,
}: {
    problem: ProblemSummary;
    mostRecentSubmission?: Submission;
    /** Code has been run on it, whether or not it was submitted. */
    started: boolean;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    // Usually prefetched by the list; loads now if not.
    const { data: preview, isPending } = useProblemPreview(problem.id, open);

    function downloadInput() {
        const blob = new Blob([preview?.sampleInput ?? ""], {
            type: "text/plain",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = preview?.inputFileName ?? "input.txt";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85vh] flex-col gap-0 p-0 sm:max-w-4xl">
                {/* Fixed header */}
                <DialogHeader className="border-b px-6 pt-6 pb-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <DialogTitle className="text-xl">
                            {problem.problemName}
                        </DialogTitle>
                        <div className="mr-4 flex flex-wrap gap-1.5">
                            <Badge variant="outline">
                                {problem.competitionYear}
                            </Badge>
                            <Badge
                                variant="outline"
                                className={
                                    COMPETITION_LEVEL_BADGE_CLASSES[
                                        problem.competitionLevel
                                    ]
                                }
                            >
                                {
                                    COMPETITION_LEVEL_LABELS[
                                        problem.competitionLevel
                                    ]
                                }
                            </Badge>
                            <DifficultyBadge difficulty={problem.difficulty} />
                        </div>
                    </div>
                    {problem.tags.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                            <TagBadges tags={problem.tags} />
                        </div>
                    )}

                    {!mostRecentSubmission && started && (
                        <div className="mt-2">
                            <span className="text-warning flex items-center gap-1.5 text-sm">
                                <CirclePlay className="h-4 w-4" />
                                Started, no submission
                            </span>
                        </div>
                    )}
                    {mostRecentSubmission && (
                        <div className="mt-2">
                            {mostRecentSubmission.accepted ? (
                                <span className="text-success flex items-center gap-1.5 text-sm">
                                    <CheckCircle2 className="h-4 w-4" />
                                    Accepted &mdash;{" "}
                                    {mostRecentSubmission.points}/
                                    {mostRecentSubmission.maxPoints} pts
                                </span>
                            ) : (
                                <span className="text-destructive flex items-center gap-1.5 text-sm">
                                    <XCircle className="h-4 w-4" />
                                    Not yet accepted
                                </span>
                            )}
                        </div>
                    )}
                </DialogHeader>

                {/* Scrollable body */}
                <Tabs
                    defaultValue="description"
                    className="flex min-h-0 flex-1 flex-col"
                >
                    <TabsList className="mx-6 mt-4 w-fit">
                        <TabsTrigger
                            value="description"
                            className="flex items-center gap-1.5"
                        >
                            <FileText className="h-4 w-4" />
                            Description
                        </TabsTrigger>
                        <TabsTrigger
                            value="io"
                            className="flex items-center gap-1.5"
                        >
                            <Code className="h-4 w-4" />
                            Sample I/O
                        </TabsTrigger>
                    </TabsList>

                    {isPending ? (
                        <div className="text-muted-foreground flex flex-1 items-center justify-center gap-2 py-16 text-sm">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Loading problem…
                        </div>
                    ) : (
                        <>
                            <TabsContent
                                value="description"
                                className="mt-0 min-h-0 flex-1 overflow-y-auto px-6 py-4"
                            >
                                <div className="prose prose-sm max-w-none">
                                    <Markdown
                                        remarkPlugins={[remarkGfm, remarkMath]}
                                        rehypePlugins={[rehypeMathjax]}
                                    >
                                        {preview?.markdown ||
                                            "*The statement couldn't be loaded. Open the problem to see it.*"}
                                    </Markdown>
                                </div>
                            </TabsContent>

                            <TabsContent
                                value="io"
                                className="mt-0 min-h-0 flex-1 overflow-y-auto px-6 py-4"
                            >
                                <div className="space-y-4">
                                    <div>
                                        <p className="mb-1.5 text-sm font-medium">
                                            Sample input
                                        </p>
                                        <pre className="bg-muted overflow-x-auto rounded-md p-3 font-mono text-sm">
                                            {preview?.sampleInput?.trim() ||
                                                "No input given for this problem."}
                                        </pre>
                                    </div>
                                    <div>
                                        <p className="mb-1.5 text-sm font-medium">
                                            Sample output
                                        </p>
                                        <pre className="bg-muted overflow-x-auto rounded-md p-3 font-mono text-sm">
                                            {preview?.sampleOutput?.trim() ||
                                                "No output given for this problem."}
                                        </pre>
                                    </div>
                                </div>
                            </TabsContent>
                        </>
                    )}
                </Tabs>

                {/* Fixed footer */}
                <div className="flex items-center justify-end gap-2 border-t px-6 py-4">
                    {preview?.sampleInput && (
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={downloadInput}
                        >
                            <Download className="mr-1.5 h-4 w-4" />
                            Download input
                        </Button>
                    )}
                    <Button asChild size="sm">
                        <Link href={`/resources/past-problem/${problem.id}`}>
                            <Code className="mr-1.5 h-4 w-4" />
                            Attempt problem
                        </Link>
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}

// ── Card ──────────────────────────────────────────────────────────────────────

export function ProblemCard({ problem }: { problem: ProblemSummary }) {
    const [modalOpen, setModalOpen] = useState(false);
    const { data, isPending } = useProblemProgress();
    const progress = data?.[problem.id];
    const mostRecentSubmission = progress?.submission ?? undefined;
    const started = progress?.started ?? false;

    return (
        <>
            <Card
                className="flex cursor-pointer flex-col transition-shadow hover:shadow-md"
                onClick={() => setModalOpen(true)}
            >
                <CardHeader className="pb-2">
                    <div className="flex flex-wrap gap-1.5">
                        <Badge variant="outline" className="text-xs">
                            {problem.competitionYear}
                        </Badge>
                        <Badge
                            variant="outline"
                            className={`text-xs ${COMPETITION_LEVEL_BADGE_CLASSES[problem.competitionLevel]}`}
                        >
                            {COMPETITION_LEVEL_LABELS[problem.competitionLevel]}
                        </Badge>
                        <DifficultyBadge
                            difficulty={problem.difficulty}
                            className="text-xs"
                        />
                    </div>
                    <CardTitle className="mt-1 text-base leading-snug">
                        {problem.problemName}
                    </CardTitle>
                    {problem.tags.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                            <TagBadges
                                tags={problem.tags}
                                max={3}
                                className="text-xs"
                            />
                        </div>
                    )}
                </CardHeader>

                <CardContent className="flex-1 pb-2">
                    {isPending ? (
                        <p className="text-muted-foreground animate-text-pulse text-sm">
                            Not attempted
                        </p>
                    ) : mostRecentSubmission ? (
                        mostRecentSubmission.accepted ? (
                            <span className="text-success flex items-center gap-1.5 text-sm">
                                <CheckCircle2 className="h-4 w-4 shrink-0" />
                                Accepted &mdash; {mostRecentSubmission.points}/
                                {mostRecentSubmission.maxPoints} pts
                            </span>
                        ) : (
                            <span className="text-destructive flex items-center gap-1.5 text-sm">
                                <XCircle className="h-4 w-4 shrink-0" />
                                Not yet accepted
                            </span>
                        )
                    ) : started ? (
                        <span className="text-warning flex items-center gap-1.5 text-sm">
                            <CirclePlay className="h-4 w-4 shrink-0" />
                            Started, no submission
                        </span>
                    ) : (
                        <p className="text-muted-foreground text-sm">
                            Not attempted
                        </p>
                    )}
                </CardContent>

                <CardFooter className="pt-2">
                    <span className="text-muted-foreground text-xs">
                        Click to preview
                    </span>
                </CardFooter>
            </Card>

            <ProblemPreviewModal
                problem={problem}
                mostRecentSubmission={mostRecentSubmission}
                started={started}
                open={modalOpen}
                onOpenChange={setModalOpen}
            />
        </>
    );
}
