export type WorkspaceId = 'constructor' | 'pto';

export interface NavigationAccess {
  workspaces?: readonly WorkspaceId[];
}

/** A section without a workspace restriction is shared by both workspaces. */
export function isNavigationItemVisible(workspace: WorkspaceId, item: NavigationAccess): boolean {
  return !item.workspaces || item.workspaces.includes(workspace);
}
