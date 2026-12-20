import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "~/server/db";
import { user } from "~/server/db/schema/auth";
import {
    collabMember,
    collabRoom,
    collabSubmission,
    type CollabRoom,
} from "~/server/db/schema/collab";
import { submission } from "~/server/db/schema/submission";
import { gradeSubmission } from "~/lib/problems/judge/grade-submission";
import { DEFAULT_MAX_POINTS, practicePoints } from "~/lib/problems/scoring";
import type { RoomRules } from "~/lib/collab/rulesets";

type History = { attempts: number; solved: boolean };

/**
 * Who a room submission counts for, and their attempt number and points.
 * Members who already solved the problem are left out, as on the practice
 * page, so a later wrong answer can't cost them anything.
 */
export function planCredits({
    credit,
    submitterId,
    connectedIds,
    history,
    accepted,
}: {
    credit: RoomRules["credit"];
    submitterId: string;
    /** Members connected right now (from the gateway's presence reports). */
    connectedIds: string[];
    history: Map<string, History>;
    accepted: boolean;
}) {
    // The submitter counts even if presence hasn't caught up with them.
    const ids =
        credit === "connected"
            ? [...new Set([submitterId, ...connectedIds])]
            : [submitterId];
    return ids.flatMap((userId) => {
        const past = history.get(userId) ?? { attempts: 0, solved: false };
        if (past.solved) return [];
        const attemptNumber = past.attempts + 1;
        return [
            {
                userId,
                attemptNumber,
                points: accepted ? practicePoints(attemptNumber) : 0,
            },
        ];
    });
}

/**
 * Judges `code` once for a room's problem and records it for every member
 * it counts for (`rules.credit`). The caller checks the submitter may submit.
 */
export async function submitInRoom(
    room: CollabRoom & { problemId: number },
    submitterId: string,
    code: string,
    languageId: string,
) {
    const connected = await db
        .select({ userId: collabMember.userId })
        .from(collabMember)
        .where(
            and(
                eq(collabMember.roomId, room.id),
                eq(collabMember.connected, true),
            ),
        );

    const graded = await gradeSubmission(room.problemId, code, languageId);

    const candidates = [submitterId, ...connected.map((m) => m.userId)];
    const [past, visibility] = await Promise.all([
        db
            .select({
                userId: submission.userId,
                attempts: count(),
                solved: sql<boolean>`coalesce(bool_or(${submission.accepted}), false)`,
            })
            .from(submission)
            .where(
                and(
                    eq(submission.problemId, room.problemId),
                    inArray(submission.userId, candidates),
                ),
            )
            .groupBy(submission.userId),
        db
            .select({ id: user.id, show: user.showSubmissionScores })
            .from(user)
            .where(inArray(user.id, candidates)),
    ]);
    const credits = planCredits({
        credit: room.rules.credit,
        submitterId,
        connectedIds: connected.map((m) => m.userId),
        history: new Map(past.map((p) => [p.userId, p])),
        accepted: graded.accepted,
    });
    const showScores = new Map(visibility.map((v) => [v.id, v.show]));

    const id = await db.transaction(async (tx) => {
        const [row] = await tx
            .insert(collabSubmission)
            .values({
                roomId: room.id,
                problemId: room.problemId,
                submittedById: submitterId,
                languageId,
                accepted: graded.accepted,
                status: graded.result.status,
                compileOutput: graded.result.compile_output,
            })
            .returning({ id: collabSubmission.id });
        if (credits.length > 0) {
            await tx.insert(submission).values(
                credits.map((c) => ({
                    problemId: room.problemId,
                    userId: c.userId,
                    maxPoints: DEFAULT_MAX_POINTS,
                    points: c.points,
                    accepted: graded.accepted,
                    isStudentVisible: showScores.get(c.userId) ?? true,
                    submittedCode: code,
                    attemptNumber: c.attemptNumber,
                    collabSubmissionId: row!.id,
                    submittedById: submitterId,
                })),
            );
        }
        await tx
            .update(collabRoom)
            .set({ lastActiveAt: new Date() })
            .where(eq(collabRoom.id, room.id));
        return row!.id;
    });

    // Server log only; the expected output must not reach students.
    console.dir({
        roomId: room.id,
        submitterId,
        problemId: room.problemId,
        credited: credits.map((c) => c.userId),
        accepted: graded.accepted,
        distance: graded.distance,
        output: graded.actual,
        expected: graded.expected,
    });

    return { id, accepted: graded.accepted, credited: credits.length };
}

/**
 * A room's submissions (newest first), with who submitted, the verdict, and
 * who each counted for. No program output (it could echo the hidden input).
 */
export async function listRoomSubmissions(
    roomId: string,
    { id, limit = 50 }: { id?: string; limit?: number } = {},
) {
    const rows = await db
        .select({
            id: collabSubmission.id,
            submittedById: collabSubmission.submittedById,
            submittedBy: user.name,
            languageId: collabSubmission.languageId,
            accepted: collabSubmission.accepted,
            status: collabSubmission.status,
            compileOutput: collabSubmission.compileOutput,
            createdAt: collabSubmission.createdAt,
        })
        .from(collabSubmission)
        .innerJoin(user, eq(collabSubmission.submittedById, user.id))
        .where(
            and(
                eq(collabSubmission.roomId, roomId),
                id === undefined ? undefined : eq(collabSubmission.id, id),
            ),
        )
        .orderBy(desc(collabSubmission.createdAt))
        .limit(limit);
    if (rows.length === 0) return [];

    const credited = await db
        .select({
            submissionId: submission.collabSubmissionId,
            userId: user.id,
            name: user.name,
        })
        .from(submission)
        .innerJoin(user, eq(submission.userId, user.id))
        .where(
            inArray(
                submission.collabSubmissionId,
                rows.map((r) => r.id),
            ),
        )
        .orderBy(user.name);
    return rows.map((row) => ({
        ...row,
        credited: credited
            .filter((c) => c.submissionId === row.id)
            .map(({ userId, name }) => ({ userId, name })),
    }));
}

/** One of a room's submissions, or null if it isn't one of them. */
export async function getRoomSubmission(roomId: string, id: string) {
    const [found] = await listRoomSubmissions(roomId, { id, limit: 1 });
    return found ?? null;
}
