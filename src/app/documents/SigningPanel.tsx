import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  Copy,
  Edit3,
  FileText,
  QrCode,
  RefreshCw,
  Send,
} from 'lucide-react';
import {
  ACT_SIGNATORY_ROLES,
  ACT_SIGNATORY_ROLE_SHORT_LABELS,
  type ExecutiveActRecord,
} from '../../core/pto/acts';
import {
  TEAM_ROLE_LABELS,
  canAssignSigningDeadline,
  canEditSigningParty,
  canResubmitAct,
  canReturnAct,
  canSignActParty,
  resolveCurrentMember,
  type ProjectTeam,
} from '../../core/pto/teamAccess';
import { TEAM_CHANGED_EVENT, loadProjectTeam, saveProjectTeam } from '../../infrastructure/sync/teamStorage';
import {
  ACT_SIGNING_ACTION_LABELS,
  assignActSigningDeadline,
  buildSigningRegister,
  resubmitActForSigning,
  returnActToRevision,
  signActParty,
  updateActSigningParty,
  type ActSigningPartyView,
  type ActSigningView,
} from '../../core/pto/signing';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { generateQrMatrix, qrMatrixToSvgDataUrl } from '../../infrastructure/p2p/qrCode';
import { useAppNav } from '../navigation/AppNav';
import { flashRecordElement, requestRecordFocus, useRecordFocus } from '../navigation/recordFocus';

type SigningFilter = 'all' | 'waiting' | 'overdue' | 'returned' | 'completed';

const fmtDateTime = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/** Экран «Подписание и согласование»: маршрут подписания актов, сроки, журнал, ЭП и QR. */
export function SigningPanel({
  projectId,
  projectName,
  onNotify,
}: {
  projectId: string;
  projectName: string;
  onNotify: (message: string) => void;
}) {
  const nav = useAppNav();
  const [acts, setActs] = useState<ExecutiveActRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<SigningFilter>('all');
  const [actor, setActor] = useState('');
  const [openActId, setOpenActId] = useState<string | null>(null);
  const [dueDraft, setDueDraft] = useState<Record<string, string>>({});
  const [returningKey, setReturningKey] = useState<string | null>(null);
  const [returnDraft, setReturnDraft] = useState<Record<string, string>>({});
  const [qrActId, setQrActId] = useState<string | null>(null);
  const [team, setTeam] = useState<ProjectTeam | null>(null);

  useEffect(() => {
    if (!projectId) {
      setTeam(null);
      return;
    }
    const syncTeam = () => setTeam(loadProjectTeam(projectId));
    syncTeam();
    window.addEventListener(TEAM_CHANGED_EVENT, syncTeam);
    return () => window.removeEventListener(TEAM_CHANGED_EVENT, syncTeam);
  }, [projectId]);

  const currentMember = team ? resolveCurrentMember(team, team.currentMemberId) : null;
  const activeRole = currentMember?.role ?? null;
  const canAssign = canAssignSigningDeadline(activeRole);
  const canReturn = canReturnAct(activeRole);
  const canResubmit = canResubmitAct(activeRole);
  const canEditParty = canEditSigningParty(activeRole);
  const signableParties = activeRole
    ? ACT_SIGNATORY_ROLES.filter(partyRole => canSignActParty(activeRole, partyRole))
    : [...ACT_SIGNATORY_ROLES];

  useEffect(() => {
    if (currentMember) setActor(currentMember.name);
  }, [currentMember?.id, currentMember?.name]);

  const changeMember = (memberId: string) => {
    if (!projectId || !team) return;
    const next: ProjectTeam = {
      ...team,
      currentMemberId: memberId || null,
      updatedAt: new Date().toISOString(),
    };
    saveProjectTeam(next);
    setTeam(loadProjectTeam(projectId) ?? next);
  };

  const load = async (targetProjectId: string) => {
    if (!targetProjectId) {
      setActs([]);
      setLoadError('');
      setLoading(false);
      return;
    }
    setLoading(true);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const [list, tpl] = await Promise.all([
          ptoRepository.listActs(targetProjectId),
          ptoRepository.getParticipantsTemplate(targetProjectId),
        ]);
        setActs(list.sort((left, right) => right.actDate.localeCompare(left.actDate)));
        if (tpl) {
          const defaultActor = tpl.repContractorQuality || tpl.repContractor || tpl.repDeveloper || '';
          setActor(prev => prev || defaultActor);
        }
        setLoadError('');
        setLoading(false);
        return;
      } catch (error) {
        if (attempt === 0) {
          await new Promise(resolve => window.setTimeout(resolve, 250));
          continue;
        }
        setLoadError(error instanceof Error ? error.message : 'Не удалось загрузить маршрут подписания.');
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    setOpenActId(null);
    setFilter('all');
    setQrActId(null);
    setReturningKey(null);
    setActor('');
    setDueDraft({});
    setReturnDraft({});
    void load(projectId);
  }, [projectId]);

  useRecordFocus(
    ['act'],
    target => {
      setFilter('all');
      setOpenActId(target.id);
      flashRecordElement(target.id);
    },
    { accept: target => target.projectId === projectId, readyKey: projectId },
  );

  const register = useMemo(() => buildSigningRegister(acts), [acts]);

  const visibleActs = useMemo(() => {
    switch (filter) {
      case 'waiting': return register.acts.filter(view => view.status !== 'completed');
      case 'overdue': return register.acts.filter(view => view.overdueCount > 0);
      case 'returned': return register.acts.filter(view => view.status === 'returned');
      case 'completed': return register.acts.filter(view => view.status === 'completed');
      default: return register.acts;
    }
  }, [register, filter]);

  const requireActor = (): string | null => {
    const name = (actor.trim() || currentMember?.name.trim() || '').trim();
    if (!name) {
      onNotify('Укажите ФИО исполнителя действия (кто назначает срок, подписывает или возвращает акт).');
      return null;
    }
    return name;
  };

  const applyAct = async (next: ExecutiveActRecord, message: string) => {
    setBusy(true);
    try {
      await ptoRepository.saveAct(next, { allowReadOnly: true });
      setActs(prev => prev.map(item => (item.id === next.id ? next : item)));
      onNotify(message);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить действие маршрута подписания.');
    } finally {
      setBusy(false);
    }
  };

  const rawAct = (actId: string): ExecutiveActRecord | null => acts.find(act => act.id === actId) ?? null;

  const handleSign = (view: ActSigningView, role: ActSigningPartyView['role'], electronic: boolean) => {
    if (activeRole && !canSignActParty(activeRole, role)) {
      onNotify(`Сторону «${ACT_SIGNATORY_ROLE_SHORT_LABELS[role]}» подписывает другая роль, а не «${TEAM_ROLE_LABELS[activeRole]}».`);
      return;
    }
    const name = requireActor();
    const raw = rawAct(view.actId);
    if (!name || !raw) return;
    const next = signActParty(raw, role, { actor: name, electronic });
    if (next === raw) return;
    void applyAct(
      next,
      electronic
        ? `Акт № ${view.actNumber}: сторона подписала электронной подписью.`
        : `Акт № ${view.actNumber}: сторона отмечена подписанной.`,
    );
  };

  const handleAssignAll = (view: ActSigningView) => {
    if (!canAssignSigningDeadline(activeRole)) {
      onNotify('Назначать сроки подписания может роль «Инженер ПТО».');
      return;
    }
    const due = (dueDraft[view.actId] ?? '').trim();
    if (!due) {
      onNotify('Выберите срок подписания для неподписанных сторон.');
      return;
    }
    const name = requireActor();
    const raw = rawAct(view.actId);
    if (!name || !raw) return;
    const next = assignActSigningDeadline(raw, due, name);
    if (next === raw) {
      onNotify('Неподписанным сторонам уже назначен этот срок.');
      return;
    }
    void applyAct(next, `Акт № ${view.actNumber}: срок подписания ${due} назначен неподписанным сторонам.`);
  };

  const handlePartyDeadline = (view: ActSigningView, party: ActSigningPartyView, value: string) => {
    if (!canAssignSigningDeadline(activeRole)) {
      onNotify('Назначать сроки подписания может роль «Инженер ПТО».');
      return;
    }
    const name = requireActor();
    const raw = rawAct(view.actId);
    if (!name || !raw) return;
    const next = updateActSigningParty(raw, party.role, { dueDate: value || null }, name);
    if (next === raw) return;
    void applyAct(
      next,
      value
        ? `Акт № ${view.actNumber}: срок подписания стороны «${party.shortLabel}» — ${value}.`
        : `Акт № ${view.actNumber}: срок подписания стороны «${party.shortLabel}» снят.`,
    );
  };

  const handlePartySigner = (view: ActSigningView, party: ActSigningPartyView, value: string) => {
    if (!canEditSigningParty(activeRole)) {
      onNotify('Ответственных по сторонам подписания меняет роль «Инженер ПТО».');
      return;
    }
    const name = requireActor();
    const raw = rawAct(view.actId);
    if (!name || !raw) return;
    if (value.trim() === party.signer) return;
    const next = updateActSigningParty(raw, party.role, { signer: value }, name);
    if (next === raw) return;
    void applyAct(next, `Акт № ${view.actNumber}: ответственный по стороне «${party.shortLabel}» обновлён.`);
  };

  const handleReturn = (view: ActSigningView, party: ActSigningPartyView) => {
    if (!canReturnAct(activeRole)) {
      onNotify('Возвращать акт на доработку может инженер ПТО, стройконтроль или заказчик.');
      return;
    }
    const key = `${view.actId}:${party.role}`;
    const comment = (returnDraft[key] ?? '').trim();
    if (!comment) {
      onNotify('Укажите причину возврата акта на доработку.');
      return;
    }
    const name = requireActor();
    const raw = rawAct(view.actId);
    if (!name || !raw) return;
    const next = returnActToRevision(raw, party.role, comment, name);
    setReturningKey(null);
    setReturnDraft(prev => ({ ...prev, [key]: '' }));
    void applyAct(next, `Акт № ${view.actNumber} возвращён на доработку (${party.shortLabel}).`);
  };

  const handleResubmit = (view: ActSigningView) => {
    if (!canResubmitAct(activeRole)) {
      onNotify('Повторно направлять акт на подписание может роль «Инженер ПТО».');
      return;
    }
    const name = requireActor();
    const raw = rawAct(view.actId);
    if (!name || !raw) return;
    const next = resubmitActForSigning(raw, name);
    if (next === raw) return;
    void applyAct(next, `Акт № ${view.actNumber} повторно направлен на подписание.`);
  };

  const copyPayload = async (payload: string) => {
    try {
      await navigator.clipboard.writeText(payload);
      onNotify('Строка QR-подтверждения скопирована.');
    } catch {
      onNotify(payload);
    }
  };

  const openActCard = (actId: string) => {
    setFilter('all');
    setOpenActId(actId);
    flashRecordElement(actId);
  };

  if (!projectId) {
    return (
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">МАРШРУТ ПОДПИСАНИЯ И СОГЛАСОВАНИЯ</span>
            <h3>Подписание и согласование актов</h3>
          </div>
          <Edit3 size={18} />
        </div>
        <p className="muted-copy">
          Создайте проект и акты — здесь можно назначать ответственных и сроки подписания, получать напоминания о
          просроченных подписях, вести журнал действий и подтверждать подписание электронной подписью и QR-кодом.
        </p>
      </section>
    );
  }

  if (loadError) {
    return (
      <div className="info-banner">
        <b>Не удалось загрузить маршрут подписания.</b> {loadError}
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button type="button" className="secondary-button" onClick={() => void load(projectId)}>
            <RefreshCw size={15} /> Повторить
          </button>
        </div>
      </div>
    );
  }

  if (loading && acts.length === 0) {
    return <p className="muted-copy">Загрузка маршрута подписания…</p>;
  }

  const s = register.summary;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 1. СВОДКА */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">МАРШРУТ ПОДПИСАНИЯ И СОГЛАСОВАНИЯ</span>
            <h3>Подписание актов сторонами — {projectName}</h3>
            <p className="muted-copy">
              Назначайте ответственных и сроки, подписывайте стороны электронной подписью, возвращайте акт на
              доработку и смотрите журнал действий. О просроченных подписях приложение напоминает в сигналах.
            </p>
          </div>
          <Edit3 size={19} />
        </div>

        <div className="metric-grid" style={{ marginTop: 12 }}>
          <div className="metric-card">
            <span>Ждут подписи</span>
            <b>{s.waitingActs}</b>
            <small>Сторон не подписано: {s.unsignedParties}</small>
          </div>
          <div className="metric-card">
            <span>Просрочено подписей</span>
            <b>{s.overdueParties}</b>
            <small>Актов с просрочкой: {s.overdueActs} · истекает срок: {s.dueSoonParties}</small>
          </div>
          <div className="metric-card">
            <span>Возвращено на доработку</span>
            <b>{s.returnedActs}</b>
            <small>Требуют повторного направления</small>
          </div>
          <div className="metric-card">
            <span>Подписано всеми</span>
            <b>{s.completedActs} из {s.totalActs}</b>
            <small>Актов в реестре проекта</small>
          </div>
        </div>

        <div className="form-grid" style={{ marginTop: 12 }}>
          <label className="form-wide">Исполнитель действий (Ф.И.О.)
            <input
              value={actor}
              readOnly={Boolean(currentMember)}
              onChange={event => setActor(event.target.value)}
              placeholder="Кто назначает сроки, подписывает и возвращает акт на доработку"
            />
          </label>
        </div>
        <p className="muted-copy" style={{ marginTop: 6 }}>
          Подставляется в журнал действий при назначении сроков, подписании и возврате на доработку.
          {currentMember ? ' Определён по активному участнику команды на этом устройстве.' : ''}
        </p>

        {currentMember ? (
          <div className="info-banner signing-role-banner" style={{ marginTop: 10 }}>
            <b>Активная роль: {currentMember.name} · {activeRole ? TEAM_ROLE_LABELS[activeRole] : ''}</b>
            <div className="signing-role-line">
              Подписывает стороны: {signableParties.length > 0 ? signableParties.map(role => ACT_SIGNATORY_ROLE_SHORT_LABELS[role]).join(', ') : '—'}
              {' · '}Назначение сроков: {canAssign ? 'да' : 'нет'}
              {' · '}Возврат на доработку: {canReturn ? 'да' : 'нет'}
            </div>
            <div className="form-grid" style={{ marginTop: 8 }}>
              <label>Сменить участника на этом устройстве
                <select value={team?.currentMemberId ?? ''} onChange={event => changeMember(event.target.value)}>
                  <option value="">— не выбран (полный доступ) —</option>
                  {(team?.members ?? []).filter(member => member.active).map(member => (
                    <option key={member.id} value={member.id}>{member.name} · {TEAM_ROLE_LABELS[member.role]}</option>
                  ))}
                </select>
              </label>
            </div>
            <small className="muted-copy">
              Подписание сторон ограничено ролью. Состав команды, матрица доступа и облачная синхронизация —
              в разделе «Синхронизация и роли команды».
            </small>
          </div>
        ) : team && team.members.length > 0 ? (
          <div className="info-banner" style={{ marginTop: 10 }}>
            <b>Команда ПТО создана, но участник на этом устройстве не выбран</b> — ограничения по роли не применяются.
            <div className="form-grid" style={{ marginTop: 8 }}>
              <label>Выбрать участника
                <select value={team.currentMemberId ?? ''} onChange={event => changeMember(event.target.value)}>
                  <option value="">— не выбран (полный доступ) —</option>
                  {team.members.filter(member => member.active).map(member => (
                    <option key={member.id} value={member.id}>{member.name} · {TEAM_ROLE_LABELS[member.role]}</option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        ) : null}

        <div className="section-actions" style={{ marginTop: 10 }}>
          <button type="button" className="secondary-button" disabled={loading || busy} onClick={() => void load(projectId)}>
            <RefreshCw size={15} /> Обновить
          </button>
          <button type="button" className="secondary-button" onClick={() => nav.go('documents', 'acts')}>
            <FileText size={15} /> К актам АОСР
          </button>
        </div>
      </section>

      {/* 2. НАПОМИНАНИЯ */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">НАПОМИНАНИЯ О ПРОСРОЧЕННЫХ ПОДПИСЯХ</span>
            <h3>Сроки подписания — {register.reminders.length}</h3>
          </div>
          <AlertTriangle size={18} />
        </div>
        {register.reminders.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 8 }}>
            Просроченных и истекающих сроков подписи нет. Назначьте сроки в карточке акта ниже — напоминания появятся
            автоматически.
          </p>
        ) : (
          <div className="geometry-list" style={{ marginTop: 8 }}>
            {register.reminders.map(reminder => (
              <button
                key={`${reminder.actId}:${reminder.role}`}
                type="button"
                className="kit-blocker signing-reminder"
                onClick={() => openActCard(reminder.actId)}
              >
                <span className={`status-pill ${reminder.overdue ? 'danger' : 'warning'}`}>
                  {reminder.overdue
                    ? `Просрочено на ${Math.abs(reminder.daysLeft)} дн.`
                    : reminder.daysLeft === 0
                      ? 'Срок сегодня'
                      : reminder.daysLeft === 1 ? 'Срок через 1 день' : `Срок через ${reminder.daysLeft} дн.`}
                </span>
                <b>Акт № {reminder.actNumber} · {reminder.roleLabel}</b>
                <small>
                  {reminder.signer || 'Ответственный не назначен'} · срок {reminder.dueDate}
                </small>
                <span className="kit-blocker-jump">Открыть маршрут акта →</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* 3. АКТЫ НА ПОДПИСАНИИ */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">АКТЫ НА ПОДПИСАНИИ</span>
            <h3>Маршруты подписания — {visibleActs.length}</h3>
          </div>
          <select
            aria-label="Фильтр актов по состоянию подписания"
            value={filter}
            onChange={event => setFilter(event.target.value as SigningFilter)}
            style={{ minHeight: 38, padding: '4px 10px', borderRadius: 8 }}
          >
            <option value="all">Все акты ({register.acts.length})</option>
            <option value="waiting">Ждут подписи ({s.waitingActs})</option>
            <option value="overdue">С просрочкой ({s.overdueActs})</option>
            <option value="returned">На доработке ({s.returnedActs})</option>
            <option value="completed">Подписаны ({s.completedActs})</option>
          </select>
        </div>

        {register.acts.length === 0 ? (
          <div>
            <p className="muted-copy" style={{ marginTop: 8 }}>
              Актов по проекту пока нет. Создайте акт АОСР в разделе «Акты АОСР» — он появится здесь для назначения
              сроков и подписания.
            </p>
            <div className="section-actions" style={{ marginTop: 8 }}>
              <button type="button" className="primary-button compact-button" onClick={() => nav.go('documents', 'acts')}>
                <FileText size={15} /> Открыть акты АОСР
              </button>
            </div>
          </div>
        ) : visibleActs.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 8 }}>Актов с выбранным фильтром нет.</p>
        ) : (
          <div className="geometry-list" style={{ marginTop: 10 }}>
            {visibleActs.map(view => {
              const expanded = openActId === view.actId;
              let qrDataUrl: string | null = null;
              if (qrActId === view.actId) {
                try {
                  qrDataUrl = qrMatrixToSvgDataUrl(generateQrMatrix(view.qrPayload));
                } catch {
                  qrDataUrl = null;
                }
              }
              return (
                <article className="geometry-item signing-act" key={view.actId} data-record-id={view.actId}>
                  <div className="geometry-item-head">
                    <div>
                      <b>{view.templateShortName} № {view.actNumber} · {view.workDescription}</b>
                      <small>
                        {view.actDate} · {view.objectName || 'объект не указан'} · {view.locationAxis || 'оси не указаны'}
                      </small>
                      <div className="signing-status-line">
                        <span className={`status-pill ${view.status === 'completed' ? 'verified' : view.status === 'returned' || view.overdueCount > 0 ? 'danger' : 'warning'}`}>
                          {view.statusLabel}
                        </span>
                        <span>Подписано {view.signedCount} из {view.totalCount}</span>
                        {view.overdueCount > 0 && (
                          <span className="signing-overdue-text">Просрочено сторон: {view.overdueCount}</span>
                        )}
                        {view.nearestDueDate && view.status !== 'completed' && (
                          <span>Ближайший срок: {view.nearestDueDate}</span>
                        )}
                      </div>
                      <div className="kit-progress signing-progress">
                        <span style={{ width: `${Math.round((view.signedCount / Math.max(1, view.totalCount)) * 100)}%` }} />
                      </div>
                    </div>
                    <div className="section-actions">
                      <button
                        type="button"
                        className="secondary-button compact-button"
                        onClick={() => setOpenActId(expanded ? null : view.actId)}
                      >
                        <Edit3 size={14} /> {expanded ? 'Свернуть' : 'Открыть маршрут'}
                      </button>
                      <button
                        type="button"
                        className="secondary-button compact-button"
                        onClick={() => {
                          requestRecordFocus({ kind: 'act', id: view.actId, projectId });
                          nav.go('documents', 'acts');
                        }}
                      >
                        <FileText size={14} /> К акту
                      </button>
                    </div>
                  </div>

                  {expanded && (
                    <div className="signing-route">
                      {view.status === 'returned' && (
                        <div className="info-banner signing-returned-banner">
                          <b>Акт возвращён на доработку</b>
                          <div>
                            {view.returnedByLabel || 'Сторона не указана'}
                            {view.returnedAt ? ` · ${fmtDateTime(view.returnedAt)}` : ''}
                          </div>
                          <div>{view.returnComment || 'Причина не указана'}</div>
                          <div className="section-actions" style={{ marginTop: 8 }}>
                            <button
                              type="button"
                              className="primary-button compact-button"
                              disabled={busy || !canResubmit}
                              title={canResubmit ? undefined : 'Повторно направляет акт роль «Инженер ПТО»'}
                              onClick={() => handleResubmit(view)}
                            >
                              <Send size={14} /> Повторно на подписание
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="signing-deadline-row">
                        <label>Срок подписания для всех неподписанных сторон
                          <input
                            type="date"
                            value={dueDraft[view.actId] ?? ''}
                            disabled={busy || !canAssign}
                            onChange={event => setDueDraft(prev => ({ ...prev, [view.actId]: event.target.value }))}
                          />
                        </label>
                        <button
                          type="button"
                          className="secondary-button compact-button"
                          disabled={busy || !canAssign}
                          title={canAssign ? undefined : 'Сроки назначает роль «Инженер ПТО»'}
                          onClick={() => handleAssignAll(view)}
                        >
                          Назначить срок
                        </button>
                      </div>
                      {!canAssign && (
                        <p className="muted-copy">Назначение сроков и повторное направление доступны роли «Инженер ПТО».</p>
                      )}

                      <div className="geometry-list signing-parties">
                        {view.parties.map(party => {
                          const key = `${view.actId}:${party.role}`;
                          const returning = returningKey === key;
                          const signAllowed = !activeRole || canSignActParty(activeRole, party.role);
                          return (
                            <div key={party.role} className="signing-party">
                              <div className="signing-party-head">
                                <div>
                                  <b>{party.roleLabel}</b>
                                  <small>
                                    {party.signer || 'Ответственный не назначен'}
                                    {party.basis ? ` · ${party.basis}` : ''}
                                  </small>
                                </div>
                                <span className={`status-pill ${party.signed ? 'verified' : party.overdue ? 'danger' : 'warning'}`}>
                                  {party.signed
                                    ? `Подписано ${party.signedDate ?? ''}`
                                    : party.overdue
                                      ? `Просрочено на ${Math.abs(party.daysLeft ?? 0)} дн.`
                                      : party.dueDate
                                        ? `Срок ${party.dueDate}`
                                        : 'Не подписано'}
                                </span>
                              </div>
                              {party.esignCode && (
                                <div className="signing-esign-line">
                                  <b>ЭП:</b> {party.esignCode}
                                  {party.esignValid ? ' — подлинность подтверждена' : ' — код не совпадает с данными акта'}
                                </div>
                              )}
                              <div className="form-grid signing-party-fields">
                                <label>Ответственный (Ф.И.О.)
                                  <input
                                    key={`${key}:${party.signer}`}
                                    defaultValue={party.signer}
                                    disabled={busy || !canEditParty}
                                    onBlur={event => handlePartySigner(view, party, event.target.value)}
                                    placeholder="Должность, Ф.И.О."
                                  />
                                </label>
                                <label>Срок подписания
                                  <input
                                    type="date"
                                    value={party.dueDate ?? ''}
                                    disabled={busy || party.signed || !canAssign}
                                    onChange={event => handlePartyDeadline(view, party, event.target.value)}
                                  />
                                </label>
                              </div>
                              {!party.signed && (
                                <>
                                  <div className="section-actions signing-party-actions">
                                    <button
                                      type="button"
                                      className="secondary-button compact-button"
                                      disabled={busy || !signAllowed}
                                      title={signAllowed ? undefined : `Сторону «${party.shortLabel}» подписывает другая роль`}
                                      onClick={() => handleSign(view, party.role, false)}
                                    >
                                      <CheckSquare size={14} /> Подписано (бумага)
                                    </button>
                                    <button
                                      type="button"
                                      className="primary-button compact-button"
                                      disabled={busy || !signAllowed}
                                      title={signAllowed ? undefined : `Сторону «${party.shortLabel}» подписывает другая роль`}
                                      onClick={() => handleSign(view, party.role, true)}
                                    >
                                      <Edit3 size={14} /> Подписать (ЭП)
                                    </button>
                                    <button
                                      type="button"
                                      className="secondary-button compact-button"
                                      disabled={busy || !canReturn}
                                      title={canReturn ? undefined : 'Возврат на доработку доступен инженеру ПТО, стройконтролю и заказчику'}
                                      onClick={() => setReturningKey(returning ? null : key)}
                                    >
                                      Вернуть на доработку
                                    </button>
                                  </div>
                                  {!signAllowed && (
                                    <small className="muted-copy">
                                      Подпись стороны «{party.shortLabel}» недоступна для роли «{activeRole ? TEAM_ROLE_LABELS[activeRole] : ''}».
                                    </small>
                                  )}
                                </>
                              )}
                              {returning && (
                                <div className="signing-return-box">
                                  <label>Причина возврата на доработку
                                    <textarea
                                      rows={2}
                                      value={returnDraft[key] ?? ''}
                                      onChange={event => setReturnDraft(prev => ({ ...prev, [key]: event.target.value }))}
                                      placeholder="Например, неверные оси или отметки, не приложена исполнительная схема…"
                                    />
                                  </label>
                                  <div className="section-actions">
                                    <button
                                      type="button"
                                      className="primary-button compact-button"
                                      disabled={busy || !canReturn}
                                      onClick={() => handleReturn(view, party)}
                                    >
                                      Подтвердить возврат
                                    </button>
                                    <button
                                      type="button"
                                      className="secondary-button compact-button"
                                      onClick={() => setReturningKey(null)}
                                    >
                                      Отмена
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="signing-qr-block">
                        <div className="section-actions">
                          <button
                            type="button"
                            className="secondary-button compact-button"
                            onClick={() => setQrActId(qrActId === view.actId ? null : view.actId)}
                          >
                            <QrCode size={14} /> {qrActId === view.actId ? 'Скрыть QR' : 'QR-подтверждение'}
                          </button>
                          <span className="signing-verify-code">Код подтверждения: <b>{view.verifyCode}</b></span>
                        </div>
                        {qrActId === view.actId && (
                          <div className="signing-qr-panel">
                            {qrDataUrl ? (
                              <img
                                src={qrDataUrl}
                                alt={`QR-код подтверждения акта № ${view.actNumber}`}
                                width={150}
                                height={150}
                              />
                            ) : (
                              <small>Строка подтверждения слишком длинная для QR — скопируйте её текстом.</small>
                            )}
                            <div className="signing-qr-meta">
                              <code>{view.qrPayload}</code>
                              <div className="section-actions">
                                <button
                                  type="button"
                                  className="secondary-button compact-button"
                                  onClick={() => void copyPayload(view.qrPayload)}
                                >
                                  <Copy size={14} /> Скопировать строку
                                </button>
                              </div>
                              <small className="muted-copy">
                                QR содержит номер акта, дату, статус подписания, код подтверждения и даты подписания
                                сторон. Сканируйте с площадки, чтобы сверить статус с этим экраном.
                              </small>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="signing-log">
                        <span className="kicker">ЖУРНАЛ ДЕЙСТВИЙ</span>
                        {view.log.length === 0 ? (
                          <p className="muted-copy">
                            Действий по маршруту пока нет: назначьте сроки или подпишите акт стороной.
                          </p>
                        ) : (
                          <ol>
                            {[...view.log].reverse().map(entry => (
                              <li key={entry.id}>
                                <b>{fmtDateTime(entry.at)}</b> · {ACT_SIGNING_ACTION_LABELS[entry.action]}
                                {entry.role ? ` · ${ACT_SIGNATORY_ROLE_SHORT_LABELS[entry.role]}` : ''}
                                {' '}· {entry.actor}
                                {entry.comment ? ` — ${entry.comment}` : ''}
                                {entry.esignCode ? ` · ${entry.esignCode}` : ''}
                              </li>
                            ))}
                          </ol>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {register.acts.length > 0 && s.completedActs === s.totalActs && (
        <div className="info-banner">
          <CheckCircle2 size={14} style={{ verticalAlign: 'text-bottom' }} /> Все акты проекта подписаны всеми
          сторонами. Журнал действий и QR-подтверждения остаются доступны в карточках актов.
        </div>
      )}
    </div>
  );
}
