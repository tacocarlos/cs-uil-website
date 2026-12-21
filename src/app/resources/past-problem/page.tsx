import { Suspense } from "react";
import ProblemList, {
    ProblemListSkeleton,
} from "~/components/resources/problem/problem-list";
import ProblemFAQ from "./[problemId]/problem-notes";
import { getProblemSummaries } from "~/lib/api/lunaghs";
import Footer from "~/components/global/Footer";

const LIST_CLASS =
    "bg-card text-card-foreground rounded-2xl border p-10 shadow-sm";

/** Waits on the problems API, so it streams in after the rest of the page. */
async function PastProblemList() {
    const problems = await getProblemSummaries();
    return <ProblemList problems={problems} className={LIST_CLASS} />;
}

export default function Page() {
    return (
        <>
            <section className="px-4 py-16">
                <ProblemFAQ />
                <Suspense
                    fallback={<ProblemListSkeleton className={LIST_CLASS} />}
                >
                    <PastProblemList />
                </Suspense>
            </section>
            <Footer />
        </>
    );
}
