"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ArrowRight, CirclePlay } from "lucide-react";
import { Skeleton } from "~/components/ui/skeleton";
import { DifficultyBadge, TagBadges } from "~/components/problems/topic-badges";
import { problemStatus } from "~/lib/problems/status";
import {
    suggestProblems,
    type Progress,
    type TopicProblem,
} from "~/lib/problems/topic-progress";
import { DIFFICULTY_LABELS, pastProblemsHref } from "~/lib/problems/topics";
import { useTopicData } from "./use-topic-data";

function SuggestionCard({
    problem,
    progress,
}: {
    problem: TopicProblem;
    progress: Progress;
}) {
    const started = problemStatus(progress[problem.id]) === "started";
    return (
        <Link
            href={`/resources/past-problem/${problem.id}`}
            className="group bg-card hover:border-primary/50 focus-visible:ring-ring/50 flex flex-col gap-2 rounded-lg border p-4 shadow-xs transition-colors outline-none focus-visible:ring-[3px]"
        >
            <div className="flex items-start justify-between gap-2">
                <h4 className="leading-snug font-semibold">{problem.name}</h4>
                <DifficultyBadge
                    difficulty={problem.difficulty}
                    className="shrink-0"
                />
            </div>
            <div className="flex flex-wrap gap-1">
                <TagBadges tags={problem.tags} max={3} className="text-xs" />
            </div>
            <div className="text-muted-foreground mt-auto flex items-center justify-between pt-1 text-xs">
                {started ? (
                    <span className="text-warning flex items-center gap-1">
                        <CirclePlay className="h-3.5 w-3.5" />
                        Started
                    </span>
                ) : (
                    <span />
                )}
                <span className="text-foreground flex items-center gap-1 font-medium opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                    Try it
                    <ArrowRight className="h-3.5 w-3.5" />
                </span>
            </div>
        </Link>
    );
}

function Group({
    title,
    detail,
    href,
    problems,
    progress,
}: {
    title: string;
    detail: string;
    href: string;
    problems: TopicProblem[];
    progress: Progress;
}) {
    if (problems.length === 0) return null;
    return (
        <div className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                    <h3 className="font-medium">{title}</h3>
                    <p className="text-muted-foreground text-sm">{detail}</p>
                </div>
                <Link
                    href={href}
                    className="text-muted-foreground hover:text-foreground text-sm underline-offset-4 hover:underline"
                >
                    See all
                </Link>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {problems.map((p) => (
                    <SuggestionCard
                        key={p.id}
                        problem={p}
                        progress={progress}
                    />
                ))}
            </div>
        </div>
    );
}

/** Unsolved problems at the student's level and in their weakest topic. */
export default function PracticeNext() {
    const { problems, progress, loading, failed } = useTopicData();
    const suggestions = useMemo(
        () =>
            problems && progress ? suggestProblems(problems, progress) : null,
        [problems, progress],
    );

    if (failed) return null;

    return (
        <section className="space-y-4">
            <h2 className="mt-6 text-lg font-semibold">Practice Next</h2>

            {loading || !suggestions || !progress ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    {Array.from({ length: 3 }, (_, i) => (
                        <Skeleton key={i} className="h-28 w-full" />
                    ))}
                </div>
            ) : suggestions.levelPicks.length === 0 &&
              suggestions.topicPicks.length === 0 ? (
                <p className="text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">
                    Nothing new to suggest: you&apos;ve tried every problem.
                    Finish your attempted problems below.
                </p>
            ) : (
                <div className="space-y-6">
                    {suggestions.level && (
                        <Group
                            title={`At your level: ${DIFFICULTY_LABELS[suggestions.level]}`}
                            detail={
                                suggestions.levelTally
                                    ? `The easiest difficulty you haven't mostly finished, with ${suggestions.levelTally.solved} of ${suggestions.levelTally.total} solved.`
                                    : "Problems at your level."
                            }
                            href={pastProblemsHref({
                                difficulty: suggestions.level,
                            })}
                            problems={suggestions.levelPicks}
                            progress={progress}
                        />
                    )}
                    {suggestions.weakTopic && (
                        <Group
                            title={`Strengthen: ${suggestions.weakTopic.name}`}
                            detail={`Your weakest topic, with ${suggestions.weakTopic.solved} of ${suggestions.weakTopic.total} solved.`}
                            href={pastProblemsHref({
                                tag: suggestions.weakTopic.slug,
                            })}
                            problems={suggestions.topicPicks}
                            progress={progress}
                        />
                    )}
                </div>
            )}
        </section>
    );
}
