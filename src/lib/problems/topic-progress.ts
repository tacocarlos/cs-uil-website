/**
 * A student's practice progress by difficulty and topic, and which problems
 * to suggest next. Pure, so the dashboard and tests share it.
 */

import { problemStatus, type ProblemProgress } from "./status";
import {
    asDifficulty,
    DIFFICULTIES,
    type Difficulty,
    type ProblemTag,
} from "./topics";

export interface TopicProblem {
    id: number;
    name: string;
    difficulty?: unknown;
    tags: readonly ProblemTag[];
}

export type Progress = Record<number, ProblemProgress | undefined>;

export interface Tally {
    solved: number;
    total: number;
}

export interface TopicProgress {
    byDifficulty: (Tally & { difficulty: Difficulty })[];
    /** Most problems first, then by name. */
    byTag: (Tally & ProblemTag)[];
    overall: Tally;
}

const solved = (progress: Progress, id: number) =>
    problemStatus(progress[id]) === "accepted";

export function topicProgress(
    problems: readonly TopicProblem[],
    progress: Progress,
): TopicProgress {
    const byDifficulty = new Map<Difficulty, Tally>();
    const byTag = new Map<string, Tally & ProblemTag>();
    let solvedCount = 0;

    for (const p of problems) {
        const done = solved(progress, p.id) ? 1 : 0;
        solvedCount += done;
        const d = asDifficulty(p.difficulty);
        if (d) {
            const tally = byDifficulty.get(d) ?? { solved: 0, total: 0 };
            tally.solved += done;
            tally.total++;
            byDifficulty.set(d, tally);
        }
        for (const tag of p.tags) {
            const tally = byTag.get(tag.slug) ?? {
                ...tag,
                solved: 0,
                total: 0,
            };
            tally.solved += done;
            tally.total++;
            byTag.set(tag.slug, tally);
        }
    }

    return {
        byDifficulty: DIFFICULTIES.filter((d) => byDifficulty.has(d)).map(
            (difficulty) => ({ difficulty, ...byDifficulty.get(difficulty)! }),
        ),
        byTag: [...byTag.values()].sort(
            (a, b) => b.total - a.total || a.name.localeCompare(b.name),
        ),
        overall: { solved: solvedCount, total: problems.length },
    };
}

/** Topics with fewer problems than this are too small to call weak. */
export const MIN_TOPIC_SIZE = 3;

export interface Suggestions<P extends TopicProblem> {
    /**
     * The difficulty of what they've solved (see `practiceLevel`), moved to
     * the nearest one with problems left; null if nothing's left.
     */
    level: Difficulty | null;
    /** How many problems at `level` they've solved. */
    levelTally: Tally | null;
    levelPicks: P[];
    /** The topic they've solved the smallest share of, among big enough
     * topics with problems left to suggest. */
    weakTopic: (Tally & ProblemTag) | null;
    topicPicks: P[];
}

const rank = (d: unknown) => {
    const found = asDifficulty(d);
    return found ? DIFFICULTIES.indexOf(found) : -1;
};

/**
 * The difficulty to practice at: the average difficulty of the problems
 * they've solved, one harder once they've solved half of that one.
 * Beginners start at the easiest. Going by what they've solved, rather than
 * the easiest unfinished difficulty, doesn't send students who skipped the
 * easy problems back to them.
 */
export function practiceLevel(
    problems: readonly TopicProblem[],
    progress: Progress,
): Difficulty {
    const solvedRanks = problems
        .filter((p) => solved(progress, p.id))
        .map((p) => rank(p.difficulty))
        .filter((r) => r >= 0);
    if (solvedRanks.length === 0) return DIFFICULTIES[0];

    const average =
        solvedRanks.reduce((sum, r) => sum + r, 0) / solvedRanks.length;
    const base = DIFFICULTIES[Math.round(average)]!;
    const tally = topicProgress(
        problems.filter((p) => asDifficulty(p.difficulty) === base),
        progress,
    ).overall;
    const next = DIFFICULTIES.indexOf(base) + 1;
    return tally.solved * 2 >= tally.total && next < DIFFICULTIES.length
        ? DIFFICULTIES[next]!
        : base;
}

/**
 * What to practice next: problems at their level, and problems in their
 * weakest topic near that level.
 *
 * Leaves out solved problems, and ones they've submitted but not solved
 * (the dashboard lists those already). Problems they've run code on come
 * first, then the newest (highest ID).
 */
export function suggestProblems<P extends TopicProblem>(
    problems: readonly P[],
    progress: Progress,
    count = 3,
): Suggestions<P> {
    const status = (p: P) => problemStatus(progress[p.id]);
    const candidates = problems
        .filter((p) => {
            const s = status(p);
            return s === "started" || s === "not-attempted";
        })
        .sort(
            (a, b) =>
                Number(status(b) === "started") -
                    Number(status(a) === "started") || b.id - a.id,
        );

    const stats = topicProgress(problems, progress);
    const rated = candidates.filter((p) => rank(p.difficulty) >= 0);
    const hasCandidate = (d: Difficulty) =>
        rated.some((p) => asDifficulty(p.difficulty) === d);

    // Their level, or the nearest with problems left, harder on ties.
    const target = DIFFICULTIES.indexOf(practiceLevel(problems, progress));
    const level =
        DIFFICULTIES.filter(hasCandidate).sort(
            (a, b) =>
                Math.abs(DIFFICULTIES.indexOf(a) - target) -
                    Math.abs(DIFFICULTIES.indexOf(b) - target) ||
                DIFFICULTIES.indexOf(b) - DIFFICULTIES.indexOf(a),
        )[0] ?? null;
    const levelRank = level ? DIFFICULTIES.indexOf(level) : 0;

    const levelPicks = level
        ? rated
              .filter((p) => asDifficulty(p.difficulty) === level)
              .slice(0, count)
        : [];
    const picked = new Set(levelPicks.map((p) => p.id));
    const left = candidates.filter((p) => !picked.has(p.id));

    // Lowest share solved, then the bigger topic.
    const weakTopic =
        stats.byTag
            .filter(
                (t) =>
                    t.total >= MIN_TOPIC_SIZE &&
                    left.some((p) => p.tags.some((tag) => tag.slug === t.slug)),
            )
            .sort(
                (a, b) =>
                    a.solved / a.total - b.solved / b.total ||
                    b.total - a.total,
            )[0] ?? null;

    // Closest to their level, easier first on ties.
    const distance = (p: P) => {
        const r = rank(p.difficulty);
        if (r < 0) return DIFFICULTIES.length * 2;
        return Math.abs(r - levelRank) * 2 + (r > levelRank ? 1 : 0);
    };
    const topicPicks = weakTopic
        ? left
              .filter((p) => p.tags.some((t) => t.slug === weakTopic.slug))
              .map((p, i) => ({ p, i }))
              .sort((a, b) => distance(a.p) - distance(b.p) || a.i - b.i)
              .slice(0, count)
              .map(({ p }) => p)
        : [];

    const levelTally =
        stats.byDifficulty.find((t) => t.difficulty === level) ?? null;
    return {
        level,
        levelTally: levelTally && {
            solved: levelTally.solved,
            total: levelTally.total,
        },
        levelPicks,
        weakTopic,
        topicPicks,
    };
}
