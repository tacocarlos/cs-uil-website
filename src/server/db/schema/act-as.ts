import { index } from "drizzle-orm/pg-core";
import { user } from "./auth";
import createTable, { cascadeFk } from "./createTable";

/** Who acted as whom (src/server/act-as-plugin.ts), for site admins. */
export const actAsLog = createTable(
    "act_as_log",
    (d) => ({
        id: d.serial().primaryKey(),
        /** The site admin or teacher. */
        actorId: d.text().notNull(),
        /** The user they acted as. */
        userId: d.text().notNull(),
        /** The temporary session; not a foreign key, since it's deleted. */
        sessionId: d.text().notNull().unique(),
        /** Teachers can only practice as them; site admins can do anything. */
        practiceOnly: d.boolean("viewOnly").notNull(),
        startedAt: d.timestamp().defaultNow().notNull(),
        /** When the session ends by itself. */
        expiresAt: d.timestamp().notNull(),
        /** When it was stopped; null if it's running or just expired. */
        endedAt: d.timestamp(),
    }),
    (t) => [
        cascadeFk("act_as_log_actor_id_fk", t.actorId, user.id),
        cascadeFk("act_as_log_user_id_fk", t.userId, user.id),
        index("act_as_log_started_idx").on(t.startedAt),
    ],
);
