import { describe, expect, test } from "vitest";
import type { Submission } from "~/server/db/schema/submission";
import {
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
        // Both trivial problems submitted but not solved: under half
        // solved, but nothing new to suggest there.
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
        // Medium is 1 of 3 solved, so under half: medium.
        expect(suggestProblems(more, { 1: accepted, 2: accepted }).level).toBe(
            "medium",
        );
        // Everything at least half solved: the hardest with problems left.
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
            // Trivial 1 of 2 solved, so on to easy.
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
