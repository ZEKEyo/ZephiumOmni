import { commands, type BookmarkResponse } from "$shared/ipc/bindings";

// Toolbar, star and panel share four native slots. Retry only a refused read,
// never a mutation. Each caller still checks its profile and read generation.
export async function listFolder(
  profile: string,
  folder: string | null,
): Promise<BookmarkResponse> {
  try {
    const call = { kind: "list", folder } as const;
    const response = await commands.bookmarkCall(profile, call);
    if (response.kind !== "error" || response.error !== "capacity") return response;
    await new Promise((resolve) => setTimeout(resolve, 80));
    return await commands.bookmarkCall(profile, call);
  } catch {
    return { kind: "error", error: "unavailable" };
  }
}
