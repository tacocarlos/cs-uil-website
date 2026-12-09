"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "~/components/ui/dialog";
import {
    Form,
    FormControl,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "~/components/ui/form";
import { Input } from "~/components/ui/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "~/components/ui/select";
import {
    WRITTEN_COMPETITIONS,
    competitionLabel,
    type WrittenCompetition,
} from "~/lib/written/competitions";
import { api } from "~/trpc/react";
import { editWrittenScoreSchema, type EditWrittenScore } from "../form-schema";

export type EditableScore = {
    id: string;
    name: string;
    competition: WrittenCompetition | null;
    score: number;
    accuracy: number;
    takenAt: string;
};

/** Corrects one recorded written test; closes when saved. */
export function EditScoreDialog({
    score,
    onClose,
}: {
    score: EditableScore | null;
    onClose: () => void;
}) {
    return (
        <Dialog
            open={score !== null}
            onOpenChange={(open) => !open && onClose()}
        >
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Edit written score</DialogTitle>
                    <DialogDescription>{score?.name}</DialogDescription>
                </DialogHeader>
                {/* Keyed so the form starts from each score's values. */}
                {score && (
                    <EditScoreForm
                        key={score.id}
                        score={score}
                        onDone={onClose}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

function EditScoreForm({
    score,
    onDone,
}: {
    score: EditableScore;
    onDone: () => void;
}) {
    const form = useForm<EditWrittenScore>({
        resolver: zodResolver(editWrittenScoreSchema),
        defaultValues: {
            // Tests recorded before competitions were required have none.
            competition: score.competition ?? undefined,
            score: score.score,
            accuracy: score.accuracy,
            takenAt: score.takenAt,
        },
    });

    const utils = api.useUtils();
    const update = api.written.updateScore.useMutation({
        onSuccess: async () => {
            toast.success("Score updated.");
            // Leaderboards and statistics read these scores too.
            await utils.written.invalidate();
            onDone();
        },
        onError: (error) =>
            toast.error("Couldn't update the score: " + error.message),
    });

    return (
        <Form {...form}>
            <form
                onSubmit={form.handleSubmit((values) =>
                    update.mutate({ id: score.id, ...values }),
                )}
                className="space-y-4"
            >
                <FormField
                    control={form.control}
                    name="competition"
                    render={({ field }) => (
                        <FormItem>
                            <FormLabel>Competition</FormLabel>
                            <Select
                                onValueChange={field.onChange}
                                value={field.value}
                            >
                                <FormControl>
                                    <SelectTrigger className="w-full">
                                        <SelectValue placeholder="Select a competition" />
                                    </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                    {WRITTEN_COMPETITIONS.map((c) => (
                                        <SelectItem key={c} value={c}>
                                            {competitionLabel(c)}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <FormMessage />
                        </FormItem>
                    )}
                />

                <div className="grid gap-4 sm:grid-cols-2">
                    <FormField
                        control={form.control}
                        name="score"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Score (0–100)</FormLabel>
                                <FormControl>
                                    <Input
                                        type="number"
                                        min="0"
                                        max="100"
                                        {...field}
                                        onChange={(e) =>
                                            field.onChange(
                                                parseInt(e.target.value) || 0,
                                            )
                                        }
                                    />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                    <FormField
                        control={form.control}
                        name="accuracy"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Accuracy (0–1)</FormLabel>
                                <FormControl>
                                    <Input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        max="1"
                                        value={
                                            Number.isNaN(field.value)
                                                ? ""
                                                : field.value
                                        }
                                        onChange={(e) =>
                                            field.onChange(
                                                e.target.value === ""
                                                    ? Number.NaN
                                                    : parseFloat(
                                                          e.target.value,
                                                      ),
                                            )
                                        }
                                    />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                </div>

                <FormField
                    control={form.control}
                    name="takenAt"
                    render={({ field }) => (
                        <FormItem>
                            <FormLabel>Date taken</FormLabel>
                            <FormControl>
                                <Input type="date" {...field} />
                            </FormControl>
                            <FormMessage />
                        </FormItem>
                    )}
                />

                <DialogFooter>
                    <Button type="button" variant="outline" onClick={onDone}>
                        Cancel
                    </Button>
                    <Button type="submit" disabled={update.isPending}>
                        {update.isPending ? "Saving…" : "Save changes"}
                    </Button>
                </DialogFooter>
            </form>
        </Form>
    );
}
