"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import {
    PRESETS,
    RULE_CHOICES,
    RULE_SWITCHES,
    type ChoiceRule,
    type RoomRules,
    type SwitchRule,
} from "~/lib/collab/rulesets";
import { api } from "~/trpc/react";
import { saveCarry, type RoomCarry } from "./room-carry";

/** Rules a custom room can have: like Practice, but by invite only. */
type CustomRules = RoomRules & { join: "invited" };

const PRACTICE: CustomRules = { ...PRESETS.practice };

/**
 * Starts a room (for a problem, or a sandbox room without one) and opens it.
 * Practice uses the standard rules; Custom lets the host change them.
 */
export function StartRoomDialog({
    problemId,
    currentWork,
    children,
}: {
    problemId?: number;
    /**
     * The code and whiteboard on the page the room is started from, which
     * the room can start with.
     */
    currentWork?: () => Promise<RoomCarry | null>;
    /** The button that opens the dialog. */
    children: ReactNode;
}) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [ruleset, setRuleset] = useState<"practice" | "custom">("practice");
    const [rules, setRules] = useState<CustomRules>(PRACTICE);
    const [bringWork, setBringWork] = useState(true);
    const [gathering, setGathering] = useState(false);
    const create = api.collab.create.useMutation({
        onError: (error) => toast.error(error.message),
    });

    async function start() {
        let carry: RoomCarry | null = null;
        if (currentWork && bringWork) {
            setGathering(true);
            try {
                carry = await currentWork();
            } catch {
                // Couldn't read it: start fresh rather than not at all.
            } finally {
                setGathering(false);
            }
        }
        const room = await create
            .mutateAsync(
                ruleset === "custom"
                    ? { ruleset, rules, problemId }
                    : { ruleset, problemId },
            )
            .catch(() => undefined);
        if (!room) return;
        if (carry) saveCarry(room.id, carry);
        router.push(`/rooms/${room.id}`);
    }
    const starting = gathering || create.isPending;

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>{children}</DialogTrigger>
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>
                        {problemId === undefined
                            ? "Start a sandbox room"
                            : "Solve together"}
                    </DialogTitle>
                    <DialogDescription>
                        Everyone you invite edits the same code. You&apos;re the
                        host: you submit for the room, and get control back
                        whenever you return.
                    </DialogDescription>
                </DialogHeader>

                <RadioGroup
                    value={ruleset}
                    onValueChange={(v) => setRuleset(v as typeof ruleset)}
                    className="gap-3"
                >
                    <RulesetOption value="practice" title="Practice">
                        Up to {PRACTICE.maxParticipants} people. Anyone can run
                        code, invite, and change the language; the host submits
                        for everyone connected.
                    </RulesetOption>
                    <RulesetOption value="custom" title="Custom">
                        Choose who can do what.
                    </RulesetOption>
                </RadioGroup>

                {ruleset === "custom" && (
                    <RulesEditor rules={rules} onChange={setRules} />
                )}

                {currentWork && (
                    <div className="flex items-center justify-between gap-4">
                        <Label
                            htmlFor="bring-work"
                            className="flex-col items-start gap-1"
                        >
                            <span>Start with my code and whiteboard</span>
                            <span className="text-muted-foreground text-xs font-normal">
                                Otherwise the room starts from scratch.
                            </span>
                        </Label>
                        <Switch
                            id="bring-work"
                            checked={bringWork}
                            onCheckedChange={setBringWork}
                        />
                    </div>
                )}

                <DialogFooter>
                    <Button variant="outline" onClick={() => setOpen(false)}>
                        Cancel
                    </Button>
                    <Button onClick={() => void start()} disabled={starting}>
                        {starting ? "Starting…" : "Start room"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function RulesetOption({
    value,
    title,
    children,
}: {
    value: string;
    title: string;
    children: ReactNode;
}) {
    const id = `ruleset-${value}`;
    return (
        <Label
            htmlFor={id}
            className="has-[[data-state=checked]]:border-primary flex cursor-pointer items-start gap-3 rounded-md border p-3 font-normal"
        >
            <RadioGroupItem id={id} value={value} className="mt-0.5" />
            <span className="flex flex-col gap-1">
                <span className="font-medium">{title}</span>
                <span className="text-muted-foreground text-xs">
                    {children}
                </span>
            </span>
        </Label>
    );
}

function RulesEditor({
    rules,
    onChange,
}: {
    rules: CustomRules;
    onChange: (rules: CustomRules) => void;
}) {
    const set = (patch: Partial<Omit<RoomRules, "join">>) =>
        onChange({ ...rules, ...patch });
    return (
        <div className="flex flex-col gap-3 rounded-md border p-3">
            <div className="flex items-center justify-between gap-4">
                <Label htmlFor="rule-max">People in the room</Label>
                <Input
                    id="rule-max"
                    type="number"
                    min={2}
                    max={8}
                    value={rules.maxParticipants}
                    onChange={(e) =>
                        set({
                            maxParticipants: Math.min(
                                8,
                                Math.max(2, Number(e.target.value) || 2),
                            ),
                        })
                    }
                    className="w-20"
                />
            </div>
            {(Object.keys(RULE_CHOICES) as ChoiceRule[]).map((rule) => {
                const { label, options } = RULE_CHOICES[rule];
                return (
                    <div
                        key={rule}
                        className="flex items-center justify-between gap-4"
                    >
                        <Label htmlFor={`rule-${rule}`}>{label}</Label>
                        <Select
                            value={rules[rule]}
                            onValueChange={(value) => set({ [rule]: value })}
                        >
                            <SelectTrigger
                                id={`rule-${rule}`}
                                className="w-44"
                                size="sm"
                            >
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {Object.entries(options).map(
                                    ([value, text]) => (
                                        <SelectItem key={value} value={value}>
                                            {text}
                                        </SelectItem>
                                    ),
                                )}
                            </SelectContent>
                        </Select>
                    </div>
                );
            })}
            {(Object.keys(RULE_SWITCHES) as SwitchRule[]).map((rule) => (
                <div
                    key={rule}
                    className="flex items-center justify-between gap-4"
                >
                    <Label htmlFor={`rule-${rule}`}>
                        {RULE_SWITCHES[rule]}
                    </Label>
                    <Switch
                        id={`rule-${rule}`}
                        checked={rules[rule]}
                        onCheckedChange={(checked) => set({ [rule]: checked })}
                    />
                </div>
            ))}
        </div>
    );
}
