import type * as Y from "yjs";
import { JUDGE0_STATUS } from "~/lib/problems/execute/judge0-result";
import type { RouterOutputs } from "~/trpc/react";

/**
 * Submissions made in a room, announced through the shared document so
 * every member hears about them right away. Entries are only ids: members
 * fetch the verdict from the server, so editing the document can't fake one.
 */
export type SubmissionNotice = { id: string; at: number };

/** Notices this old aren't shown as news (e.g. arriving after a long time offline). */
export const FRESH_NOTICE_MS = 2 * 60 * 1000;

function notices(doc: Y.Doc) {
    return doc.getArray<SubmissionNotice>("submissions");
}

export function announceSubmission(doc: Y.Doc, id: string, now = Date.now()) {
    notices(doc).push([{ id, at: now }]);
}

/** Calls `onChange` with every notice, now and whenever one is added. */
export function watchSubmissions(
    doc: Y.Doc,
    onChange: (all: SubmissionNotice[]) => void,
): () => void {
    const array = notices(doc);
    const emit = () => onChange(array.toArray());
    array.observe(emit);
    emit();
    return () => array.unobserve(emit);
}

/**
 * Notices not seen before that are recent enough to show; marks every
 * notice in `all` as seen.
 */
export function freshNotices(
    all: SubmissionNotice[],
    seen: Set<string>,
    now = Date.now(),
): SubmissionNotice[] {
    const fresh = all.filter(
        (n) => !seen.has(n.id) && now - n.at < FRESH_NOTICE_MS,
    );
    for (const n of all) seen.add(n.id);
    return fresh;
}

type SubmissionSummary = Pick<
    RouterOutputs["collab"]["getSubmission"],
    "accepted" | "status" | "credited" | "submittedBy"
>;

/** "Accepted", "Wrong answer", or what went wrong (e.g. "Compilation Error"). */
export function verdictOf(s: Pick<SubmissionSummary, "accepted" | "status">) {
    if (s.accepted) return "Accepted";
    // It ran, but the output didn't match.
    if (s.status.id === JUDGE0_STATUS.ACCEPTED) return "Wrong answer";
    return s.status.description;
}

/** Who a submission counted for, as a sentence. */
export function countedFor(s: Pick<SubmissionSummary, "credited">) {
    return s.credited.length > 0
        ? `Counted for: ${s.credited.map((c) => c.name).join(", ")}`
        : "Not counted for anyone: everyone here had already solved it.";
}

/** A room submission's verdict, as shown in each member's output tab. */
export function describeSubmission(s: SubmissionSummary): string {
    return `${s.submittedBy} submitted for the room: ${verdictOf(s)}\n${countedFor(s)}`;
}
