import { foreignKey, index, primaryKey } from "drizzle-orm/pg-core";
import { DEFAULT_MAX_POINTS } from "~/lib/problems/scoring";
import createTable, { cascadeFk } from "./createTable";

import { user } from "./auth";
import { collabSubmission } from "./collab";
import { randomUUID } from "crypto";

export const submission = createTable(
    "submission",
    (d) => ({
        id: d.text().primaryKey().$defaultFn(randomUUID),
        problemId: d.integer().notNull(),
        userId: d.text().notNull(),
        timeSubmitted: d.timestamp().defaultNow().notNull(),
        points: d.integer().notNull().default(0),
        maxPoints: d.integer().notNull().default(DEFAULT_MAX_POINTS),
        accepted: d.boolean().default(false),
        submittedCode: d.text().notNull(),
        isStudentVisible: d.boolean().notNull().default(true),
        attemptNumber: d.integer().notNull().default(1),
        /**
         * Set when the submission was made in a collaborative room: the room's
         * submission, which credits every member connected at the time.
         * Cleared when the room is deleted.
         */
        collabSubmissionId: d.text(),
        /** Who pressed Submit, for submissions made in a room (often the host). */
        submittedById: d.text(),
        /**
         * The teacher or site admin whose session it was made in, while
         * acting as the student (src/server/act-as-plugin.ts).
         */
        actedById: d.text(),
    }),
    (t) => [
        index("problem_idx").on(t.problemId),
        index("user_idx").on(t.userId),
        cascadeFk("submission_user_id_fk", t.userId, user.id),
        index("submission_collab_submission_idx").on(t.collabSubmissionId),
        foreignKey({
            name: "submission_collab_submission_id_fk",
            columns: [t.collabSubmissionId],
            foreignColumns: [collabSubmission.id],
        }).onDelete("set null"),
        foreignKey({
            name: "submission_submitted_by_id_fk",
            columns: [t.submittedById],
            foreignColumns: [user.id],
        }).onDelete("set null"),
        foreignKey({
            name: "submission_acted_by_id_fk",
            columns: [t.actedById],
            foreignColumns: [user.id],
        }).onDelete("set null"),
    ],
);

export type Submission = typeof submission.$inferSelect;

/**
 * Practice problems a user has run code on, one row per user and problem,
 * so problem lists can show "started" before any submission. Contest runs
 * aren't recorded: they belong to their contest.
 */
export const problemRun = createTable(
    "problem_run",
    (d) => ({
        userId: d.text().notNull(),
        problemId: d.integer().notNull(),
        firstRunAt: d.timestamp().defaultNow().notNull(),
        lastRunAt: d.timestamp().defaultNow().notNull(),
    }),
    (t) => [
        primaryKey({ columns: [t.userId, t.problemId] }),
        cascadeFk("problem_run_user_id_fk", t.userId, user.id),
    ],
);
