import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeMathjax from "rehype-mathjax";
import type { Problem } from "~/server/db/schema/types";
import { statementMarkdown } from "./statement-markdown";
import { DifficultyBadge, TagBadges } from "~/components/problems/topic-badges";

/**
 * With `showTopics`, the problem's difficulty and tags come first, the tags
 * linking to similar problems. Off in contests, where they'd be hints.
 */
export default function ProblemStatement({
    problem,
    showTopics = false,
}: {
    problem: Problem;
    showTopics?: boolean;
}) {
    const hasTopics = problem.difficulty !== null || problem.tags.length > 0;
    return (
        <div className="">
            {showTopics && hasTopics && (
                <div className="not-prose mb-2 flex flex-wrap gap-1.5">
                    <DifficultyBadge difficulty={problem.difficulty} />
                    <TagBadges tags={problem.tags} linked />
                </div>
            )}
            <Markdown
                remarkPlugins={[remarkGfm, remarkMath]}
                rehypePlugins={[rehypeMathjax]}
            >
                {statementMarkdown(problem)}
            </Markdown>
        </div>
    );
}
