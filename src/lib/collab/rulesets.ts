import { z } from "zod";

/**
 * A collaborative room's rules: who can join and invite, who submits and
 * gets credit, and what each member may do. Stored per room (jsonb),
 * enforced by the server, and sent to the client so the UI matches.
 */
export const roomRulesSchema = z.object({
    /** invited: anyone signed in with an invite; contest-team: the team's members. */
    join: z.enum(["invited", "contest-team"]),
    /** Who may invite people. */
    invite: z.enum(["host", "members"]),
    maxParticipants: z.number().int().min(2).max(8),
    /** Who may press Submit. */
    submit: z.enum(["host", "anyone"]),
    /** Who a submission counts for: members connected at the time, or the submitter. */
    credit: z.enum(["connected", "submitter"]),
    /** Who may run code against their own test input. */
    run: z.enum(["anyone", "host", "none"]),
    /** Share identical runs' results (a short-lived run cache). */
    shareRuns: z.boolean(),
    /** Who may change the shared language. */
    changeLanguage: z.enum(["host", "anyone"]),
    /** Who may reset the code to the starter. */
    resetCode: z.enum(["host", "anyone", "none"]),
    /** LSP autocomplete and diagnostics. */
    codeIntelligence: z.boolean(),
    timeLimitMinutes: z.number().int().min(5).max(600).nullable(),
    /**
     * Members may save a copy of the room's code and whiteboard to their
     * own editor (the host always may). Rooms from before this rule have
     * no value, which counts as on.
     */
    saveCopy: z.boolean().default(true),
});

export type RoomRules = z.infer<typeof roomRulesSchema>;

export const RULESETS = ["practice", "contest", "custom"] as const;
export type Ruleset = (typeof RULESETS)[number];

/** The named rulesets' rules. Custom rooms start from one and edit it. */
export const PRESETS = {
    practice: {
        join: "invited",
        invite: "members",
        maxParticipants: 4,
        submit: "host",
        credit: "connected",
        run: "anyone",
        shareRuns: true,
        changeLanguage: "anyone",
        resetCode: "host",
        codeIntelligence: true,
        timeLimitMinutes: null,
        saveCopy: true,
    },
    // For a team in a group contest (not available yet). The contest's
    // own start and end times apply.
    contest: {
        join: "contest-team",
        invite: "host",
        maxParticipants: 3,
        submit: "host",
        credit: "connected",
        run: "anyone",
        shareRuns: true,
        changeLanguage: "host",
        resetCode: "host",
        codeIntelligence: true,
        timeLimitMinutes: null,
        saveCopy: true,
    },
} as const satisfies Record<Exclude<Ruleset, "custom">, RoomRules>;

/**
 * Rules a host may choose for a custom room: anything, except that joining
 * is by invite (contest teams only exist in contest rooms).
 */
export const customRulesSchema = roomRulesSchema.extend({
    join: z.literal("invited"),
});

/** Rulesets students can pick when starting a room. */
export const CREATABLE_RULESETS = ["practice", "custom"] as const;

/** Labels for the UI. */
export const RULESET_LABELS: Record<Ruleset, string> = {
    practice: "Practice",
    contest: "Contest",
    custom: "Custom",
};

/** Whether someone may do something that a rule limits to the host. */
function allows(
    rule: "host" | "anyone" | "members" | "none",
    isHost: boolean,
): boolean {
    return (
        rule === "anyone" || rule === "members" || (rule === "host" && isHost)
    );
}

/** What a member may do under `rules`, depending on whether they're the current host. */
export function permissions(rules: RoomRules, isHost: boolean) {
    return {
        invite: allows(rules.invite, isHost),
        submit: allows(rules.submit, isHost),
        run: allows(rules.run, isHost),
        changeLanguage: allows(rules.changeLanguage, isHost),
        resetCode: allows(rules.resetCode, isHost),
        /** Saving a copy of the room's work to their own editor. */
        saveCopy: isHost || rules.saveCopy !== false,
        /** Removing members and revoking or restoring invites. */
        manageMembers: isHost,
    };
}

export type RoomPermissions = ReturnType<typeof permissions>;

/** Rules with a fixed set of choices, as the UI words them. */
export const RULE_CHOICES = {
    invite: {
        label: "Who can invite",
        options: { host: "The host", members: "Any member" },
    },
    submit: {
        label: "Who can submit",
        options: { host: "The host", anyone: "Any member" },
    },
    credit: {
        label: "A submission counts for",
        options: {
            connected: "Everyone connected",
            submitter: "Only the submitter",
        },
    },
    run: {
        label: "Who can run code",
        options: { anyone: "Any member", host: "The host", none: "Nobody" },
    },
    changeLanguage: {
        label: "Who can change the language",
        options: { host: "The host", anyone: "Any member" },
    },
    resetCode: {
        label: "Who can reset the code",
        options: { host: "The host", anyone: "Any member", none: "Nobody" },
    },
} as const satisfies {
    [K in keyof RoomRules]?: {
        label: string;
        options: Record<RoomRules[K] & string, string>;
    };
};

/** On/off rules, as the UI words them. */
export const RULE_SWITCHES = {
    shareRuns: "Share identical runs between members",
    codeIntelligence: "Autocomplete and error checking",
    saveCopy: "Members can save a copy to their editor",
} as const satisfies { [K in keyof RoomRules]?: string };

export type ChoiceRule = keyof typeof RULE_CHOICES;
export type SwitchRule = keyof typeof RULE_SWITCHES;
