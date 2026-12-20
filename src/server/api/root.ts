import { createCallerFactory, createTRPCRouter } from "~/server/api/trpc";
import { executeRouter } from "./routers/execute";
import { submissionRouter } from "./routers/submission";
import { userRouter } from "./routers/user";
import { problemRouter } from "./routers/problem";
import { writtenRouter } from "./routers/written";
import { contestRouter } from "./routers/contest";
import { lspRouter } from "./routers/lsp";
import { schoolRouter } from "./routers/school";
import { featureRequestRouter } from "./routers/feature-request";
import { adminRouter } from "./routers/admin";
import { analyticsRouter } from "./routers/analytics";
import { prairielearnRouter } from "./routers/prairielearn";
import { alertRouter } from "./routers/alert";
import { collabRouter } from "./routers/collab";
import { friendRouter } from "./routers/friend";

/**
 * This is the primary router for your server.
 *
 * All routers added in /api/routers should be manually added here.
 */
export const appRouter = createTRPCRouter({
    execute: executeRouter,
    submission: submissionRouter,
    user: userRouter,
    problem: problemRouter,
    written: writtenRouter,
    contest: contestRouter,
    lsp: lspRouter,
    school: schoolRouter,
    featureRequest: featureRequestRouter,
    admin: adminRouter,
    analytics: analyticsRouter,
    prairielearn: prairielearnRouter,
    alert: alertRouter,
    collab: collabRouter,
    friend: friendRouter,
});

// export type definition of API
export type AppRouter = typeof appRouter;

/**
 * Create a server-side caller for the tRPC API.
 * @example
 * const trpc = createCaller(createContext);
 * const res = await trpc.post.all();
 *       ^? Post[]
 */
export const createCaller = createCallerFactory(appRouter);
