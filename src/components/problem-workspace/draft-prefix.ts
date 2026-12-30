/**
 * Where a page's drafts (code, test input, whiteboard) are kept in this
 * browser. While someone acts as a user, that user's drafts are kept apart,
 * so a teacher's laptop never shows one student another's code.
 */
export function draftPrefix(
    session:
        | {
              user: { id: string };
              session: { impersonatedBy?: string | null };
          }
        | null
        | undefined,
    prefix: string,
): string {
    return session?.session.impersonatedBy
        ? `as-${session.user.id}-${prefix}`
        : prefix;
}
