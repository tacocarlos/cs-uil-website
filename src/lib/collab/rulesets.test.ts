import { describe, expect, test } from "vitest";
import {
    PRESETS,
    RULE_CHOICES,
    RULE_SWITCHES,
    customRulesSchema,
    permissions,
    roomRulesSchema,
} from "./rulesets";

describe("presets", () => {
    test.each(Object.entries(PRESETS))("%s is valid", (_, rules) => {
        expect(roomRulesSchema.parse(rules)).toEqual(rules);
    });
});

describe("custom rules", () => {
    test("accept edits to a preset", () => {
        const rules = { ...PRESETS.practice, maxParticipants: 6, run: "host" };
        expect(customRulesSchema.parse(rules)).toEqual(rules);
    });

    test("can't use contest-team joining", () => {
        expect(() =>
            customRulesSchema.parse({
                ...PRESETS.practice,
                join: "contest-team",
            }),
        ).toThrow();
    });

    test("reject out-of-range sizes and time limits", () => {
        for (const change of [
            { maxParticipants: 1 },
            { maxParticipants: 9 },
            { timeLimitMinutes: 1 },
        ]) {
            expect(() =>
                customRulesSchema.parse({ ...PRESETS.practice, ...change }),
            ).toThrow();
        }
    });
});

describe("permissions", () => {
    test("practice: anyone runs and switches language, only the host submits", () => {
        const member = permissions(PRESETS.practice, false);
        const host = permissions(PRESETS.practice, true);
        expect(member).toMatchObject({
            invite: true,
            run: true,
            changeLanguage: true,
            submit: false,
            resetCode: false,
            manageMembers: false,
        });
        expect(host).toMatchObject({
            submit: true,
            resetCode: true,
            manageMembers: true,
        });
    });

    test("none allows nobody, not even the host", () => {
        const rules = {
            ...PRESETS.practice,
            run: "none",
            resetCode: "none",
        } as const;
        expect(permissions(rules, true)).toMatchObject({
            run: false,
            resetCode: false,
        });
    });

    test("host-only invites", () => {
        expect(permissions(PRESETS.contest, false).invite).toBe(false);
        expect(permissions(PRESETS.contest, true).invite).toBe(true);
    });
});

describe("rule labels", () => {
    test.each(Object.entries(RULE_CHOICES))(
        "%s labels every option",
        (rule, { options }) => {
            const schema = roomRulesSchema.shape[
                rule as keyof typeof RULE_CHOICES
            ] as unknown as { options: string[] };
            expect(Object.keys(options).sort()).toEqual(
                [...schema.options].sort(),
            );
        },
    );

    test("every rule a host can edit has a label", () => {
        const labelled = [
            ...Object.keys(RULE_CHOICES),
            ...Object.keys(RULE_SWITCHES),
            "maxParticipants",
        ];
        // Fixed for custom rooms, or not used yet.
        const unlabelled = ["join", "timeLimitMinutes"];
        expect([...labelled, ...unlabelled].sort()).toEqual(
            Object.keys(roomRulesSchema.shape).sort(),
        );
    });
});
