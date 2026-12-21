/**
 * Problem difficulty and tags, as the problems API reports them. The single
 * source of truth for difficulty names, badge styles, and the difficulty
 * and tag filters.
 */

/** Easiest first. */
export const DIFFICULTIES = ["trivial", "easy", "medium", "hard"] as const;

export type Difficulty = (typeof DIFFICULTIES)[number];

export interface ProblemTag {
    slug: string;
    name: string;
}

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
    trivial: "Trivial",
    easy: "Easy",
    medium: "Medium",
    hard: "Hard",
};

export const DIFFICULTY_BADGE_CLASSES: Record<Difficulty, string> = {
    trivial: "bg-muted text-muted-foreground border-transparent",
    easy: "bg-success/15 text-success border-transparent",
    medium: "bg-warning/15 text-warning border-transparent",
    hard: "bg-destructive/15 text-destructive border-transparent",
};

/** `value` as a difficulty, or null if it's missing or one we don't know. */
export function asDifficulty(value: unknown): Difficulty | null {
    return DIFFICULTIES.find((d) => d === value) ?? null;
}

/** "all" matches every problem; filters come from selects and URLs. */
export interface TopicFilter {
    difficulty: Difficulty | "all";
    /** A tag slug, or "all". */
    tag: string;
}

export const NO_TOPIC_FILTER: TopicFilter = { difficulty: "all", tag: "all" };

export function matchesTopic(
    problem: { difficulty?: unknown; tags: readonly ProblemTag[] },
    filter: TopicFilter,
): boolean {
    return (
        (filter.difficulty === "all" ||
            asDifficulty(problem.difficulty) === filter.difficulty) &&
        (filter.tag === "all" ||
            problem.tags.some((t) => t.slug === filter.tag))
    );
}

/** A filter from URL search params, ignoring values we don't know. */
export function topicFilterFromParams(params: {
    difficulty?: string | string[];
    tag?: string | string[];
}): TopicFilter {
    const first = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v);
    return {
        difficulty: asDifficulty(first(params.difficulty)) ?? "all",
        tag: first(params.tag) ?? "all",
    };
}

/** Link to the past problems list, filtered. */
export function pastProblemsHref(filter: Partial<TopicFilter>): string {
    const params = new URLSearchParams();
    if (filter.difficulty && filter.difficulty !== "all")
        params.set("difficulty", filter.difficulty);
    if (filter.tag && filter.tag !== "all") params.set("tag", filter.tag);
    const query = params.toString();
    return `/resources/past-problem${query ? `?${query}` : ""}`;
}

/** Every tag the problems have, by name, with how many have it. */
export function tagsOf(
    problems: readonly { tags: readonly ProblemTag[] }[],
): (ProblemTag & { count: number })[] {
    const bySlug = new Map<string, ProblemTag & { count: number }>();
    for (const problem of problems) {
        for (const tag of problem.tags) {
            const seen = bySlug.get(tag.slug);
            if (seen) seen.count++;
            else bySlug.set(tag.slug, { ...tag, count: 1 });
        }
    }
    return [...bySlug.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * How many problems have each difficulty, easiest first, leaving out
 * difficulties none have. Problems without one count as "unrated".
 */
export function difficultyMix(
    problems: readonly { difficulty?: unknown }[],
): { difficulty: Difficulty | "unrated"; count: number }[] {
    const counts = new Map<Difficulty | "unrated", number>();
    for (const p of problems) {
        const d = asDifficulty(p.difficulty) ?? "unrated";
        counts.set(d, (counts.get(d) ?? 0) + 1);
    }
    return [...DIFFICULTIES, "unrated" as const]
        .filter((d) => counts.has(d))
        .map((difficulty) => ({ difficulty, count: counts.get(difficulty)! }));
}
