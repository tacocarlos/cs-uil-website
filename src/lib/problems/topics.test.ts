import { describe, expect, test } from "vitest";
import {
    asDifficulty,
    difficultyMix,
    matchesTopic,
    NO_TOPIC_FILTER,
    pastProblemsHref,
    tagsOf,
    topicFilterFromParams,
} from "./topics";

const string = { slug: "string", name: "String" };
const graph = { slug: "graph", name: "Graph" };
const array = { slug: "array", name: "Array" };

describe("asDifficulty", () => {
    test("accepts known difficulties", () => {
        expect(asDifficulty("medium")).toBe("medium");
    });

    test("is null for missing or unknown ones", () => {
        expect(asDifficulty(null)).toBeNull();
        expect(asDifficulty(undefined)).toBeNull();
        expect(asDifficulty("impossible")).toBeNull();
    });
});

describe("matchesTopic", () => {
    const problem = { difficulty: "easy", tags: [string, graph] };

    test("matches everything with no filter", () => {
        expect(matchesTopic(problem, NO_TOPIC_FILTER)).toBe(true);
    });

    test("filters by difficulty", () => {
        expect(matchesTopic(problem, { difficulty: "easy", tag: "all" })).toBe(
            true,
        );
        expect(matchesTopic(problem, { difficulty: "hard", tag: "all" })).toBe(
            false,
        );
    });

    test("filters by tag", () => {
        expect(matchesTopic(problem, { difficulty: "all", tag: "graph" })).toBe(
            true,
        );
        expect(matchesTopic(problem, { difficulty: "all", tag: "array" })).toBe(
            false,
        );
    });

    test("needs both to match", () => {
        expect(
            matchesTopic(problem, { difficulty: "hard", tag: "graph" }),
        ).toBe(false);
    });

    test("unrated problems never match a difficulty", () => {
        expect(
            matchesTopic(
                { difficulty: null, tags: [] },
                { difficulty: "easy", tag: "all" },
            ),
        ).toBe(false);
    });
});

describe("topicFilterFromParams", () => {
    test("reads difficulty and tag", () => {
        expect(
            topicFilterFromParams({ difficulty: "hard", tag: "graph" }),
        ).toEqual({ difficulty: "hard", tag: "graph" });
    });

    test("ignores unknown difficulties and takes the first repeat", () => {
        expect(
            topicFilterFromParams({ difficulty: "nope", tag: ["a", "b"] }),
        ).toEqual({ difficulty: "all", tag: "a" });
    });

    test("is no filter without params", () => {
        expect(topicFilterFromParams({})).toEqual(NO_TOPIC_FILTER);
    });
});

describe("pastProblemsHref", () => {
    test("links to the filtered list", () => {
        expect(pastProblemsHref({ tag: "graph" })).toBe(
            "/resources/past-problem?tag=graph",
        );
        expect(pastProblemsHref({ difficulty: "easy", tag: "all" })).toBe(
            "/resources/past-problem?difficulty=easy",
        );
        expect(pastProblemsHref({})).toBe("/resources/past-problem");
    });
});

describe("tagsOf", () => {
    test("collects tags by name with counts", () => {
        expect(
            tagsOf([{ tags: [string, graph] }, { tags: [string, array] }]),
        ).toEqual([
            { ...array, count: 1 },
            { ...graph, count: 1 },
            { ...string, count: 2 },
        ]);
    });
});

describe("difficultyMix", () => {
    test("counts each difficulty, easiest first, skipping empty ones", () => {
        expect(
            difficultyMix([
                { difficulty: "hard" },
                { difficulty: "easy" },
                { difficulty: "hard" },
                { difficulty: null },
            ]),
        ).toEqual([
            { difficulty: "easy", count: 1 },
            { difficulty: "hard", count: 2 },
            { difficulty: "unrated", count: 1 },
        ]);
    });

    test("is empty for no problems", () => {
        expect(difficultyMix([])).toEqual([]);
    });
});
