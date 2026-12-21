import { describe, expect, test } from "vitest";
import { statementMarkdown } from "./statement-markdown";

const problem = {
    problemName: "Manning",
    problemText:
        "# Problem 3: Manning\n\n## Example\n\nSample input:\n\n```\n1\n```",
    defaultInputFile: "1",
    sampleOutput: "Cha Ching!!",
};

describe("statementMarkdown", () => {
    test("shows the statement alone, without a second title or samples", () => {
        const markdown = statementMarkdown(problem);
        expect(markdown).toBe(problem.problemText);
        expect(markdown.match(/Manning/g)).toHaveLength(1);
        expect(markdown).not.toContain("Cha Ching!!");
    });

    test("falls back to the name and sample files without a statement", () => {
        const markdown = statementMarkdown({ ...problem, problemText: "  " });
        expect(markdown).toContain("# Manning");
        expect(markdown).toContain("couldn't be loaded");
        expect(markdown).toContain("```\n1\n```");
        expect(markdown).toContain("```\nCha Ching!!\n```");
    });

    test("says None for missing sample files", () => {
        const markdown = statementMarkdown({
            ...problem,
            problemText: "",
            defaultInputFile: null,
            sampleOutput: "",
        });
        expect(markdown.match(/None/g)).toHaveLength(2);
    });
});
