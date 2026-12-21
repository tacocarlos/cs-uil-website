import type { Problem } from "~/server/db/schema/types";

/**
 * The markdown a problem workspace shows. API statements already start with
 * "# Problem N: Name" and include their samples, so they're shown as is.
 * Only when the statement couldn't be loaded do we fall back to the name
 * and the sample files.
 */
export function statementMarkdown(
    problem: Pick<
        Problem,
        "problemName" | "problemText" | "defaultInputFile" | "sampleOutput"
    >,
): string {
    if (problem.problemText.trim()) return problem.problemText;

    const fence = (text: string) => `\`\`\`\n${text}\n\`\`\``;
    return `# ${problem.problemName}

*The full statement couldn't be loaded. Try refreshing the page.*

## Sample Input

${problem.defaultInputFile ? fence(problem.defaultInputFile) : "None"}

## Sample Output

${problem.sampleOutput ? fence(problem.sampleOutput) : "None"}
`;
}
