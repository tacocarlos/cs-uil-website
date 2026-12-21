import { describe, expect, test } from "vitest";
import type { Submission } from "~/server/db/schema/submission";
import {
    practiceLevel,
    suggestProblems,
    topicProgress,
    type Progress,
    type TopicProblem,
} from "./topic-progress";

const string = { slug: "string", name: "String" };
const graph = { slug: "graph", name: "Graph" };
const math = { slug: "math", name: "Math" };

const problem = (
    id: number,
    difficulty: string | null,
    tags = [string],
): TopicProblem => ({ id, name: `P${id}`, difficulty, tags });

const accepted = {
    submission: { accepted: true } as Submission,
    started: true,
};
const rejected = {
    submission: { accepted: false } as Submission,
    started: true,
};
const started = { submission: null, started: true };

describe("topicProgress", () => {
    test("tallies solved problems by difficulty and tag", () => {
        const problems = [
            problem(1, "easy", [string]),
            problem(2, "easy", [string, graph]),
            problem(3, "hard", [graph]),
            problem(4, null, [math]),
        ];
        const result = topicProgress(problems, { 1: accepted, 3: rejected });

        expect(result.overall).toEqual({ solved: 1, total: 4 });
        expect(result.byDifficulty).toEqual([
            { difficulty: "easy", solved: 1, total: 2 },
            { difficulty: "hard", solved: 0, total: 1 },
        ]);
        expect(result.byTag).toEqual([
            { ...graph, solved: 0, total: 2 },
            { ...string, solved: 1, total: 2 },
            { ...math, solved: 0, total: 1 },
        ]);
    });
});

describe("practiceLevel", () => {
    test("is the easiest for beginners", () => {
        expect(practiceLevel([problem(1, "hard")], {})).toBe("trivial");
    });

    test("doesn't send students who skipped the easy problems back", () => {
        const problems = [
            ...[1, 2, 3, 4].map((id) => problem(id, "trivial")),
            ...[10, 11, 12, 13].map((id) => problem(id, "easy")),
            ...[20, 21, 22, 23, 24].map((id) => problem(id, "medium")),
            problem(30, "hard"),
        ];
        // Easy, medium, medium: averages medium, 2 of 5 solved.
        expect(
            practiceLevel(problems, {
                10: accepted,
                20: accepted,
                21: accepted,
            }),
        ).toBe("medium");
    });

    test("steps up after solving half of a difficulty", () => {
        const problems = [
            problem(1, "easy"),
            problem(2, "easy"),
            problem(3, "medium"),
        ];
        expect(practiceLevel(problems, { 1: accepted })).toBe("medium");
    });

    test("never goes past the hardest", () => {
        expect(practiceLevel([problem(1, "hard")], { 1: accepted })).toBe(
            "hard",
        );
    });
});

describe("suggestProblems", () => {
    const ids = (ps: TopicProblem[]) => ps.map((p) => p.id);

    test("starts beginners at the easiest difficulty", () => {
        const problems = [
            problem(1, "trivial"),
            problem(2, "trivial"),
            problem(3, "easy"),
        ];
        const result = suggestProblems(problems, {});
        expect(result.level).toBe("trivial");
        expect(ids(result.levelPicks)).toEqual([2, 1]);
    });

    test("moves up once half a difficulty is solved", () => {
        const problems = [
            problem(1, "trivial"),
            problem(2, "trivial"),
            problem(3, "easy"),
            problem(4, "easy"),
        ];
        const result = suggestProblems(problems, { 1: accepted });
        expect(result.level).toBe("easy");
        expect(ids(result.levelPicks)).toEqual([4, 3]);
        expect(result.levelTally).toEqual({ solved: 0, total: 2 });
    });

    test("skips a difficulty with nothing left to suggest", () => {
        const problems = [
            problem(1, "trivial"),
            problem(2, "trivial"),
            problem(3, "medium"),
        ];
        // Both trivial problems submitted but not solved: nothing new to
        // suggest there, and easy has none at all.
        const result = suggestProblems(problems, { 1: rejected, 2: rejected });
        expect(result.level).toBe("medium");
    });

    test("leaves out solved and submitted problems, started ones first", () => {
        const problems = [
            problem(1, "easy"),
            problem(2, "easy"),
            problem(3, "easy"),
            problem(4, "easy"),
            problem(5, "easy"),
        ];
        const progress: Progress = { 1: accepted, 2: rejected, 3: started };
        expect(ids(suggestProblems(problems, progress).levelPicks)).toEqual([
            3, 5, 4,
        ]);
    });

    test("falls back to the hardest difficulty with problems left", () => {
        const problems = [problem(1, "easy"), problem(2, "medium")];
        const result = suggestProblems(problems, { 1: accepted, 2: accepted });
        expect(result).toMatchObject({
            level: null,
            levelTally: null,
            levelPicks: [],
            weakTopic: null,
            topicPicks: [],
        });

        const more = [...problems, problem(3, "medium"), problem(4, "medium")];
        // Averages medium, 1 of 3 solved: medium.
        expect(suggestProblems(more, { 1: accepted, 2: accepted }).level).toBe(
            "medium",
        );
        // Half of medium solved, so hard, but no hard left: medium.
        expect(
            suggestProblems(more, { 1: accepted, 2: accepted, 3: accepted })
                .level,
        ).toBe("medium");
    });

    test("suggests the weakest big enough topic near their level", () => {
        const problems = [
            // String: 3 of 4 solved.
            problem(1, "easy", [string]),
            problem(4, "trivial", [string]),
            problem(2, "easy", [string]),
            problem(3, "easy", [string]),
            // Graph: 0 of 4 solved.
            problem(10, "hard", [graph]),
            problem(11, "trivial", [graph]),
            problem(12, "easy", [graph]),
            problem(13, "medium", [graph]),
            // Math: 0 of 1, too small to count.
            problem(20, "easy", [math]),
        ];
        const result = suggestProblems(
            problems,
            // Mostly easy solved, 2 of 5 of those: easy.
            { 1: accepted, 2: accepted, 4: accepted },
            2,
        );
        expect(result.level).toBe("easy");
        expect(ids(result.levelPicks)).toEqual([20, 12]);
        expect(result.weakTopic).toMatchObject({
            slug: "graph",
            solved: 0,
            total: 4,
        });
        // Easy (12) is already a level pick; then closest to easy, easier
        // first: trivial (11) before medium (13).
        expect(ids(result.topicPicks)).toEqual([11, 13]);
    });

    test("ignores unrated problems for the level but not for topics", () => {
        const problems = [
            problem(1, null, [graph]),
            problem(2, null, [graph]),
            problem(3, null, [graph]),
        ];
        const result = suggestProblems(problems, {});
        expect(result.level).toBeNull();
        expect(result.weakTopic?.slug).toBe("graph");
        expect(ids(result.topicPicks)).toEqual([3, 2, 1]);
    });
});
