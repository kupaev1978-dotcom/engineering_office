import { ACT_SIGNATORY_ROLE_SHORT_LABELS, type ActSignatoryRole } from './acts';

/** Роли участников команды ПТО. */
export type TeamRole = 'ptoEngineer' | 'foreman' | 'qualityControl' | 'customer';

export const TEAM_ROLES: readonly TeamRole[] = ['ptoEngineer', 'foreman', 'qualityControl', 'customer'];

export const TEAM_ROLE_LABELS: Record<TeamRole, string> = {
  ptoEngineer: 'Инженер ПТО',
  foreman: 'Прораб',
  qualityControl: 'Стройконтроль',
  customer: 'Заказчик',
};

export const TEAM_ROLE_SHORT_LABELS: Record<TeamRole, string> = {
  ptoEngineer: 'ПТО',
  foreman: 'Прораб',
  qualityControl: 'Стройконтроль',
  customer: 'Заказчик',
};

export const TEAM_ROLE_DESCRIPTIONS: Record<TeamRole, string> = {
  ptoEngineer: 'Ведёт комплект ИД, шаблоны документов, маршрут подписания, состав команды и облачную синхронизацию.',
  foreman: 'Заполняет ВОР, журналы работ, замечания и отчёт за смену, подписывает акты как лицо, выполнившее работы.',
  qualityControl: 'Принимает работы, ведёт КОКК, протоколы испытаний и замечания, подписывает акты как стройконтроль подрядчика.',
  customer: 'Просматривает комплект ИД, принимает документы и подписывает акты как застройщик / технический заказчик.',
};

/** Разделы документов, к которым разграничивается доступ. */
export type DocumentArea =
  | 'idKit'
  | 'signing'
  | 'acts'
  | 'tests'
  | 'journals'
  | 'vor'
  | 'kokk'
  | 'templates'
  | 'exchange'
  | 'warehouse'
  | 'ppr'
  | 'readiness'
  | 'team';

export const DOCUMENT_AREA_LABELS: Record<DocumentArea, string> = {
  idKit: 'Комплект ИД',
  signing: 'Подписание и согласование',
  acts: 'Акты АОСР и бланки',
  tests: 'Протоколы испытаний',
  journals: 'Журналы, замечания и фото',
  vor: 'ВОР, КС-6а и график',
  kokk: 'ТТК и КОКК',
  templates: 'Шаблоны документов',
  exchange: 'Обмен и интеграция ИД',
  warehouse: 'Склад М-29 и заявка',
  ppr: 'ППР',
  readiness: 'Готовность и паспорт элемента',
  team: 'Синхронизация и роли команды',
};

export const DOCUMENT_AREAS: readonly DocumentArea[] = [
  'idKit', 'signing', 'acts', 'tests', 'journals', 'vor', 'kokk',
  'templates', 'exchange', 'warehouse', 'ppr', 'readiness', 'team',
];

/** Уровень доступа роли к разделу документов. */
export type AccessLevel = 'edit' | 'read' | 'none';

export const ACCESS_LEVEL_LABELS: Record<AccessLevel, string> = {
  edit: 'Редактирование',
  read: 'Просмотр',
  none: 'Нет доступа',
};

const ACCESS_MATRIX: Record<TeamRole, Record<DocumentArea, AccessLevel>> = {
  ptoEngineer: {
    idKit: 'edit', signing: 'edit', acts: 'edit', tests: 'edit', journals: 'edit', vor: 'edit', kokk: 'edit',
    templates: 'edit', exchange: 'edit', warehouse: 'edit', ppr: 'edit', readiness: 'edit', team: 'edit',
  },
  foreman: {
    idKit: 'read', signing: 'read', acts: 'read', tests: 'read', journals: 'edit', vor: 'edit', kokk: 'read',
    templates: 'read', exchange: 'read', warehouse: 'read', ppr: 'read', readiness: 'read', team: 'read',
  },
  qualityControl: {
    idKit: 'read', signing: 'read', acts: 'read', tests: 'edit', journals: 'edit', vor: 'read', kokk: 'edit',
    templates: 'read', exchange: 'read', warehouse: 'read', ppr: 'read', readiness: 'read', team: 'read',
  },
  customer: {
    idKit: 'read', signing: 'read', acts: 'read', tests: 'read', journals: 'read', vor: 'read', kokk: 'read',
    templates: 'read', exchange: 'read', warehouse: 'none', ppr: 'read', readiness: 'read', team: 'read',
  },
};

/** Стороны акта, которые подписывает роль (инженер ПТО дополнительно закрывает сторону проектировщика по оригиналу). */
const ROLE_SIGN_PARTIES: Record<TeamRole, ActSignatoryRole[]> = {
  ptoEngineer: ['contractor', 'designer'],
  foreman: ['subcontractor'],
  qualityControl: ['contractorQuality'],
  customer: ['developer'],
};

const ROLE_RULES: Record<TeamRole, {
  assignDeadlines: boolean;
  returnForRevision: boolean;
  resubmit: boolean;
  editPartySigner: boolean;
  manageTeam: boolean;
  manageSync: boolean;
  acceptIdTransfer: boolean;
}> = {
  ptoEngineer: { assignDeadlines: true, returnForRevision: true, resubmit: true, editPartySigner: true, manageTeam: true, manageSync: true, acceptIdTransfer: true },
  foreman: { assignDeadlines: false, returnForRevision: false, resubmit: false, editPartySigner: false, manageTeam: false, manageSync: false, acceptIdTransfer: false },
  qualityControl: { assignDeadlines: false, returnForRevision: true, resubmit: false, editPartySigner: false, manageTeam: false, manageSync: false, acceptIdTransfer: false },
  customer: { assignDeadlines: false, returnForRevision: true, resubmit: false, editPartySigner: false, manageTeam: false, manageSync: false, acceptIdTransfer: true },
};

export interface RoleCapabilities {
  role: TeamRole;
  label: string;
  access: Record<DocumentArea, AccessLevel>;
  signParties: ActSignatoryRole[];
  signPartyLabels: string[];
  canAssignDeadlines: boolean;
  canReturnForRevision: boolean;
  canResubmit: boolean;
  canEditPartySigner: boolean;
  canManageTeam: boolean;
  canManageSync: boolean;
  canAcceptIdTransfer: boolean;
}

const isUnrestricted = (role: TeamRole | null | undefined): boolean => role === null || role === undefined;

export function isTeamRole(value: unknown): value is TeamRole {
  return typeof value === 'string' && (TEAM_ROLES as readonly string[]).includes(value);
}

/** Уровень доступа роли к разделу; без выбранного участника ограничения не действуют. */
export function getDocumentAccess(role: TeamRole | null | undefined, area: DocumentArea): AccessLevel {
  if (isUnrestricted(role)) return 'edit';
  return ACCESS_MATRIX[role as TeamRole][area];
}

export function canEditArea(role: TeamRole | null | undefined, area: DocumentArea): boolean {
  return getDocumentAccess(role, area) === 'edit';
}

export function canViewArea(role: TeamRole | null | undefined, area: DocumentArea): boolean {
  return getDocumentAccess(role, area) !== 'none';
}

export function getRoleCapabilities(role: TeamRole): RoleCapabilities {
  const rules = ROLE_RULES[role];
  const signParties = [...ROLE_SIGN_PARTIES[role]];
  return {
    role,
    label: TEAM_ROLE_LABELS[role],
    access: { ...ACCESS_MATRIX[role] },
    signParties,
    signPartyLabels: signParties.map(party => ACT_SIGNATORY_ROLE_SHORT_LABELS[party]),
    canAssignDeadlines: rules.assignDeadlines,
    canReturnForRevision: rules.returnForRevision,
    canResubmit: rules.resubmit,
    canEditPartySigner: rules.editPartySigner,
    canManageTeam: rules.manageTeam,
    canManageSync: rules.manageSync,
    canAcceptIdTransfer: rules.acceptIdTransfer,
  };
}

export function canSignActParty(role: TeamRole | null | undefined, party: ActSignatoryRole): boolean {
  if (isUnrestricted(role)) return true;
  return ROLE_SIGN_PARTIES[role as TeamRole].includes(party);
}

export function canReturnAct(role: TeamRole | null | undefined): boolean {
  return isUnrestricted(role) || ROLE_RULES[role as TeamRole].returnForRevision;
}

export function canAssignSigningDeadline(role: TeamRole | null | undefined): boolean {
  return isUnrestricted(role) || ROLE_RULES[role as TeamRole].assignDeadlines;
}

export function canResubmitAct(role: TeamRole | null | undefined): boolean {
  return isUnrestricted(role) || ROLE_RULES[role as TeamRole].resubmit;
}

export function canEditSigningParty(role: TeamRole | null | undefined): boolean {
  return isUnrestricted(role) || ROLE_RULES[role as TeamRole].editPartySigner;
}

export function canManageProjectTeam(role: TeamRole | null | undefined): boolean {
  return isUnrestricted(role) || ROLE_RULES[role as TeamRole].manageTeam;
}

export function canManageCloudSync(role: TeamRole | null | undefined): boolean {
  return isUnrestricted(role) || ROLE_RULES[role as TeamRole].manageSync;
}

export function canAcceptIdTransfer(role: TeamRole | null | undefined): boolean {
  return isUnrestricted(role) || ROLE_RULES[role as TeamRole].acceptIdTransfer;
}

export interface AccessMatrixRow {
  area: DocumentArea;
  label: string;
  access: Record<TeamRole, AccessLevel>;
}

/** Строки матрицы «раздел документов × роль» для экрана команды. */
export function buildAccessMatrix(): AccessMatrixRow[] {
  return DOCUMENT_AREAS.map(area => ({
    area,
    label: DOCUMENT_AREA_LABELS[area],
    access: TEAM_ROLES.reduce((acc, role) => {
      acc[role] = ACCESS_MATRIX[role][area];
      return acc;
    }, {} as Record<TeamRole, AccessLevel>),
  }));
}

export interface SigningMatrixRow {
  role: TeamRole;
  label: string;
  signParties: string[];
  canReturn: boolean;
  canAssignDeadlines: boolean;
  canResubmit: boolean;
}

/** Строки матрицы «роль × подписание актов» для экрана команды. */
export function buildSigningMatrix(): SigningMatrixRow[] {
  return TEAM_ROLES.map(role => {
    const cap = getRoleCapabilities(role);
    return {
      role,
      label: cap.label,
      signParties: cap.signPartyLabels,
      canReturn: cap.canReturnForRevision,
      canAssignDeadlines: cap.canAssignDeadlines,
      canResubmit: cap.canResubmit,
    };
  });
}

/** Участник команды ПТО на проекте. */
export interface TeamMember {
  id: string;
  name: string;
  role: TeamRole;
  position: string;
  organization: string;
  contact: string;
  note: string;
  active: boolean;
  createdAt: string;
}

/** Команда ПТО по проекту (хранится локально и синхронизируется между устройствами). */
export interface ProjectTeam {
  projectId: string;
  teamName: string;
  syncRoom: string;
  members: TeamMember[];
  /** Участник, работающий на этом устройстве; null — ограничения по роли не применяются. */
  currentMemberId: string | null;
  updatedAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function generateTeamId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return `team-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface TeamMemberInput {
  name: string;
  role: TeamRole | string;
  position?: string;
  organization?: string;
  contact?: string;
  note?: string;
  active?: boolean;
}

export function validateTeamMemberInput(input: TeamMemberInput): string[] {
  const errors: string[] = [];
  if (!text(input.name).trim()) errors.push('Укажите Ф.И.О. участника команды.');
  if (!isTeamRole(input.role)) errors.push('Выберите роль участника: инженер ПТО, прораб, стройконтроль или заказчик.');
  return errors;
}

export function createTeamMember(input: TeamMemberInput, now = new Date().toISOString()): TeamMember {
  return {
    id: generateTeamId(),
    name: text(input.name).trim(),
    role: isTeamRole(input.role) ? input.role : 'foreman',
    position: text(input.position).trim(),
    organization: text(input.organization).trim(),
    contact: text(input.contact).trim(),
    note: text(input.note).trim(),
    active: input.active !== false,
    createdAt: now,
  };
}

export function normalizeTeamMember(raw: unknown): TeamMember | null {
  if (!isRecord(raw)) return null;
  const name = text(raw.name).trim();
  if (!name || !isTeamRole(raw.role)) return null;
  const id = text(raw.id).trim() || generateTeamId();
  return {
    id,
    name,
    role: raw.role,
    position: text(raw.position).trim(),
    organization: text(raw.organization).trim(),
    contact: text(raw.contact).trim(),
    note: text(raw.note).trim(),
    active: raw.active !== false,
    createdAt: Number.isFinite(Date.parse(text(raw.createdAt))) ? text(raw.createdAt) : new Date().toISOString(),
  };
}

export function emptyProjectTeam(projectId: string, projectCode = ''): ProjectTeam {
  return {
    projectId,
    teamName: '',
    syncRoom: projectCode,
    members: [],
    currentMemberId: null,
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeProjectTeam(raw: unknown, projectId: string): ProjectTeam {
  const base = emptyProjectTeam(projectId);
  if (!isRecord(raw)) return base;
  const members: TeamMember[] = [];
  if (Array.isArray(raw.members)) {
    for (const item of raw.members) {
      const member = normalizeTeamMember(item);
      if (member && !members.some(m => m.id === member.id)) members.push(member);
    }
  }
  const currentMemberId = text(raw.currentMemberId).trim();
  return {
    projectId,
    teamName: text(raw.teamName),
    syncRoom: text(raw.syncRoom),
    members,
    currentMemberId: currentMemberId && members.some(m => m.id === currentMemberId) ? currentMemberId : null,
    updatedAt: Number.isFinite(Date.parse(text(raw.updatedAt))) ? text(raw.updatedAt) : base.updatedAt,
  };
}

export function resolveCurrentMember(team: ProjectTeam | null, memberId?: string | null): TeamMember | null {
  if (!team) return null;
  const id = memberId ?? team.currentMemberId;
  if (!id) return null;
  return team.members.find(member => member.id === id) ?? null;
}
