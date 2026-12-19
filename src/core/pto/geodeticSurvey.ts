export interface GeodeticMeasurement {
  id: string;
  projectId: string;
  elementId: string | null;
  axisLabel: string;
  designXM: number;
  designYM: number;
  dxMm: number;
  dyMm: number;
  dhMm: number;
  allowedPlanMm: number;
  allowedElevMm: number;
  measuredDate: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface GeodeticEvaluation {
  radialPlanMm: number;
  planPasses: boolean;
  elevPasses: boolean;
  passes: boolean;
}

export interface GeodeticSummary {
  total: number;
  passing: number;
  failing: number;
  maxRadialMm: number;
  maxAbsElevMm: number;
}

export function validateGeodeticMeasurement(m: GeodeticMeasurement): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!m.id?.trim() || !m.projectId?.trim()) errors.push('Укажите проект и идентификатор замера.');
  if (!m.axisLabel?.trim()) errors.push('Укажите привязку к осям или марку элемента.');
  if (![m.designXM, m.designYM, m.dxMm, m.dyMm, m.dhMm].every(Number.isFinite)) {
    errors.push('Координаты и отклонения должны быть конечными числами.');
  }
  if (!Number.isFinite(m.allowedPlanMm) || m.allowedPlanMm <= 0 || !Number.isFinite(m.allowedElevMm) || m.allowedElevMm <= 0) {
    errors.push('Допуски в плане и по высоте должны быть больше нуля.');
  }
  if (!Number.isInteger(m.revision) || m.revision < 1) errors.push('Некорректный номер ревизии.');
  return { valid: errors.length === 0, errors };
}

export function evaluateGeodeticPoint(m: GeodeticMeasurement): GeodeticEvaluation {
  const radialPlanMm = Math.hypot(m.dxMm, m.dyMm);
  const planPasses = radialPlanMm <= m.allowedPlanMm + 1e-9;
  const elevPasses = Math.abs(m.dhMm) <= m.allowedElevMm + 1e-9;
  return {
    radialPlanMm,
    planPasses,
    elevPasses,
    passes: planPasses && elevPasses,
  };
}

export function summarizeGeodeticSurvey(points: readonly GeodeticMeasurement[]): GeodeticSummary {
  let passing = 0;
  let failing = 0;
  let maxRadialMm = 0;
  let maxAbsElevMm = 0;
  for (const p of points) {
    const ev = evaluateGeodeticPoint(p);
    if (ev.passes) passing += 1;
    else failing += 1;
    maxRadialMm = Math.max(maxRadialMm, ev.radialPlanMm);
    maxAbsElevMm = Math.max(maxAbsElevMm, Math.abs(p.dhMm));
  }
  return { total: points.length, passing, failing, maxRadialMm, maxAbsElevMm };
}
