import { Badge } from "~/components/ui/badge";
import {
    DIFFICULTY_BADGE_CLASSES,
    DIFFICULTY_LABELS,
    difficultyMix,
} from "~/lib/problems/topics";

/** How many of a contest's problems are easy, medium, and so on. */
export function DifficultyMix({
    problems,
}: {
    problems: readonly { difficulty?: unknown }[];
}) {
    const mix = difficultyMix(problems);
    if (mix.length === 0) return null;
    return (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Difficulty mix:</span>
            {mix.map(({ difficulty, count }) => (
                <Badge
                    key={difficulty}
                    variant="outline"
                    className={
                        difficulty === "unrated"
                            ? "text-muted-foreground"
                            : DIFFICULTY_BADGE_CLASSES[difficulty]
                    }
                >
                    {count}{" "}
                    {difficulty === "unrated"
                        ? "Unrated"
                        : DIFFICULTY_LABELS[difficulty]}
                </Badge>
            ))}
        </div>
    );
}
