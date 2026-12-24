import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Download,
  Edit3,
  FileText,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  ACCESS_LEVEL_LABELS,
  DOCUMENT_AREAS,
  TEAM_ROLES,
  TEAM_ROLE_DESCRIPTIONS,
  TEAM_ROLE_LABELS,
  buildAccessMatrix,
  buildSigningMatrix,
  canManageCloudSync,
  canManageProjectTeam,
  createTeamMember,
  emptyProjectTeam,
  getRoleCapabilities,
  resolveCurrentMember,
  validateTeamMemberInput,
  type ProjectTeam,
  type TeamMember,
  type TeamRole,
} from '../../core/pto/teamAccess';
import {
  buildSyncProtocolDescription,
  countSyncSnapshotRecords,
  type SyncMergeStats,
} from '../../core/pto/cloudSync';
import {
  exportSyncSnapshotFile,
  fetchRemoteEnvelope,
  importSyncSnapshotFile,
  runCloudSync,
  type CloudSyncDirection,
} from '../../infrastructure/sync/cloudSyncService';
import {
  CLOUD_SYNC_DIRECTION_LABELS,
  appendSyncLog,
  getDeviceName,
  loadProjectTeam,
  loadSyncConfig,
  loadSyncLog,
  loadSyncState,
  saveProjectTeam,
  saveSyncConfig,
  saveSyncState,
  setDeviceName,
  type CloudSyncConfig,
  type CloudSyncLogEntry,
  type CloudSyncState,
} from '../../infrastructure/sync/teamStorage';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { useAppNav } from '../navigation/AppNav';

interface SyncFeedResult {
  ok: boolean;
  at: string;
  message: string;
  stats: SyncMergeStats | null;
}

interface ConnectionCheckResult {
  ok: boolean;
  message: string;
}

const fmtDateTime = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('ru-RU');
};

const newLogId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** Экран «Синхронизация и роли команды»: роли ПТО, разграничение доступа и облачная синхронизация. */
export function TeamSyncPanel({
  projectId,
  projectName,
  projectCode = '',
  onNotify,
  onChanged,
}: {
  projectId: string;
  projectName: string;
  projectCode?: string;
  onNotify: (message: string) => void;
  onChanged?: () => Promise<void> | void;
}) {
  const nav = useAppNav();
  const [team, setTeam] = useState<ProjectTeam | null>(null);
  const [config, setConfig] = useState<CloudSyncConfig>(() => loadSyncConfig(projectId));
  const [syncState, setSyncStateState] = useState<CloudSyncState>(() => loadSyncState(projectId));
  const [log, setLog] = useState<CloudSyncLogEntry[]>(() => loadSyncLog(projectId));
  const [deviceNameValue, setDeviceNameValue] = useState(() => getDeviceName());
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [memberName, setMemberName] = useState('');
  const [memberRole, setMemberRole] = useState<TeamRole>('foreman');
  const [memberPosition, setMemberPosition] = useState('');
  const [memberOrganization, setMemberOrganization] = useState('');
  const [memberContact, setMemberContact] = useState('');
  const [memberNote, setMemberNote] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);
  const [checkBusy, setCheckBusy] = useState(false);
  const [syncResult, setSyncResult] = useState<SyncFeedResult | null>(null);
  const [checkResult, setCheckResult] = useState<ConnectionCheckResult | null>(null);
  const snapshotInputRef = useRef<HTMLInputElement>(null);

  const resetMemberForm = () => {
    setEditingMemberId(null);
    setMemberName('');
    setMemberRole('foreman');
    setMemberPosition('');
    setMemberOrganization('');
    setMemberContact('');
    setMemberNote('');
  };

  useEffect(() => {
    setEditingMemberId(null);
    resetMemberForm();
    setSyncResult(null);
    setCheckResult(null);
    if (!projectId) {
      setTeam(null);
      setConfig(loadSyncConfig(''));
      setSyncStateState(loadSyncState(''));
      setLog([]);
      return;
    }
    setTeam(loadProjectTeam(projectId));
    setConfig(loadSyncConfig(projectId));
    setSyncStateState(loadSyncState(projectId));
    setLog(loadSyncLog(projectId));
    setDeviceNameValue(getDeviceName());
  }, [projectId]);

  useEffect(() => {
    if (!projectId) return;
    const reload = () => setTeam(loadProjectTeam(projectId));
    window.addEventListener('eo-team-changed', reload);
    return () => window.removeEventListener('eo-team-changed', reload);
  }, [projectId]);

  const currentMember: TeamMember | null = team ? resolveCurrentMember(team, team.currentMemberId) : null;
  const activeRole: TeamRole | null = currentMember?.role ?? null;
  const canManageTeam = canManageProjectTeam(activeRole);
  const canManageSync = canManageCloudSync(activeRole);
  const capabilities = activeRole ? getRoleCapabilities(activeRole) : null;
  const availableAreas = capabilities
    ? Object.values(capabilities.access).filter(level => level !== 'none').length
    : DOCUMENT_AREAS.length;

  const patchConfig = (partial: Partial<CloudSyncConfig>) => {
    setConfig(prev => {
      const next = { ...prev, ...partial };
      if (projectId) saveSyncConfig(projectId, next);
      return next;
    });
  };

  const changeDeviceName = (value: string) => {
    setDeviceNameValue(value);
    setDeviceName(value);
  };

  const selectCurrentMember = (memberId: string) => {
    if (!projectId) return;
    const base = team ?? emptyProjectTeam(projectId, projectCode);
    const next: ProjectTeam = {
      ...base,
      syncRoom: base.syncRoom || projectCode || projectId.slice(0, 8),
      currentMemberId: memberId || null,
      updatedAt: new Date().toISOString(),
    };
    saveProjectTeam(next);
    setTeam(loadProjectTeam(projectId) ?? next);
    if (memberId) {
      const member = next.members.find(m => m.id === memberId);
      onNotify(member ? `На этом устройстве вы работаете как ${member.name} (${TEAM_ROLE_LABELS[member.role]}).` : 'Участник выбран.');
    } else {
      onNotify('Участник не выбран — ограничения по роли не применяются.');
    }
  };

  const startEditMember = (member: TeamMember) => {
    if (!canManageTeam) {
      onNotify('Изменять состав команды может роль «Инженер ПТО».');
      return;
    }
    setEditingMemberId(member.id);
    setMemberName(member.name);
    setMemberRole(member.role);
    setMemberPosition(member.position);
    setMemberOrganization(member.organization);
    setMemberContact(member.contact);
    setMemberNote(member.note);
  };

  const saveMember = () => {
    if (!projectId) return;
    if (!canManageTeam) {
      onNotify('Добавлять и менять участников команды может роль «Инженер ПТО».');
      return;
    }
    const errors = validateTeamMemberInput({ name: memberName, role: memberRole });
    if (errors.length) {
      onNotify(errors[0]);
      return;
    }
    const base = team ?? emptyProjectTeam(projectId, projectCode);
    const now = new Date().toISOString();
    let members: TeamMember[];
    if (editingMemberId) {
      members = base.members.map(member => member.id === editingMemberId
        ? {
          ...member,
          name: memberName.trim(),
          role: memberRole,
          position: memberPosition.trim(),
          organization: memberOrganization.trim(),
          contact: memberContact.trim(),
          note: memberNote.trim(),
        }
        : member);
    } else {
      const created = createTeamMember({
        name: memberName,
        role: memberRole,
        position: memberPosition,
        organization: memberOrganization,
        contact: memberContact,
        note: memberNote,
      }, now);
      members = [...base.members, created];
    }
    const next: ProjectTeam = {
      ...base,
      teamName: base.teamName || projectName,
      syncRoom: base.syncRoom || projectCode || projectId.slice(0, 8),
      members,
      updatedAt: now,
    };
    saveProjectTeam(next);
    setTeam(loadProjectTeam(projectId) ?? next);
    onNotify(editingMemberId ? 'Участник команды обновлён.' : 'Участник добавлен в команду ПТО.');
    resetMemberForm();
  };

  const removeMember = (member: TeamMember) => {
    if (!projectId) return;
    if (!canManageTeam) {
      onNotify('Удалять участников команды может роль «Инженер ПТО».');
      return;
    }
    if (!window.confirm(`Удалить из команды «${member.name}» (${TEAM_ROLE_LABELS[member.role]})?`)) return;
    const base = team ?? emptyProjectTeam(projectId, projectCode);
    const next: ProjectTeam = {
      ...base,
      members: base.members.filter(item => item.id !== member.id),
      currentMemberId: base.currentMemberId === member.id ? null : base.currentMemberId,
      updatedAt: new Date().toISOString(),
    };
    saveProjectTeam(next);
    setTeam(loadProjectTeam(projectId) ?? next);
    if (editingMemberId === member.id) resetMemberForm();
    onNotify('Участник удалён из команды.');
  };

  const runSync = async (direction: CloudSyncDirection, silent = false) => {
    if (!projectId || syncBusy) return;
    setSyncBusy(true);
    const startedAt = new Date().toISOString();
    try {
      const result = await runCloudSync(projectId, config, direction);
      const nextState: CloudSyncState = {
        lastSyncAt: result.at,
        lastRevision: result.revision,
        lastStatus: 'ok',
        lastMessage: result.message,
        lastStats: result.stats ?? null,
      };
      saveSyncState(projectId, nextState);
      setSyncStateState(nextState);
      setLog(appendSyncLog(projectId, {
        id: newLogId(),
        at: result.at,
        direction,
        ok: true,
        message: result.message,
        stats: result.stats ?? null,
      }));
      setSyncResult({ ok: true, at: result.at, message: result.message, stats: result.stats ?? null });
      if (!silent) onNotify(result.message);
      if (direction !== 'push') {
        await onChanged?.();
        setTeam(loadProjectTeam(projectId));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Не удалось выполнить облачную синхронизацию.';
      const previous = loadSyncState(projectId);
      const nextState: CloudSyncState = {
        ...previous,
        lastSyncAt: startedAt,
        lastStatus: 'error',
        lastMessage: message,
      };
      saveSyncState(projectId, nextState);
      setSyncStateState(nextState);
      setLog(appendSyncLog(projectId, {
        id: newLogId(),
        at: startedAt,
        direction,
        ok: false,
        message,
      }));
      setSyncResult({ ok: false, at: startedAt, message, stats: null });
      if (!silent) onNotify(message);
    } finally {
      setSyncBusy(false);
    }
  };

  const runSyncRef = useRef(runSync);
  runSyncRef.current = runSync;

  useEffect(() => {
    if (!projectId || !config.autoSync || !config.endpointUrl.trim()) return;
    const intervalMs = Math.max(15, config.intervalSec) * 1000;
    const tick = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      void runSyncRef.current('both', true);
    };
    const timer = window.setInterval(tick, intervalMs);
    const onOnline = () => void runSyncRef.current('both', true);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [projectId, config.autoSync, config.endpointUrl, config.intervalSec]);

  const checkConnection = async () => {
    if (!projectId || checkBusy) return;
    if (!config.endpointUrl.trim()) {
      setCheckResult({ ok: false, message: 'Сначала укажите адрес облачного шлюза синхронизации (https).' });
      return;
    }
    setCheckBusy(true);
    const at = new Date().toISOString();
    try {
      const remote = await fetchRemoteEnvelope(config, projectId);
      const message = remote
        ? `Связь есть: снимок проекта в облаке — ревизия ${remote.revision} от ${fmtDateTime(remote.updatedAt)}, устройство «${remote.deviceName || 'не указано'}», записей: ${countSyncSnapshotRecords(remote.snapshot)}.`
        : 'Шлюз доступен, но снимка этого проекта в облаке ещё нет — нажмите «Синхронизировать».';
      setCheckResult({ ok: true, message });
      setLog(appendSyncLog(projectId, { id: newLogId(), at, direction: 'check', ok: true, message }));
      onNotify(message);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Облачный шлюз недоступен.';
      setCheckResult({ ok: false, message });
      setLog(appendSyncLog(projectId, { id: newLogId(), at, direction: 'check', ok: false, message }));
    } finally {
      setCheckBusy(false);
    }
  };

  const downloadProtocol = async () => {
    try {
      const blob = new Blob([buildSyncProtocolDescription()], { type: 'text/markdown;charset=utf-8' });
      await deliverExportFile(blob, 'CLOUD-SYNC-PROTOCOL.md', false, 'Протокол облачной синхронизации');
      onNotify('Описание протокола облачной синхронизации сохранено (CLOUD-SYNC-PROTOCOL.md).');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить описание протокола.');
    }
  };

  const downloadSnapshot = async () => {
    if (!projectId) return;
    try {
      const { fileName, blob } = await exportSyncSnapshotFile(projectId);
      await deliverExportFile(blob, fileName, false, 'Снимок синхронизации');
      const at = new Date().toISOString();
      setLog(appendSyncLog(projectId, {
        id: newLogId(),
        at,
        direction: 'file-export',
        ok: true,
        message: `Снимок синхронизации выгружен: ${fileName}`,
      }));
      onNotify(`Снимок синхронизации ${fileName} сохранён.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось выгрузить снимок синхронизации.');
    }
  };

  const importSnapshot = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = '';
    if (!file || !projectId) return;
    setSyncBusy(true);
    const at = new Date().toISOString();
    try {
      const stats = await importSyncSnapshotFile(projectId, file);
      const message = `Снимок загружен и объединён: добавлено ${stats.added}, обновлено ${stats.updated}, конфликтов решено ${stats.conflicts}.`;
      setLog(appendSyncLog(projectId, {
        id: newLogId(),
        at,
        direction: 'file-import',
        ok: true,
        message,
        stats,
      }));
      setSyncResult({ ok: true, at, message, stats });
      onNotify(message);
      await onChanged?.();
      setTeam(loadProjectTeam(projectId));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Не удалось загрузить снимок синхронизации.';
      setLog(appendSyncLog(projectId, {
        id: newLogId(),
        at,
        direction: 'file-import',
        ok: false,
        message,
      }));
      setSyncResult({ ok: false, at, message, stats: null });
      onNotify(message);
    } finally {
      setSyncBusy(false);
    }
  };

  if (!projectId) {
    return (
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ОБЛАЧНАЯ СИНХРОНИЗАЦИЯ И РОЛИ КОМАНДЫ ПТО</span>
            <h3>Роли команды и синхронизация</h3>
          </div>
          <Cloud size={18} />
        </div>
        <p className="muted-copy">
          Создайте проект — здесь можно добавить участников команды (инженер ПТО, прораб, стройконтроль,
          заказчик), разграничить доступ к документам и подписанию и настроить облачную синхронизацию
          между устройствами.
        </p>
      </section>
    );
  }

  const effectiveTeam = team ?? emptyProjectTeam(projectId, projectCode);
  const roomPlaceholder = effectiveTeam.syncRoom || projectCode || projectId.slice(0, 8);
  const lastStats = syncState.lastStats;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 1. СВОДКА */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ОБЛАЧНАЯ СИНХРОНИЗАЦИЯ И РОЛИ КОМАНДЫ ПТО</span>
            <h3>Команда и облако — {projectName}</h3>
            <p className="muted-copy">
              Роли инженер ПТО, прораб, стройконтроль и заказчик разграничивают доступ к разделам документов
              и подписанию актов. Облачный шлюз синхронизирует данные проекта между устройствами команды
              с разрешением конфликтов по ревизиям.
            </p>
          </div>
          <Cloud size={19} />
        </div>

        <div className="metric-grid" style={{ marginTop: 12 }}>
          <div className="metric-card">
            <span>Участников команды</span>
            <b>{effectiveTeam.members.length}</b>
            <small>Активных: {effectiveTeam.members.filter(member => member.active).length}</small>
          </div>
          <div className="metric-card">
            <span>Ваша роль</span>
            <b>{currentMember ? TEAM_ROLE_LABELS[currentMember.role] : 'Не выбрана'}</b>
            <small>{currentMember ? currentMember.name : 'Ограничения не применяются'}</small>
          </div>
          <div className="metric-card">
            <span>Доступных разделов</span>
            <b>{availableAreas} из {DOCUMENT_AREAS.length}</b>
            <small>Документы и подписание</small>
          </div>
          <div className="metric-card">
            <span>Последняя синхронизация</span>
            <b>{syncState.lastSyncAt ? fmtDateTime(syncState.lastSyncAt) : '—'}</b>
            <small>
              {syncState.lastStatus === 'ok'
                ? `Ревизия ${syncState.lastRevision}`
                : syncState.lastStatus === 'error' ? 'Ошибка синхронизации' : 'Ещё не выполнялась'}
            </small>
          </div>
        </div>
      </section>

      {/* 2. ТЕКУЩИЙ ПОЛЬЗОВАТЕЛЬ */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ТЕКУЩИЙ ПОЛЬЗОВАТЕЛЬ НА УСТРОЙСТВЕ</span>
            <h3>Кто работает на этом устройстве</h3>
          </div>
          <UserCheck size={18} />
        </div>
        {effectiveTeam.members.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 8 }}>
            Команда пока не заполнена. Добавьте участников ниже и выберите себя — приложение ограничит доступ
            к разделам документов и подписанию сторон по вашей роли. Пока участник не выбран, ограничения
            не применяются.
          </p>
        ) : (
          <>
            <div className="form-grid" style={{ marginTop: 10 }}>
              <label className="form-wide">Участник команды на этом устройстве
                <select value={effectiveTeam.currentMemberId ?? ''} onChange={event => selectCurrentMember(event.target.value)}>
                  <option value="">— не выбран (полный доступ) —</option>
                  {effectiveTeam.members.filter(member => member.active).map(member => (
                    <option key={member.id} value={member.id}>{member.name} · {TEAM_ROLE_LABELS[member.role]}</option>
                  ))}
                </select>
              </label>
            </div>

            {currentMember && capabilities && (
              <div className="team-role-card">
                <b>{currentMember.name} · {TEAM_ROLE_LABELS[currentMember.role]}</b>
                <p className="muted-copy">{TEAM_ROLE_DESCRIPTIONS[currentMember.role]}</p>
                <ul>
                  <li><b>Подписание актов:</b> {capabilities.signPartyLabels.length > 0 ? capabilities.signPartyLabels.join(', ') : 'стороны не подписывает'}</li>
                  <li><b>Возврат на доработку:</b> {capabilities.canReturnForRevision ? 'разрешён' : 'недоступен'}</li>
                  <li><b>Сроки и повторное направление:</b> {capabilities.canAssignDeadlines ? 'назначает' : 'не назначает'}</li>
                  <li><b>Состав команды и шлюз синхронизации:</b> {capabilities.canManageTeam ? 'управляет' : 'только просмотр'}</li>
                  <li><b>Редактируемые разделы:</b> {Object.entries(capabilities.access).filter(([, level]) => level === 'edit').length} из {DOCUMENT_AREAS.length}</li>
                </ul>
                <div className="section-actions" style={{ marginTop: 8 }}>
                  <button type="button" className="secondary-button compact-button" onClick={() => nav.go('documents', 'signing')}>
                    <Edit3 size={14} /> Открыть подписание
                  </button>
                  <button type="button" className="secondary-button compact-button" onClick={() => selectCurrentMember('')}>
                    Снять роль
                  </button>
                </div>
              </div>
            )}
            {!currentMember && (
              <p className="muted-copy" style={{ marginTop: 8 }}>
                Участник не выбран: доступны все разделы и действия, как у инженера ПТО.
              </p>
            )}
          </>
        )}
      </section>

      {/* 3. КОМАНДА ПТО */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">КОМАНДА ПТО ПО ПРОЕКТУ</span>
            <h3>Участники команды — {effectiveTeam.members.length}</h3>
          </div>
          <Users size={18} />
        </div>
        {!canManageTeam && (
          <div className="info-banner" style={{ marginTop: 8 }}>
            <b>Состав команды — только просмотр.</b> Добавлять, менять и удалять участников может роль «Инженер ПТО».
          </div>
        )}

        <div className="form-grid" style={{ marginTop: 10 }}>
          <label>Ф.И.О. участника
            <input
              value={memberName}
              disabled={!canManageTeam}
              onChange={event => setMemberName(event.target.value)}
              placeholder="Например, Иванов Иван Иванович"
            />
          </label>
          <label>Роль в команде
            <select value={memberRole} disabled={!canManageTeam} onChange={event => setMemberRole(event.target.value as TeamRole)}>
              {TEAM_ROLES.map(role => <option key={role} value={role}>{TEAM_ROLE_LABELS[role]}</option>)}
            </select>
          </label>
          <label>Должность
            <input value={memberPosition} disabled={!canManageTeam} onChange={event => setMemberPosition(event.target.value)} placeholder="Прораб / инженер ПТО / технадзор" />
          </label>
          <label>Организация
            <input value={memberOrganization} disabled={!canManageTeam} onChange={event => setMemberOrganization(event.target.value)} placeholder="ООО «…»" />
          </label>
          <label>Контакт (телефон / e-mail)
            <input value={memberContact} disabled={!canManageTeam} onChange={event => setMemberContact(event.target.value)} placeholder="+7 … / name@example.ru" />
          </label>
          <label className="form-wide">Примечание
            <input value={memberNote} disabled={!canManageTeam} onChange={event => setMemberNote(event.target.value)} placeholder="Например, зона ответственности по осям 1–4" />
          </label>
          <div className="section-actions form-wide">
            <button type="button" className="primary-button" disabled={!canManageTeam} onClick={saveMember}>
              <Plus size={15} /> {editingMemberId ? 'Сохранить участника' : 'Добавить участника'}
            </button>
            {editingMemberId && (
              <button type="button" className="secondary-button" onClick={resetMemberForm}>Отмена</button>
            )}
          </div>
        </div>

        {effectiveTeam.members.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 12 }}>
            В команде пока нет участников. Добавьте инженера ПТО, прораба, стройконтроль и заказчика —
            каждому назначьте роль, и приложение разграничит доступ к документам и подписанию.
          </p>
        ) : (
          <div className="geometry-list" style={{ marginTop: 12 }}>
            {effectiveTeam.members.map(member => {
              const isCurrent = effectiveTeam.currentMemberId === member.id;
              return (
                <article className={`team-member ${isCurrent ? 'team-member-current' : ''}`} key={member.id}>
                  <div className="team-member-head">
                    <div>
                      <b>{member.name}</b>
                      <small>
                        {TEAM_ROLE_LABELS[member.role]}
                        {member.position ? ` · ${member.position}` : ''}
                        {member.organization ? ` · ${member.organization}` : ''}
                      </small>
                      {member.contact && <small>{member.contact}</small>}
                      {member.note && <small>{member.note}</small>}
                    </div>
                    <span className={`status-pill ${isCurrent ? 'verified' : 'warning'}`}>
                      {isCurrent ? 'Это устройство' : TEAM_ROLE_LABELS[member.role]}
                    </span>
                  </div>
                  <div className="section-actions">
                    {!isCurrent && (
                      <button type="button" className="secondary-button compact-button" onClick={() => selectCurrentMember(member.id)}>
                        <UserCheck size={14} /> Работать как этот участник
                      </button>
                    )}
                    <button type="button" className="secondary-button compact-button" disabled={!canManageTeam} onClick={() => startEditMember(member)}>
                      <Edit3 size={14} /> Изменить
                    </button>
                    <button type="button" className="mini-icon-button danger" disabled={!canManageTeam} title="Удалить участника" aria-label={`Удалить участника ${member.name}`} onClick={() => removeMember(member)}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. МАТРИЦА ДОСТУПА */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">РАЗГРАНИЧЕНИЕ ДОСТУПА</span>
            <h3>Матрица доступа к документам и подписанию</h3>
          </div>
          <ShieldCheck size={18} />
        </div>
        <p className="muted-copy" style={{ marginTop: 6 }}>
          Уровень «Просмотр» открывает раздел в режиме чтения; «Нет доступа» скрывает раздел на хабе. Подписание
          сторон на экране «Подписание и согласование» доступно только соответствующей роли.
        </p>
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="data-table team-access-matrix">
            <thead>
              <tr>
                <th>Раздел документов</th>
                {TEAM_ROLES.map(role => <th key={role}>{TEAM_ROLE_LABELS[role]}</th>)}
              </tr>
            </thead>
            <tbody>
              {buildAccessMatrix().map(row => (
                <tr key={row.area}>
                  <td>{row.label}</td>
                  {TEAM_ROLES.map(role => (
                    <td key={role}>
                      <span className={`access-pill ${row.access[role]}`}>{ACCESS_LEVEL_LABELS[row.access[role]]}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h4 style={{ marginTop: 16 }}>Подписание актов сторонами</h4>
        <div className="table-wrap" style={{ marginTop: 8 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Роль</th>
                <th>Подписывает стороны</th>
                <th>Возврат на доработку</th>
                <th>Сроки и повторное направление</th>
              </tr>
            </thead>
            <tbody>
              {buildSigningMatrix().map(row => (
                <tr key={row.role}>
                  <td><b>{row.label}</b></td>
                  <td>{row.signParties.length > 0 ? row.signParties.join(', ') : '—'}</td>
                  <td>{row.canReturn ? 'Да' : 'Нет'}</td>
                  <td>{row.canAssignDeadlines || row.canResubmit ? 'Да' : 'Нет'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 5. ОБЛАЧНАЯ СИНХРОНИЗАЦИЯ */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ОБЛАЧНАЯ СИНХРОНИЗАЦИЯ МЕЖДУ УСТРОЙСТВАМИ</span>
            <h3>Шлюз синхронизации проекта</h3>
          </div>
          <Cloud size={18} />
        </div>
        <p className="muted-copy" style={{ marginTop: 6 }}>
          Укажите адрес HTTPS-шлюза по протоколу синхронизации: приложение получает облачный снимок, сливает
          записи по ревизиям и отправляет объединённый снимок обратно. Без шлюза снимок можно переносить файлом
          через облачный диск.
        </p>

        <div className="form-grid" style={{ marginTop: 10 }}>
          <label className="form-wide">Адрес облачного шлюза (https)
            <input
              value={config.endpointUrl}
              disabled={!canManageSync}
              inputMode="url"
              onChange={event => patchConfig({ endpointUrl: event.target.value })}
              placeholder="https://sync.example.ru/api/eo-sync"
            />
          </label>
          <label>Токен доступа (Bearer, опционально)
            <input
              type="password"
              autoComplete="off"
              value={config.token}
              disabled={!canManageSync}
              onChange={event => patchConfig({ token: event.target.value })}
              placeholder="опционально"
            />
          </label>
          <label>Код команды (комната синхронизации)
            <input
              value={config.room}
              disabled={!canManageSync}
              onChange={event => patchConfig({ room: event.target.value })}
              placeholder={roomPlaceholder}
            />
          </label>
          <label>Имя устройства в облаке
            <input
              value={deviceNameValue}
              disabled={!canManageSync}
              onChange={event => changeDeviceName(event.target.value)}
              placeholder="iPhone прораба"
            />
          </label>
          <label>Интервал автосинхронизации
            <select value={String(config.intervalSec)} disabled={!canManageSync} onChange={event => patchConfig({ intervalSec: Number(event.target.value) })}>
              <option value="30">30 секунд</option>
              <option value="60">1 минута</option>
              <option value="300">5 минут</option>
            </select>
          </label>
          <label className="doc-template-toggle" style={{ alignSelf: 'center' }}>
            <input
              type="checkbox"
              checked={config.autoSync}
              disabled={!canManageSync}
              onChange={event => patchConfig({ autoSync: event.target.checked })}
            />
            Автосинхронизация при работе в сети
          </label>
        </div>
        {!canManageSync && (
          <p className="muted-copy" style={{ marginTop: 6 }}>
            Настройки шлюза меняет инженер ПТО. Синхронизировать данные проекта можно с любой ролью.
          </p>
        )}
        <p className="muted-copy" style={{ marginTop: 6 }}>
          Токен и адрес шлюза хранятся только в локальном хранилище этого устройства.
        </p>

        <div className="section-actions" style={{ marginTop: 12 }}>
          <button type="button" className="primary-button" disabled={syncBusy || !config.endpointUrl.trim()} onClick={() => void runSync('both')}>
            <RefreshCw size={15} /> {syncBusy ? 'Синхронизация…' : 'Синхронизировать'}
          </button>
          <button type="button" className="secondary-button" disabled={syncBusy || !config.endpointUrl.trim()} onClick={() => void runSync('pull')}>
            <CloudDownload size={15} /> Получить из облака
          </button>
          <button type="button" className="secondary-button" disabled={syncBusy || !config.endpointUrl.trim()} onClick={() => void runSync('push')}>
            <CloudUpload size={15} /> Отправить в облако
          </button>
          <button type="button" className="secondary-button" disabled={checkBusy || !config.endpointUrl.trim()} onClick={() => void checkConnection()}>
            <Cloud size={15} /> {checkBusy ? 'Проверка…' : 'Проверить соединение'}
          </button>
        </div>

        {!config.endpointUrl.trim() && (
          <p className="muted-copy" style={{ marginTop: 8 }}>
            Шлюз не настроен: сформируйте снимок файлом и перенесите его на другое устройство или укажите адрес
            облачного шлюза.
          </p>
        )}

        {checkResult && (
          <div className={`exchange-inspection ${checkResult.ok ? 'exchange-api-ok' : 'exchange-error'}`}>
            <b>{checkResult.ok ? 'Соединение со шлюзом' : 'Шлюз недоступен'}</b>
            <div>{checkResult.message}</div>
          </div>
        )}

        {syncState.lastSyncAt && (
          <div className={`exchange-inspection ${syncState.lastStatus === 'error' ? 'exchange-error' : syncState.lastStatus === 'ok' ? 'exchange-api-ok' : ''}`}>
            <b>{syncState.lastStatus === 'error' ? 'Ошибка синхронизации' : 'Последняя синхронизация'}: {fmtDateTime(syncState.lastSyncAt)}</b>
            <div>{syncState.lastMessage || '—'}</div>
            {lastStats && (
              <div className="team-sync-stats">
                <span>Получено новых: <b>{lastStats.added}</b></span>
                <span>Обновлено из облака: <b>{lastStats.updated}</b></span>
                <span>Конфликтов решено: <b>{lastStats.conflicts}</b></span>
                <span>Записей в снимке: <b>{lastStats.mergedTotal}</b></span>
              </div>
            )}
          </div>
        )}

        {syncResult && (
          <div className={`exchange-inspection ${syncResult.ok ? 'exchange-api-ok' : 'exchange-error'}`}>
            <b>{syncResult.ok ? 'Результат синхронизации' : 'Синхронизация не выполнена'}</b>
            <div className="team-sync-log-row">
              {syncResult.ok ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
              <span>{syncResult.message}</span>
            </div>
          </div>
        )}

        <div className="section-actions" style={{ marginTop: 12 }}>
          <button type="button" className="secondary-button compact-button" onClick={() => void downloadProtocol()}>
            <FileText size={14} /> Описание протокола (.md)
          </button>
          <button type="button" className="secondary-button compact-button" onClick={() => void downloadSnapshot()}>
            <Download size={14} /> Скачать снимок (.json)
          </button>
          <button type="button" className="secondary-button compact-button" onClick={() => snapshotInputRef.current?.click()}>
            <Upload size={14} /> Загрузить снимок (.json)
          </button>
          <input
            ref={snapshotInputRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={event => {
              const input = event.currentTarget;
              void importSnapshot(input);
            }}
          />
        </div>

        {log.length > 0 && (
          <div className="exchange-doc-list" style={{ marginTop: 12 }}>
            {log.map(entry => (
              <div className="exchange-doc-row" key={entry.id}>
                <div className="team-sync-log-row">
                  <b>{fmtDateTime(entry.at)}</b>
                  <span>· {CLOUD_SYNC_DIRECTION_LABELS[entry.direction]}</span>
                  <span className={entry.ok ? 'team-sync-ok' : 'team-sync-fail'}>{entry.ok ? '· успешно' : '· ошибка'}</span>
                </div>
                <small>{entry.message}</small>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
