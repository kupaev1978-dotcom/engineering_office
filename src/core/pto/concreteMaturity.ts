import type { ConcreteClassId } from '../field/rebar';

export interface ConcreteTempReading {
  id: string;
  hoursFromPour: number;
  tempC: number;
  note: string;
}

export interface ConcretePourLog {
  id: string;
  projectId: string;
  elementId: string | null;
  structureName: string;
  pourDate: string;
  concreteClass: ConcreteClassId;
  volumeM3: number;
  targetStrengthPercent: number;
  datumTempC: number;
  readings: ConcreteTempReading[];
  note: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface ConcreteMaturityEvaluation {
  totalHours: number;
  maturityDegHours: number;
  estimatedPercentR28: number;
  targetStrengthPercent: number;
  targetReached: boolean;
  estimatedRemainingHoursAtLastTemp: number | null;
  minRecordedTempC: number | null;
  frostRiskBeforeCritical: boolean;
  warnings: string[];
}

export function validateConcretePourLog(log: ConcretePourLog): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!log.id?.trim() || !log.projectId?.trim()) errors.push('Укажите проект и идентификатор заливки.');
  if (!log.structureName?.trim()) errors.push('Укажите конструкцию или захватку бетонирования.');
  if (!Number.isFinite(log.volumeM3) || log.volumeM3 <= 0) errors.push('Объём бетонирования должен быть больше нуля.');
  if (!Number.isFinite(log.targetStrengthPercent) || log.targetStrengthPercent <= 0 || log.targetStrengthPercent > 100) {
    errors.push('Целевая прочность должна быть в диапазоне (0; 100]%.');
  }
  if (!Number.isFinite(log.datumTempC) || log.datumTempC < -20 || log.datumTempC > 10) {
    errors.push('Базовая температура зрелости T0 должна быть в диапазоне [−20; +10] °C.');
  }
  if (!Array.isArray(log.readings)) {
    errors.push('Некорректный формат замеров температуры.');
  } else {
    for (const r of log.readings) {
      if (!Number.isFinite(r.hoursFromPour) || r.hoursFromPour < 0 || !Number.isFinite(r.tempC) || r.tempC < -50 || r.tempC > 95) {
        errors.push('Замеры должны содержать неотрицательное время (ч) и температуру от −50 до +95 °C.');
        break;
      }
    }
  }
  if (!Number.isInteger(log.revision) || log.revision < 1) errors.push('Некорректный номер ревизии.');
  return { valid: errors.length === 0, errors };
}

function maturityToStrengthPercent(maturityDegHours: number): number {
  if (maturityDegHours <= 0) return 0;
  // Калибровка под типичный портландцементный бетон при +20°C (T0=-10°C): 3 сут ~52%, 7 сут ~76%, 28 сут 100%
  return Math.min(100, (100 * 1.15 * maturityDegHours) / (maturityDegHours + 2600));
}

function strengthPercentToMaturity(percent: number): number {
  const clamped = Math.min(99.9, Math.max(0, percent));
  // Инверсия: p/100 = 1.15*M / (M + 2600) => M = 2600 * (p/100) / (1.15 - p/100)
  const frac = clamped / 100;
  return (2600 * frac) / (1.15 - frac);
}

/** Оценка зрелости бетона по правилу Нерса-Сола M = Σ max(0, Tavg - T0) * Δt. */
export function evaluateConcreteMaturity(log: ConcretePourLog): ConcreteMaturityEvaluation {
  const sorted = [...log.readings].sort((a, b) => a.hoursFromPour - b.hoursFromPour);
  const warnings: string[] = [
    'Оценка прочности по градусо-часам ориентировочная; отпускную и распалубочную прочность подтверждают по ГОСТ 18105 / ГОСТ 22690 и техкарте бетона.',
  ];

  if (sorted.length === 0) {
    return {
      totalHours: 0,
      maturityDegHours: 0,
      estimatedPercentR28: 0,
      targetStrengthPercent: log.targetStrengthPercent,
      targetReached: false,
      estimatedRemainingHoursAtLastTemp: null,
      minRecordedTempC: null,
      frostRiskBeforeCritical: false,
      warnings,
    };
  }

  const datumTempC = Number.isFinite(log.datumTempC) ? log.datumTempC : -10;
  let maturityDegHours = 0;
  let prevHours = 0;
  let prevTemp = sorted[0].tempC;
  let minRecordedTempC = sorted[0].tempC;
  let frostRiskBeforeCritical = false;

  if (sorted[0].hoursFromPour === 0 && sorted[0].tempC <= 0) {
    frostRiskBeforeCritical = true;
  }

  for (let i = 0; i < sorted.length; i += 1) {
    const cur = sorted[i];
    minRecordedTempC = Math.min(minRecordedTempC, cur.tempC);
    const dt = cur.hoursFromPour - prevHours;
    if (dt > 0) {
      const avgT = (prevTemp + cur.tempC) / 2;
      maturityDegHours += Math.max(0, avgT - datumTempC) * dt;
    }
    const pctAtStep = maturityToStrengthPercent(maturityDegHours);
    if (cur.tempC <= 0 && pctAtStep < 40) {
      frostRiskBeforeCritical = true;
    }
    prevHours = cur.hoursFromPour;
    prevTemp = cur.tempC;
  }

  const totalHours = sorted[sorted.length - 1].hoursFromPour;
  const estimatedPercentR28 = maturityToStrengthPercent(maturityDegHours);
  const targetReached = estimatedPercentR28 >= log.targetStrengthPercent - 1e-6;
  const lastTemp = sorted[sorted.length - 1].tempC;

  let estimatedRemainingHoursAtLastTemp: number | null = null;
  if (!targetReached) {
    const neededMaturity = strengthPercentToMaturity(log.targetStrengthPercent);
    const deltaMaturity = Math.max(0, neededMaturity - maturityDegHours);
    const ratePerHour = lastTemp - datumTempC;
    if (ratePerHour > 0) {
      estimatedRemainingHoursAtLastTemp = deltaMaturity / ratePerHour;
    }
  } else {
    estimatedRemainingHoursAtLastTemp = 0;
  }

  if (frostRiskBeforeCritical) {
    warnings.push('КРИТИЧЕСКИЙ РИСК ЗАМОРАЖИВАНИЯ: зафиксирована температура ≤ 0 °C до набора 40% R28. Требуется обогрев и лабораторный контроль прочности.');
  }
  if (lastTemp > 65) {
    warnings.push('Температура бетона превышает +65 °C: контролируйте температурный градиент по сечению во избежание трещин (СП 70.13330).');
  }

  return {
    totalHours,
    maturityDegHours,
    estimatedPercentR28,
    targetStrengthPercent: log.targetStrengthPercent,
    targetReached,
    estimatedRemainingHoursAtLastTemp,
    minRecordedTempC,
    frostRiskBeforeCritical,
    warnings,
  };
}
