import { z } from "zod";
import { WRITTEN_COMPETITIONS } from "~/lib/written/competitions";

export const CompetitionEnum = z.enum(WRITTEN_COMPETITIONS);

export const writtenScoreFormSchema = z.object({
    userId: z.string().min(1, "Please select a user"),
    competition: CompetitionEnum,
    score: z
        .number()
        .int()
        .min(0, "Score must be at least 0")
        .max(100, "Score must be at most 100"),
    accuracy: z.number().min(0).max(1).optional(),
    takenAt: z.string().optional(),
});

/** Correcting a recorded test: every field but the student. */
export const editWrittenScoreSchema = writtenScoreFormSchema
    .omit({ userId: true })
    .extend({
        accuracy: z
            .number("Accuracy is required")
            .min(0, "Accuracy must be at least 0")
            .max(1, "Accuracy must be at most 1"),
        takenAt: z.iso.date("Please pick a date"),
    });

export type EditWrittenScore = z.infer<typeof editWrittenScoreSchema>;

export type Competition = z.infer<typeof CompetitionEnum>;
