/**
 * The app's access to https://api.lunaghs.dev, through the
 * @tacocarlos/luna-cs-uil SDK.
 *
 * Wraps the SDK with Next.js caching and the app's error handling (lists
 * come back empty and lookups null when the API is unavailable), and
 * converts API problems into the app-level Problem shape used by the UI.
 */

import {
    LunaCsUilClient,
    Difficulty,
    type Competition,
    type Problem as ApiProblem,
    type ShortProblem,
    type Tag,
    type TagWithCount,
} from "@tacocarlos/luna-cs-uil";
import type { CompetitionLevel } from "~/lib/problems/competition-levels";
import {
    asDifficulty,
    type Difficulty as ProblemDifficulty,
} from "~/lib/problems/topics";
import type { Problem } from "~/server/db/schema/types";

export { Difficulty };
export type { ApiProblem, Competition, ShortProblem, Tag, TagWithCount };

/** Tag applied to every fetch so the entire problem API cache can be
 * invalidated on demand via `revalidateTag(LUNAGHS_CACHE_TAG)`. */
export const LUNAGHS_CACHE_TAG = "lunaghs-problems-api";

/**
 * Revalidate every hour so the site stays fresh without hammering the API
 * on every request. (Next.js adds `next` to RequestInit.)
 */
const CACHE_OPTS: RequestInit = {
    next: { revalidate: 3600, tags: [LUNAGHS_CACHE_TAG] },
};

// Looks up the global fetch on each call, so tests can stub it.
const cachedFetch = (input: RequestInfo | URL, init?: RequestInit) =>
    fetch(input, { ...init, ...CACHE_OPTS });

// The cast only drops extras some runtimes add to fetch's type (Bun's
// `preconnect`), which the SDK doesn't use.
const client = new LunaCsUilClient({ fetch: cachedFetch as typeof fetch });

/** `request`'s result, or `fallback` if it fails. */
async function orElse<T, F>(request: Promise<T>, fallback: F) {
    try {
        return await request;
    } catch {
        return fallback;
    }
}

/**
 * Safely fetch the text content at a URL.
 * Returns an empty string on any error or if the URL is null/undefined.
 */
export async function fetchUrlContent(
    url: string | null | undefined,
): Promise<string> {
    if (!url) return "";
    try {
        const res = await fetch(url, CACHE_OPTS);
        if (!res.ok) return "";
        return res.text();
    } catch {
        return "";
    }
}

/** Extract the filename from the end of a URL path, or return null. */
export function filenameFromUrl(url: string | null | undefined): string | null {
    if (!url) return null;
    try {
        const pathname = new URL(url).pathname;
        return pathname.split("/").pop() ?? null;
    } catch {
        // Fall back to simple string split for non-standard URLs
        return url.split("/").pop() ?? null;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// API endpoint wrappers
// ─────────────────────────────────────────────────────────────────────────────

export function getAllMinimalProblems(): Promise<ShortProblem[]> {
    return orElse(client.problems.getAllProblems(), []);
}

/** Every tag, alphabetically by name, with how many problems have it. */
export function getAllTags(): Promise<TagWithCount[]> {
    return orElse(client.tags.getAllTags(), []);
}

/**
 * The full problem, with the reference solution and hidden test URLs, so
 * server-side only. Returns null if the problem doesn't exist (404) or the
 * request fails.
 */
export function getProblemById(id: number): Promise<ApiProblem | null> {
    return orElse(client.problems.getProblemById({ id }), null);
}

/** The statement as markdown, with figure links resolved to their images. */
export function getProblemMarkdown(id: number): Promise<string | null> {
    return orElse(client.getProblemStatement(id), null);
}

export function getAllCompetitions(): Promise<Competition[]> {
    return orElse(client.competitions.getAllCompetitions(), []);
}

export function getCompetitionProblems(
    competitionId: number,
): Promise<ApiProblem[]> {
    return orElse(
        client.competitions.getCompetitionProblems({ id: competitionId }),
        [],
    );
}

/** Returns null if the competition doesn't exist or the request fails. */
export function getCompetitionById(
    competitionId: number,
): Promise<Competition | null> {
    return orElse(
        client.competitions.getCompetitionById({ id: competitionId }),
        null,
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// App-level mapping helpers
// ─────────────────────────────────────────────────────────────────────────────

/** A competition's level; competitions without one count as custom. */
export function competitionLevel(competition: Competition): CompetitionLevel {
    return competition.level ?? "custom";
}

/**
 * Converts a raw API problem + its parent competition into the shape used
 * throughout the app (mirrors the old Drizzle `Problem` type).
 *
 * Fetches markdown, student sample data, and sample output in parallel.
 * Leaves out the solution and hidden test data, which only grading reads
 * (server-side, from the ApiProblem).
 */
export async function toAppProblem(
    apiProblem: ApiProblem,
    competition: Competition,
): Promise<Problem> {
    const [markdown, defaultInput, sampleOutput] = await Promise.all([
        getProblemMarkdown(apiProblem.id),
        fetchUrlContent(apiProblem.studentDataUrl),
        fetchUrlContent(apiProblem.studentOutputUrl),
    ]);

    return {
        id: apiProblem.id,
        problemName: apiProblem.name,
        competitionYear: competition.year,
        competitionLevel: competitionLevel(competition),
        problemText: markdown ?? "",
        programName: "",
        sampleOutput,
        inputFileName: filenameFromUrl(apiProblem.studentDataUrl),
        defaultInputFile: defaultInput || null,
        enabled: true,
        difficulty: asDifficulty(apiProblem.difficulty),
        tags: apiProblem.tags.map(({ slug, name }) => ({ slug, name })),
    };
}

/**
 * The app-level problem with this ID, or null if the problem or its
 * competition can't be found.
 */
export async function getAppProblem(id: number): Promise<Problem | null> {
    const apiProblem = await getProblemById(id);
    if (!apiProblem) return null;
    const competition = await getCompetitionById(apiProblem.competition);
    if (!competition) return null;
    return toAppProblem(apiProblem, competition);
}

/**
 * An API problem without the reference solution or hidden test data, safe
 * to send to browsers. Only server-side grading may see the full problem.
 * Built from an allow-list, so fields the API adds later stay private.
 */
export type PublicApiProblem = Pick<
    ApiProblem,
    | "id"
    | "competition"
    | "createdAt"
    | "updatedAt"
    | "name"
    | "number"
    | "problemTextUrl"
    | "studentDataUrl"
    | "studentOutputUrl"
    | "difficulty"
    | "tags"
>;

export function toPublicProblem(problem: ApiProblem): PublicApiProblem {
    return {
        id: problem.id,
        competition: problem.competition,
        createdAt: problem.createdAt,
        updatedAt: problem.updatedAt,
        name: problem.name,
        number: problem.number,
        problemTextUrl: problem.problemTextUrl,
        studentDataUrl: problem.studentDataUrl,
        studentOutputUrl: problem.studentOutputUrl,
        difficulty: problem.difficulty,
        tags: problem.tags,
    };
}

/** A problem as the Past Problems list shows it: no statement or samples,
 * which the preview loads when needed. */
export interface ProblemSummary {
    id: number;
    problemName: string;
    number: number;
    competitionYear: number;
    competitionLevel: CompetitionLevel;
    difficulty: ProblemDifficulty | null;
    tags: Tag[];
}

/**
 * Joins problems to their competitions, newest competition first, then by
 * problem number. Problems whose competition is missing are left out.
 */
export function toProblemSummaries(
    problems: readonly ShortProblem[],
    competitions: readonly Competition[],
): ProblemSummary[] {
    const byId = new Map(competitions.map((c) => [c.id, c]));
    return problems
        .flatMap((problem) => {
            const competition = byId.get(problem.competitionId);
            return competition ? [{ problem, competition }] : [];
        })
        .sort(
            (a, b) =>
                b.competition.year - a.competition.year ||
                a.problem.number - b.problem.number ||
                a.competition.id - b.competition.id,
        )
        .map(({ problem, competition }) => ({
            id: problem.id,
            problemName: problem.name,
            number: problem.number,
            competitionYear: competition.year,
            competitionLevel: competitionLevel(competition),
            difficulty: asDifficulty(problem.difficulty),
            tags: problem.tags.map(({ slug, name }) => ({ slug, name })),
        }));
}

/**
 * Every problem for the Past Problems list, in two requests (problems and
 * competitions) however many problems there are. Statements and samples
 * load per problem, in the preview.
 */
export async function getProblemSummaries(): Promise<ProblemSummary[]> {
    const [problems, competitions] = await Promise.all([
        getAllMinimalProblems(),
        getAllCompetitions(),
    ]);
    return toProblemSummaries(problems, competitions);
}
