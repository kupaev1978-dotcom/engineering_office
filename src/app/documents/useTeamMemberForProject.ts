import { useEffect, useState } from 'react';
import type { TeamMember } from '../../core/pto/teamAccess';
import { TEAM_CHANGED_EVENT, loadProjectTeam } from '../../infrastructure/sync/teamStorage';
import { resolveCurrentMember } from '../../core/pto/teamAccess';

/** Активный участник команды на этом устройстве для проекта (роль определяет права на запись). */
export function useTeamMemberForProject(projectId: string, refreshKey = ''): TeamMember | null {
  const [member, setMember] = useState<TeamMember | null>(null);

  useEffect(() => {
    const refresh = () => {
      if (!projectId) {
        setMember(null);
        return;
      }
      const team = loadProjectTeam(projectId);
      setMember(team ? resolveCurrentMember(team, team.currentMemberId) : null);
    };
    refresh();
    window.addEventListener(TEAM_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(TEAM_CHANGED_EVENT, refresh);
  }, [projectId, refreshKey]);

  return member;
}
