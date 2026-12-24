import { describe, expect, it } from 'vitest';
import {
  ACCESS_LEVEL_LABELS,
  DOCUMENT_AREAS,
  DOCUMENT_AREA_LABELS,
  TEAM_ROLES,
  TEAM_ROLE_LABELS,
  buildAccessMatrix,
  buildSigningMatrix,
  canAcceptIdTransfer,
  canAssignSigningDeadline,
  canEditArea,
  canEditSigningParty,
  canManageCloudSync,
  canManageProjectTeam,
  canResubmitAct,
  canReturnAct,
  canSignActParty,
  canViewArea,
  createTeamMember,
  emptyProjectTeam,
  getDocumentAccess,
  getRoleCapabilities,
  normalizeProjectTeam,
  normalizeTeamMember,
  resolveCurrentMember,
  validateTeamMemberInput,
  type ProjectTeam,
} from '../src/core/pto/teamAccess';

describe('team roles and access', () => {
  it('defines four PTO team roles with labels and area descriptions', () => {
    expect(TEAM_ROLES).toEqual(['ptoEngineer', 'foreman', 'qualityControl', 'customer']);
    expect(TEAM_ROLE_LABELS.ptoEngineer).toBe('Инженер ПТО');
    expect(TEAM_ROLE_LABELS.foreman).toBe('Прораб');
    expect(TEAM_ROLE_LABELS.qualityControl).toBe('Стройконтроль');
    expect(TEAM_ROLE_LABELS.customer).toBe('Заказчик');
    expect(DOCUMENT_AREAS).toHaveLength(13);
    for (const area of DOCUMENT_AREAS) expect(DOCUMENT_AREA_LABELS[area]).toBeTruthy();
    expect(ACCESS_LEVEL_LABELS).toEqual({ edit: 'Редактирование', read: 'Просмотр', none: 'Нет доступа' });
  });

  it('gives the PTO engineer full edit access and restricts the customer', () => {
    for (const area of DOCUMENT_AREAS) {
      expect(getDocumentAccess('ptoEngineer', area)).toBe('edit');
      expect(canEditArea('ptoEngineer', area)).toBe(true);
    }
    expect(getDocumentAccess('customer', 'warehouse')).toBe('none');
    expect(canViewArea('customer', 'warehouse')).toBe(false);
    expect(getDocumentAccess('customer', 'idKit')).toBe('read');
    expect(canEditArea('customer', 'idKit')).toBe(false);
    expect(getDocumentAccess('foreman', 'journals')).toBe('edit');
    expect(getDocumentAccess('foreman', 'acts')).toBe('read');
    expect(getDocumentAccess('qualityControl', 'tests')).toBe('edit');
    expect(getDocumentAccess('qualityControl', 'kokk')).toBe('edit');
    expect(getDocumentAccess('qualityControl', 'vor')).toBe('read');
    // Без выбранного участника ограничения не применяются.
    expect(getDocumentAccess(null, 'warehouse')).toBe('edit');
    expect(canViewArea(undefined, 'warehouse')).toBe(true);
  });

  it('maps signing parties to roles', () => {
    expect(canSignActParty('customer', 'developer')).toBe(true);
    expect(canSignActParty('customer', 'contractor')).toBe(false);
    expect(canSignActParty('foreman', 'subcontractor')).toBe(true);
    expect(canSignActParty('foreman', 'developer')).toBe(false);
    expect(canSignActParty('qualityControl', 'contractorQuality')).toBe(true);
    expect(canSignActParty('qualityControl', 'contractor')).toBe(false);
    expect(canSignActParty('ptoEngineer', 'contractor')).toBe(true);
    expect(canSignActParty('ptoEngineer', 'designer')).toBe(true);
    expect(canSignActParty('ptoEngineer', 'developer')).toBe(false);
    expect(canSignActParty(null, 'subcontractor')).toBe(true);
    expect(getRoleCapabilities('customer').signPartyLabels).toEqual(['застройщик']);
  });

  it('restricts return, deadlines, resubmission and management actions', () => {
    expect(canAssignSigningDeadline('ptoEngineer')).toBe(true);
    expect(canAssignSigningDeadline('foreman')).toBe(false);
    expect(canAssignSigningDeadline('qualityControl')).toBe(false);
    expect(canAssignSigningDeadline('customer')).toBe(false);
    expect(canReturnAct('ptoEngineer')).toBe(true);
    expect(canReturnAct('qualityControl')).toBe(true);
    expect(canReturnAct('customer')).toBe(true);
    expect(canReturnAct('foreman')).toBe(false);
    expect(canResubmitAct('ptoEngineer')).toBe(true);
    expect(canResubmitAct('customer')).toBe(false);
    expect(canEditSigningParty('ptoEngineer')).toBe(true);
    expect(canEditSigningParty('foreman')).toBe(false);
    expect(canManageProjectTeam('ptoEngineer')).toBe(true);
    expect(canManageProjectTeam('qualityControl')).toBe(false);
    expect(canManageCloudSync('ptoEngineer')).toBe(true);
    expect(canManageCloudSync('customer')).toBe(false);
    expect(canAcceptIdTransfer('customer')).toBe(true);
    expect(canAcceptIdTransfer('foreman')).toBe(false);
    // Без роли доступны все действия.
    expect(canAssignSigningDeadline(null)).toBe(true);
    expect(canManageProjectTeam(null)).toBe(true);
  });

  it('builds access and signing matrices for the UI', () => {
    const access = buildAccessMatrix();
    expect(access).toHaveLength(DOCUMENT_AREAS.length);
    for (const row of access) {
      for (const role of TEAM_ROLES) {
        expect(['edit', 'read', 'none']).toContain(row.access[role]);
      }
    }
    const signing = buildSigningMatrix();
    expect(signing).toHaveLength(4);
    expect(signing.find(row => row.role === 'customer')).toMatchObject({
      label: 'Заказчик',
      signParties: ['застройщик'],
      canReturn: true,
      canAssignDeadlines: false,
      canResubmit: false,
    });
    expect(signing.find(row => row.role === 'ptoEngineer')?.signParties).toEqual(['генподрядчик', 'проектировщик']);
  });

  it('validates and normalizes team members', () => {
    expect(validateTeamMemberInput({ name: '', role: 'foreman' })).toEqual(['Укажите Ф.И.О. участника команды.']);
    expect(validateTeamMemberInput({ name: 'Иванов', role: 'unknown' })).toEqual(['Выберите роль участника: инженер ПТО, прораб, стройконтроль или заказчик.']);
    expect(validateTeamMemberInput({ name: 'Иванов', role: 'customer' })).toEqual([]);

    const created = createTeamMember({ name: ' Петров Пётр ', role: 'foreman', organization: ' ООО Подряд ' });
    expect(created.name).toBe('Петров Пётр');
    expect(created.role).toBe('foreman');
    expect(created.organization).toBe('ООО Подряд');
    expect(created.active).toBe(true);
    expect(created.id).toBeTruthy();

    expect(normalizeTeamMember({ id: 'm1', name: 'Сидоров', role: 'qualityControl' })).toMatchObject({
      id: 'm1', name: 'Сидоров', role: 'qualityControl', active: true,
    });
    expect(normalizeTeamMember({ id: 'm2', name: '', role: 'foreman' })).toBeNull();
    expect(normalizeTeamMember({ id: 'm3', name: 'Иванов', role: 'boss' })).toBeNull();
  });

  it('normalizes project team and resolves the current member', () => {
    const base = emptyProjectTeam('p1', 'УЧ-01');
    expect(base.syncRoom).toBe('УЧ-01');
    expect(base.members).toEqual([]);
    expect(base.currentMemberId).toBeNull();

    const team: ProjectTeam = normalizeProjectTeam({
      projectId: 'p1',
      teamName: 'Команда объекта',
      syncRoom: 'УЧ-01',
      members: [
        { id: 'm1', name: 'Иванов И.И.', role: 'ptoEngineer', active: true, createdAt: '2026-03-01T10:00:00.000Z' },
        { id: 'm1', name: 'Дубликат', role: 'foreman' },
        { id: 'bad', name: '', role: 'foreman' },
      ],
      currentMemberId: 'm1',
      updatedAt: '2026-03-02T10:00:00.000Z',
    }, 'p1');
    expect(team.members).toHaveLength(1);
    expect(team.members[0]).toMatchObject({ id: 'm1', name: 'Иванов И.И.', role: 'ptoEngineer' });
    expect(resolveCurrentMember(team)?.name).toBe('Иванов И.И.');
    expect(resolveCurrentMember(team, 'missing')).toBeNull();

    const brokenCurrent = normalizeProjectTeam({
      members: [{ id: 'm1', name: 'Иванов И.И.', role: 'ptoEngineer' }],
      currentMemberId: 'missing',
    }, 'p1');
    expect(brokenCurrent.currentMemberId).toBeNull();
    expect(normalizeProjectTeam(null, 'p1').members).toEqual([]);
  });
});
