"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "~/components/ui/button";
import { Progress } from "~/components/ui/progress";
import { Skeleton } from "~/components/ui/skeleton";
import { DifficultyBadge } from "~/components/problems/topic-badges";
import { topicProgress, type Tally } from "~/lib/problems/topic-progress";
import { pastProblemsHref } from "~/lib/problems/topics";
import { useTopicData } from "./use-topic-data";

/** Topics shown before "Show all", three rows on wide screens. */
const COLLAPSED_TOPICS = 9;

const percent = ({ solved, total }: Tally) =>
    total > 0 ? (solved / total) * 100 : 0;

function Count({ tally }: { tally: Tally }) {
    return (
        <span className="text-muted-foreground text-sm tabular-nums">
            {tally.solved} / {tally.total}
        </span>
    );
}

/** Solved problems by difficulty and by topic. */
export default function TopicProgressSection() {
    const { problems, progress, loading, failed } = useTopicData();
    const [showAll, setShowAll] = useState(false);
    const stats = useMemo(
        () => (problems && progress ? topicProgress(problems, progress) : null),
        [problems, progress],
    );

    const topics = stats
        ? showAll
            ? stats.byTag
            : stats.byTag.slice(0, COLLAPSED_TOPICS)
        : [];

    return (
        <section className="space-y-4">
            <div className="mt-6 flex items-baseline gap-2">
                <h2 className="text-lg font-semibold">Your Progress</h2>
                {stats && (
                    <span className="text-muted-foreground text-sm">
                        {stats.overall.solved} of {stats.overall.total} problems
                        solved
                    </span>
                )}
            </div>

            {loading ? (
                <Skeleton className="h-40 w-full" />
            ) : failed || !stats ? (
                <p className="text-muted-foreground text-sm">
                    Couldn&apos;t load your progress. Try refreshing the page.
                </p>
            ) : (
                <>
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        {stats.byDifficulty.map((tally) => (
                            <Link
                                key={tally.difficulty}
                                href={pastProblemsHref({
                                    difficulty: tally.difficulty,
                                })}
                                className="hover:border-primary/50 space-y-2 rounded-lg border p-3 transition-colors"
                            >
                                <div className="flex items-center justify-between">
                                    <DifficultyBadge
                                        difficulty={tally.difficulty}
                                    />
                                    <Count tally={tally} />
                                </div>
                                <Progress
                                    value={percent(tally)}
                                    className="h-1.5"
                                />
                            </Link>
                        ))}
                    </div>

                    {stats.byTag.length > 0 && (
                        <div>
                            <h3 className="text-muted-foreground mb-2 text-sm font-medium">
                                By topic
                            </h3>
                            <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                                {topics.map((tag) => (
                                    <Link
                                        key={tag.slug}
                                        href={pastProblemsHref({
                                            tag: tag.slug,
                                        })}
                                        className="group space-y-1"
                                    >
                                        <div className="flex items-baseline justify-between text-sm">
                                            <span className="group-hover:underline">
                                                {tag.name}
                                            </span>
                                            <Count tally={tag} />
                                        </div>
                                        <Progress
                                            value={percent(tag)}
                                            className="h-1.5"
                                        />
                                    </Link>
                                ))}
                            </div>
                            {stats.byTag.length > COLLAPSED_TOPICS && (
                                <div className="mt-3 flex justify-center">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => setShowAll((s) => !s)}
                                    >
                                        {showAll
                                            ? "Show fewer"
                                            : `Show all ${stats.byTag.length} topics`}
                                    </Button>
                                </div>
                            )}
                        </div>
                    )}
                </>
            )}
        </section>
    );
}
