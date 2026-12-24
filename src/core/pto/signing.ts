import {
  ACT_SIGNATORY_ROLES,
  ACT_SIGNATORY_ROLE_LABELS,
  ACT_SIGNATORY_ROLE_SHORT_LABELS,
  getActSignatureSummary,
  getActTemplateMeta,
  isActPartySigned,
  resolveActSignatures,
  summarizeActSignatures,
  type ActPartySignatures,
  type ActSignatoryRole,
  type ExecutiveActRecord,
} from './acts';

/** Статус маршрута подписания акта. */
export type ActSigningStatus = 'in_progress' | 'returned' | 'completed';

export const ACT_SIGNING_STATUS_LABELS: Record<ActSigningStatus, string> = {
  in_progress: 'На подписании',
  returned: 'Возвращено на доработку',
  completed: 'Подписано всеми сторонами',
};

export type ActSigningAction = 'assigned' | 'deadline' | 'signed' | 'returned' | 'resubmitted';

export const ACT_SIGNING_ACTION_LABELS: Record<ActSigningAction, string> = {
  assigned: 'Назначен ответственный',
  deadline: 'Изменён срок подписания',
  signed: 'Подписание',
  returned: 'Возврат на доработку',
  resubmitted: 'Повторно на подписание',
};

/** Запись журнала действий по маршруту подписания. */
export interface ActSigningLogEntry {
  id: string;
  at: string;
  action: ActSigningAction;
  role: ActSignatoryRole | null;
  actor: string;
  comment: string;
  signedDate?: string | null;
  esignCode?: string | null;
}

/** Хранимые данные маршрута подписания и согласования акта. */
export interface ActSigningProcess {
  /** 'returned' — акт возвращён на доработку стороной; иначе маршрут идёт по подписям. */
  status: 'in_progress' | 'returned';
  returnedBy: ActSignatoryRole | null;
  returnedAt: string | null;
  returnComment: string;
  log: ActSigningLogEntry[];
}

export interface ActSigningPartyView {
  role: ActSignatoryRole;
  roleLabel: string;
  shortLabel: string;
  signer: string;
  basis: string;
  signed: boolean;
  signedDate: string | null;
  originalReceived: boolean;
  dueDate: string | null;
  esignCode: string | null;
  /** Код электронной подписи совпадает с пересчитанным по данным акта. */
  esignValid: boolean;
  /** Срок прошёл, а подписи нет. */
  overdue: boolean;
  /** До срока осталось не более 2 дней (подпись ещё не стоит). */
  dueSoon: boolean;
  /** Дней до срока (отрицательное — просрочено). */
  daysLeft: number | null;
}

export interface ActSigningView {
  actId: string;
  actNumber: string;
  actDate: string;
  templateId: ExecutiveActRecord['templateId'];
  templateShortName: string;
  workDescription: string;
  objectName: string;
  locationAxis: string;
  status: ActSigningStatus;
  statusLabel: string;
  parties: ActSigningPartyView[];
  signedCount: number;
  totalCount: number;
  waitingCount: number;
  overdueCount: number;
  dueSoonCount: number;
  nearestDueDate: string | null;
  originalsReceivedCount: number;
  returnedBy: ActSignatoryRole | null;
  returnedByLabel: string;
  returnedAt: string | null;
  returnComment: string;
  log: ActSigningLogEntry[];
  verifyCode: string;
  qrPayload: string;
}

export interface SigningReminder {
  actId: string;
  actNumber: string;
  role: ActSignatoryRole;
  roleLabel: string;
  shortLabel: string;
  signer: string;
  dueDate: string;
  daysLeft: number;
  overdue: boolean;
}

export interface SigningRegisterSummary {
  totalActs: number;
  waitingActs: number;
  completedActs: number;
  returnedActs: number;
  overdueActs: number;
  overdueParties: number;
  dueSoonParties: number;
  unsignedParties: number;
}

export interface SigningRegister {
  acts: ActSigningView[];
  reminders: SigningReminder[];
  summary: SigningRegisterSummary;
}

const DAY_MS = 86_400_000;
const DUE_SOON_DAYS = 2;

const ROLE_CODES: Record<ActSignatoryRole, string> = {
  developer: 'DEV',
  contractor: 'GEN',
  contractorQuality: 'QC',
  designer: 'DES',
  subcontractor: 'SUB',
};

function isoDateMs(iso: string): number | null {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isFinite(ms) ? ms : null;
}

function daysBetween(fromIso: string, toIso: string): number | null {
  const from = isoDateMs(fromIso);
  const to = isoDateMs(toIso);
  return from === null || to === null ? null : Math.floor((to - from) / DAY_MS);
}

function shortHash(value: string): string {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ (code + i * 31), 0x85ebca6b) >>> 0;
  }
  return `${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`.toUpperCase().slice(0, 8);
}

/** Код электронной подписи стороны: детерминирован по акту, стороне и дате подписания. */
export function buildActEsignCode(args: {
  actId: string;
  role: ActSignatoryRole;
  signedDate: string;
  actNumber: string;
}): string {
  const hash = shortHash(`ESIGN|${args.actId}|${args.role}|${args.signedDate}|${args.actNumber}`);
  return `ЭП-${hash.slice(0, 4)}-${hash.slice(4)}`;
}

/** Проверяет, что код электронной подписи стороны соответствует данным акта. */
export function isActEsignValid(act: ExecutiveActRecord, role: ActSignatoryRole): boolean {
  const signature = resolveActSignatures(act)[role];
  if (!signature.signed || !signature.signedDate || !signature.esignCode) return false;
  return signature.esignCode === buildActEsignCode({
    actId: act.id,
    role,
    signedDate: signature.signedDate,
    actNumber: act.actNumber,
  });
}

/** Контрольный код подтверждения подлинности акта (QR-подтверждение). */
export function buildActSigningVerifyCode(act: ExecutiveActRecord): string {
  const summary = getActSignatureSummary(act);
  const parts = ACT_SIGNATORY_ROLES.map(role => {
    const signature = summary.signatures[role];
    return `${role}:${signature.signed ? 1 : 0}:${signature.signedDate ?? ''}:${signature.esignCode ?? ''}`;
  }).join(';');
  const hash = shortHash(`ACT|${act.id}|${act.templateId}|${act.actNumber}|${act.actDate}|${summary.signedCount}/${summary.totalCount}|${parts}`);
  return `${hash.slice(0, 4)}-${hash.slice(4)}`;
}

function qrPayloadFrom(args: {
  act: ExecutiveActRecord;
  templateShortName: string;
  status: ActSigningStatus;
  verifyCode: string;
}): string {
  const summary = getActSignatureSummary(args.act);
  const signedParties = ACT_SIGNATORY_ROLES
    .filter(role => isActPartySigned(summary.signatures[role]))
    .map(role => `${ROLE_CODES[role]}:${summary.signatures[role].signedDate ?? ''}`)
    .join(',');
  return [
    'EOP-ACT',
    `${args.templateShortName} N${args.act.actNumber}`,
    args.act.actDate,
    `signed ${summary.signedCount}/${summary.totalCount}`,
    ACT_SIGNING_STATUS_LABELS[args.status],
    `code ${args.verifyCode}`,
    signedParties ? `parties ${signedParties}` : '',
  ].filter(Boolean).join('|');
}

/** Компактная строка для QR-кода подтверждения подписания акта (до 458 байт). */
export function buildActSigningQrPayload(act: ExecutiveActRecord): string {
  const summary = getActSignatureSummary(act);
  const meta = getActTemplateMeta(act.templateId);
  return qrPayloadFrom({
    act,
    templateShortName: meta.shortName,
    status: effectiveStatus(act, summary.allSigned),
    verifyCode: buildActSigningVerifyCode(act),
  });
}

/** Приводит маршрут подписания к согласованному виду (для старых актов без поля signing). */
export function ensureActSigningProcess(act: ExecutiveActRecord): ActSigningProcess {
  const existing = act.signing;
  return {
    status: existing?.status === 'returned' ? 'returned' : 'in_progress',
    returnedBy: existing?.returnedBy ?? null,
    returnedAt: existing?.returnedAt ?? null,
    returnComment: existing?.returnComment ?? '',
    log: existing?.log ? [...existing.log] : [],
  };
}

export function getActSigningLog(act: ExecutiveActRecord): ActSigningLogEntry[] {
  return act.signing?.log ?? [];
}

function effectiveStatus(act: ExecutiveActRecord, allSigned: boolean): ActSigningStatus {
  if (allSigned) return 'completed';
  return act.signing?.status === 'returned' ? 'returned' : 'in_progress';
}

/** Состояние маршрута подписания по акту: стороны, сроки, просрочки, журнал и QR-подтверждение. */
export function buildActSigningView(act: ExecutiveActRecord, todayIso?: string): ActSigningView {
  const today = todayIso ?? new Date().toISOString().slice(0, 10);
  const summary = getActSignatureSummary(act);
  const meta = getActTemplateMeta(act.templateId);
  const status = effectiveStatus(act, summary.allSigned);
  const parties: ActSigningPartyView[] = ACT_SIGNATORY_ROLES.map(role => {
    const signature = summary.signatures[role];
    const signed = isActPartySigned(signature);
    const dueDate = signature.dueDate?.trim() || null;
    const daysLeft = dueDate ? daysBetween(today, dueDate) : null;
    const overdue = !signed && daysLeft !== null && daysLeft < 0;
    const dueSoon = !signed && daysLeft !== null && daysLeft >= 0 && daysLeft <= DUE_SOON_DAYS;
    return {
      role,
      roleLabel: ACT_SIGNATORY_ROLE_LABELS[role],
      shortLabel: ACT_SIGNATORY_ROLE_SHORT_LABELS[role],
      signer: signature.signer,
      basis: signature.basis,
      signed,
      signedDate: signed ? signature.signedDate : null,
      originalReceived: signature.originalReceived,
      dueDate,
      esignCode: signature.esignCode ?? null,
      esignValid: isActEsignValid(act, role),
      overdue,
      dueSoon,
      daysLeft,
    };
  });
  const unsignedParties = parties.filter(party => !party.signed);
  const dueDates = unsignedParties
    .map(party => party.dueDate)
    .filter((value): value is string => Boolean(value))
    .sort();
  const returnedBy = act.signing?.returnedBy ?? null;
  const verifyCode = buildActSigningVerifyCode(act);
  const base: ActSigningView = {
    actId: act.id,
    actNumber: act.actNumber,
    actDate: act.actDate,
    templateId: act.templateId,
    templateShortName: meta.shortName,
    workDescription: act.workDescription,
    objectName: act.objectName,
    locationAxis: act.locationAxis,
    status,
    statusLabel: ACT_SIGNING_STATUS_LABELS[status],
    parties,
    signedCount: summary.signedCount,
    totalCount: summary.totalCount,
    waitingCount: unsignedParties.length,
    overdueCount: parties.filter(party => party.overdue).length,
    dueSoonCount: parties.filter(party => party.dueSoon).length,
    nearestDueDate: dueDates[0] ?? null,
    originalsReceivedCount: summary.originalsReceivedCount,
    returnedBy,
    returnedByLabel: returnedBy ? ACT_SIGNATORY_ROLE_LABELS[returnedBy] : '',
    returnedAt: act.signing?.returnedAt ?? null,
    returnComment: act.signing?.returnComment ?? '',
    log: getActSigningLog(act),
    verifyCode,
    qrPayload: '',
  };
  base.qrPayload = qrPayloadFrom({ act, templateShortName: meta.shortName, status, verifyCode });
  return base;
}

function viewRank(view: ActSigningView): number {
  if (view.status === 'returned') return 0;
  if (view.status === 'completed') return 4;
  if (view.overdueCount > 0) return 1;
  if (view.dueSoonCount > 0) return 2;
  return 3;
}

/** Реестр подписания по всем актам проекта: сводка, напоминания и упорядоченный список. */
export function buildSigningRegister(acts: readonly ExecutiveActRecord[], todayIso?: string): SigningRegister {
  const views = acts.map(act => buildActSigningView(act, todayIso));
  const reminders: SigningReminder[] = [];
  for (const view of views) {
    for (const party of view.parties) {
      if (party.signed || !party.dueDate || party.daysLeft === null) continue;
      if (party.daysLeft > DUE_SOON_DAYS) continue;
      reminders.push({
        actId: view.actId,
        actNumber: view.actNumber,
        role: party.role,
        roleLabel: party.roleLabel,
        shortLabel: party.shortLabel,
        signer: party.signer,
        dueDate: party.dueDate,
        daysLeft: party.daysLeft,
        overdue: party.daysLeft < 0,
      });
    }
  }
  reminders.sort((left, right) => (
    left.daysLeft - right.daysLeft
    || left.actNumber.localeCompare(right.actNumber, 'ru')
    || left.roleLabel.localeCompare(right.roleLabel, 'ru')
  ));

  const sortedActs = [...views].sort((left, right) => (
    viewRank(left) - viewRank(right)
    || (left.nearestDueDate ?? '9999-12-31').localeCompare(right.nearestDueDate ?? '9999-12-31')
    || right.actDate.localeCompare(left.actDate)
    || left.actNumber.localeCompare(right.actNumber, 'ru')
  ));

  return {
    acts: sortedActs,
    reminders,
    summary: {
      totalActs: views.length,
      waitingActs: views.filter(view => view.status !== 'completed').length,
      completedActs: views.filter(view => view.status === 'completed').length,
      returnedActs: views.filter(view => view.status === 'returned').length,
      overdueActs: views.filter(view => view.overdueCount > 0).length,
      overdueParties: reminders.filter(reminder => reminder.overdue).length,
      dueSoonParties: reminders.filter(reminder => !reminder.overdue).length,
      unsignedParties: views.reduce((sum, view) => sum + view.waitingCount, 0),
    },
  };
}

function applySigningChange(
  act: ExecutiveActRecord,
  signatures: ActPartySignatures,
  process: ActSigningProcess,
  now: string,
): ExecutiveActRecord {
  const summary = summarizeActSignatures(signatures);
  return {
    ...act,
    signatures,
    signing: process,
    status: summary.allSigned ? 'signed' : 'draft',
    updatedAt: now,
    revision: act.revision + 1,
  };
}

function logEntry(
  action: ActSigningAction,
  role: ActSignatoryRole | null,
  actor: string,
  comment: string,
  at: string,
  extra?: { signedDate?: string | null; esignCode?: string | null },
): ActSigningLogEntry {
  return {
    id: crypto.randomUUID(),
    at,
    action,
    role,
    actor: actor.trim() || 'Инженер ПТО',
    comment: comment.trim(),
    ...(extra?.signedDate !== undefined ? { signedDate: extra.signedDate } : {}),
    ...(extra?.esignCode !== undefined ? { esignCode: extra.esignCode } : {}),
  };
}

/** Назначает ответственного (Ф.И.О.) и/или срок подписания стороне; пишет действие в журнал. */
export function updateActSigningParty(
  act: ExecutiveActRecord,
  role: ActSignatoryRole,
  patch: { signer?: string; dueDate?: string | null },
  actor: string,
  now = new Date().toISOString(),
): ExecutiveActRecord {
  const signatures = resolveActSignatures(act);
  const current = signatures[role];
  const nextSigner = patch.signer !== undefined ? patch.signer.trim() : current.signer;
  const nextDue = patch.dueDate !== undefined ? (patch.dueDate?.trim() || null) : (current.dueDate ?? null);
  if (nextSigner === current.signer && nextDue === (current.dueDate ?? null)) return act;

  const nextSignatures = {
    ...signatures,
    [role]: { ...current, signer: nextSigner, dueDate: nextDue },
  } as ActPartySignatures;
  const process = ensureActSigningProcess(act);
  const changes: string[] = [];
  if (nextSigner !== current.signer) changes.push(`ответственный: ${nextSigner || 'не назначен'}`);
  if (nextDue !== (current.dueDate ?? null)) changes.push(`срок: ${nextDue ?? 'не задан'}`);
  process.log = [
    ...process.log,
    logEntry(nextSigner !== current.signer ? 'assigned' : 'deadline', role, actor, changes.join(' · '), now),
  ];
  return applySigningChange(act, nextSignatures, process, now);
}

/** Назначает единый срок подписания всем ещё не подписавшим сторонам. */
export function assignActSigningDeadline(
  act: ExecutiveActRecord,
  dueDate: string,
  actor: string,
  now = new Date().toISOString(),
): ExecutiveActRecord {
  const due = dueDate.trim();
  if (!due) return act;
  const signatures = resolveActSignatures(act);
  const nextSignatures = { ...signatures } as ActPartySignatures;
  let changed = false;
  for (const role of ACT_SIGNATORY_ROLES) {
    if (isActPartySigned(signatures[role])) continue;
    if ((signatures[role].dueDate ?? null) === due) continue;
    nextSignatures[role] = { ...signatures[role], dueDate: due };
    changed = true;
  }
  if (!changed) return act;
  const process = ensureActSigningProcess(act);
  process.log = [
    ...process.log,
    logEntry('deadline', null, actor, `Срок подписания для неподписанных сторон: ${due}`, now),
  ];
  return applySigningChange(act, nextSignatures, process, now);
}

/** Сторона подписывает акт: обычной подписью или электронной (с кодом подтверждения ЭП). */
export function signActParty(
  act: ExecutiveActRecord,
  role: ActSignatoryRole,
  options: { actor: string; signedDate?: string; electronic?: boolean; comment?: string; now?: string },
): ExecutiveActRecord {
  const now = options.now ?? new Date().toISOString();
  const signatures = resolveActSignatures(act);
  const current = signatures[role];
  if (isActPartySigned(current)) return act;
  const signedDate = options.signedDate?.trim() || now.slice(0, 10);
  const esignCode = options.electronic
    ? buildActEsignCode({ actId: act.id, role, signedDate, actNumber: act.actNumber })
    : null;
  const nextSignatures = {
    ...signatures,
    [role]: { ...current, signed: true, signedDate, esignCode },
  } as ActPartySignatures;
  const process = ensureActSigningProcess(act);
  process.log = [
    ...process.log,
    logEntry(
      'signed',
      role,
      options.actor.trim() || current.signer,
      options.comment?.trim() || (options.electronic ? 'Подписано электронной подписью' : 'Подписано'),
      now,
      { signedDate, esignCode },
    ),
  ];
  const summary = summarizeActSignatures(nextSignatures);
  if (summary.allSigned) {
    process.status = 'in_progress';
    process.returnedBy = null;
    process.returnedAt = null;
    process.returnComment = '';
  }
  return applySigningChange(act, nextSignatures, process, now);
}

/** Подписывает акт всеми ещё не подписавшими сторонами (пакетное подписание). */
export function signActByAllParties(
  act: ExecutiveActRecord,
  options: { actor: string; signedDate?: string; electronic?: boolean; now?: string },
): ExecutiveActRecord {
  const now = options.now ?? new Date().toISOString();
  let next = act;
  for (const role of ACT_SIGNATORY_ROLES) {
    if (isActPartySigned(resolveActSignatures(next)[role])) continue;
    next = signActParty(next, role, { ...options, now });
  }
  if (next === act) {
    if (act.status === 'signed') return act;
    const summary = getActSignatureSummary(act);
    if (summary.allSigned) {
      return { ...act, status: 'signed', updatedAt: now, revision: act.revision + 1 };
    }
  }
  return next;
}

/** Сторона возвращает акт на доработку: её подпись снимается, причина пишется в журнал. */
export function returnActToRevision(
  act: ExecutiveActRecord,
  role: ActSignatoryRole,
  comment: string,
  actor: string,
  now = new Date().toISOString(),
): ExecutiveActRecord {
  const signatures = resolveActSignatures(act);
  const current = signatures[role];
  const reason = comment.trim() || 'Причина не указана';
  const nextSignatures = {
    ...signatures,
    [role]: { ...current, signed: false, signedDate: null, originalReceived: false, esignCode: null },
  } as ActPartySignatures;
  const process = ensureActSigningProcess(act);
  process.status = 'returned';
  process.returnedBy = role;
  process.returnedAt = now;
  process.returnComment = reason;
  process.log = [
    ...process.log,
    logEntry('returned', role, actor.trim() || current.signer, reason, now),
  ];
  return applySigningChange(act, nextSignatures, process, now);
}

/** Повторно направляет доработанный акт на подписание. */
export function resubmitActForSigning(
  act: ExecutiveActRecord,
  actor: string,
  comment?: string,
  now = new Date().toISOString(),
): ExecutiveActRecord {
  const process = ensureActSigningProcess(act);
  if (process.status !== 'returned') return act;
  process.status = 'in_progress';
  process.returnedBy = null;
  process.returnedAt = null;
  process.returnComment = '';
  process.log = [
    ...process.log,
    logEntry(
      'resubmitted',
      null,
      actor,
      comment?.trim() || 'Акт доработан и повторно направлен на подписание',
      now,
    ),
  ];
  return applySigningChange(act, resolveActSignatures(act), process, now);
}
