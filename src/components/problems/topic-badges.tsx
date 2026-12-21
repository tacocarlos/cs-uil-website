import Link from "next/link";
import { Badge } from "~/components/ui/badge";
import { cn } from "~/lib/utils";
import {
    asDifficulty,
    DIFFICULTY_BADGE_CLASSES,
    DIFFICULTY_LABELS,
    pastProblemsHref,
    type ProblemTag,
} from "~/lib/problems/topics";

/** Nothing for unrated problems. */
export function DifficultyBadge({
    difficulty,
    className,
}: {
    difficulty: unknown;
    className?: string;
}) {
    const d = asDifficulty(difficulty);
    if (!d) return null;
    return (
        <Badge
            variant="outline"
            className={cn(DIFFICULTY_BADGE_CLASSES[d], className)}
        >
            {DIFFICULTY_LABELS[d]}
        </Badge>
    );
}

/**
 * A problem's tags. With `linked`, each links to the past problems with that
 * tag. With `max`, the rest are summed up as "+N".
 */
export function TagBadges({
    tags,
    linked = false,
    max,
    className,
}: {
    tags: readonly ProblemTag[];
    linked?: boolean;
    max?: number;
    className?: string;
}) {
    const shown = max === undefined ? tags : tags.slice(0, max);
    const hidden = tags.length - shown.length;
    const badgeClass = cn("font-normal", className);

    return (
        <>
            {shown.map((tag) =>
                linked ? (
                    <Badge
                        key={tag.slug}
                        variant="secondary"
                        className={cn(badgeClass, "hover:bg-secondary/70")}
                        asChild
                    >
                        <Link href={pastProblemsHref({ tag: tag.slug })}>
                            {tag.name}
                        </Link>
                    </Badge>
                ) : (
                    <Badge
                        key={tag.slug}
                        variant="secondary"
                        className={badgeClass}
                    >
                        {tag.name}
                    </Badge>
                ),
            )}
            {hidden > 0 && (
                <Badge
                    variant="secondary"
                    className={badgeClass}
                    title={tags
                        .slice(shown.length)
                        .map((t) => t.name)
                        .join(", ")}
                >
                    +{hidden}
                </Badge>
            )}
        </>
    );
}
