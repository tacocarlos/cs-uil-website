import { useId, useMemo, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import type { ShortProblem } from "~/lib/api/lunaghs";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { cn } from "~/lib/utils";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "~/components/ui/select";
import { DifficultyBadge, TagBadges } from "~/components/problems/topic-badges";
import {
    DIFFICULTIES,
    DIFFICULTY_LABELS,
    matchesTopic,
    NO_TOPIC_FILTER,
    tagsOf,
    type TopicFilter,
} from "~/lib/problems/topics";

/**
 * Searchable list of problems from the problems API, filterable by
 * difficulty and topic, hiding any whose ID is in `excludeIds`. Clicking a row calls `onSelect`; `renderAction` adds a
 * trailing element (e.g. an add button) to each row.
 */
export function ProblemSearchList({
    problems,
    isLoading,
    excludeIds,
    search,
    onSearchChange,
    onSelect,
    selectedId,
    renderAction,
    label,
    listClassName,
}: {
    problems: ShortProblem[];
    isLoading: boolean;
    excludeIds: Set<number>;
    search: string;
    onSearchChange: (search: string) => void;
    onSelect: (problem: ShortProblem) => void;
    selectedId?: number;
    renderAction?: (problem: ShortProblem) => ReactNode;
    label?: string;
    /** Sets the list's height, e.g. "h-72". */
    listClassName?: string;
}) {
    const inputId = useId();
    const [topic, setTopic] = useState<TopicFilter>(NO_TOPIC_FILTER);
    const tags = useMemo(() => tagsOf(problems), [problems]);
    const query = search.toLowerCase();
    const visible = problems.filter(
        (p) =>
            !excludeIds.has(p.id) &&
            p.name.toLowerCase().includes(query) &&
            matchesTopic(p, topic),
    );

    return (
        <div className="space-y-2">
            {label && <Label htmlFor={inputId}>{label}</Label>}
            <Input
                id={inputId}
                placeholder="Search problems by name…"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
            />
            <div className="flex gap-2">
                <Select
                    value={topic.difficulty}
                    onValueChange={(difficulty) =>
                        setTopic((t) => ({
                            ...t,
                            difficulty: difficulty as TopicFilter["difficulty"],
                        }))
                    }
                >
                    <SelectTrigger
                        className="h-8 flex-1 text-xs"
                        aria-label="Filter by difficulty"
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">All difficulties</SelectItem>
                        {DIFFICULTIES.map((d) => (
                            <SelectItem key={d} value={d}>
                                {DIFFICULTY_LABELS[d]}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <Select
                    value={topic.tag}
                    onValueChange={(tag) => setTopic((t) => ({ ...t, tag }))}
                >
                    <SelectTrigger
                        className="h-8 flex-1 text-xs"
                        aria-label="Filter by topic"
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">All topics</SelectItem>
                        {tags.map((tag) => (
                            <SelectItem key={tag.slug} value={tag.slug}>
                                {tag.name} ({tag.count})
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>

            {isLoading ? (
                <div className="text-muted-foreground flex items-center justify-center rounded-md border py-8 text-sm">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Loading problems…
                </div>
            ) : (
                <div
                    className={cn(
                        "overflow-y-auto rounded-md border",
                        listClassName,
                    )}
                >
                    {visible.length === 0 ? (
                        <p className="text-muted-foreground py-6 text-center text-sm">
                            {problems.length === 0
                                ? "No problems available"
                                : "No problems match these filters"}
                        </p>
                    ) : (
                        <ul className="divide-y">
                            {visible.map((p) => (
                                <li
                                    key={p.id}
                                    className={cn(
                                        "hover:bg-muted/50 flex cursor-pointer items-center justify-between px-3 py-2 text-sm",
                                        selectedId === p.id &&
                                            "bg-secondary text-secondary-foreground hover:bg-secondary",
                                    )}
                                    onClick={() => onSelect(p)}
                                >
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2">
                                            <span className="truncate">
                                                <span className="text-muted-foreground mr-2 text-xs">
                                                    #{p.id}
                                                </span>
                                                {p.name}
                                            </span>
                                            <DifficultyBadge
                                                difficulty={p.difficulty}
                                                className="px-1.5 py-0 text-[10px]"
                                            />
                                        </div>
                                        {p.tags.length > 0 && (
                                            <div className="mt-0.5 flex flex-wrap gap-1">
                                                <TagBadges
                                                    tags={p.tags}
                                                    max={3}
                                                    className={cn(
                                                        "px-1.5 py-0 text-[10px]",
                                                        // Same color as the highlight otherwise.
                                                        selectedId === p.id &&
                                                            "bg-background",
                                                    )}
                                                />
                                            </div>
                                        )}
                                    </div>
                                    {renderAction?.(p)}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </div>
    );
}
