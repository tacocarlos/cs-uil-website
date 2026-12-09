import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Button } from "~/components/ui/button";
import { ManageScores } from "./manage-scores";

/**
 * Each written test score recorded for the teacher's students, to correct
 * or delete. Teachers only (the teacher layout checks).
 */
export default function ManageWrittenScoresPage() {
    return (
        <div className="min-h-screen px-4 pt-24 pb-8 sm:px-8">
            <div className="mx-auto max-w-4xl">
                <Link
                    href="/dashboard/teacher/written/leaderboard"
                    className="text-muted-foreground flex items-center gap-1 text-sm hover:underline"
                >
                    <ChevronLeft className="h-4 w-4" />
                    Back to written test scores
                </Link>
                <div className="mt-4 mb-6 flex items-center justify-between gap-4">
                    <h1 className="text-2xl font-bold">
                        Manage written scores
                    </h1>
                    <Button asChild size="sm">
                        <Link href="/dashboard/teacher/written">Add score</Link>
                    </Button>
                </div>
                <ManageScores />
            </div>
        </div>
    );
}
