/**
 * Таблица Д.3 СП 16.13330.2017 (действующая редакция) — коэффициенты устойчивости
 * при сжатии с изгибом φ_e сплошностенчатых стержней в плоскости действия момента,
 * совпадающей с плоскостью симметрии.
 *
 * В СП значения приведены как 1000·φ_e (например, 967 при λ̄ = 0,5 и m_ef = 0,1 → φ_e = 0,967).
 * Строки — условная гибкость λ̄ = 0,5…9,0; столбцы — приведённый относительный
 * эксцентриситет m_ef = 0,1…20. Нижняя правая часть таблицы в СП не заполнена
 * (для больших λ̄ строка заканчивается меньшим m_ef) — для таких клеток принимается
 * последнее табличное значение строки (с признаком в результате).
 *
 * Ограничения по примечаниям к табл. Д.3: при λ̄ < 0,5 принимается λ̄ = 0,5;
 * при m_ef < 0,1 принимается m_ef = 0,1; при m_ef > 20 — расчёт как для
 * изгибаемого элемента (п. 9.2.2), в таблице берётся крайний столбец.
 * Промежуточные значения — двойной линейной интерполяцией по λ̄ и m_ef.
 */

export const PHI_E_MEF_COLUMNS: readonly number[] = [
  0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 8, 9, 10, 12, 14, 17, 20,
];

interface PhiERow {
  lambdaBar: number;
  /** Значения φ_e по столбцам PHI_E_MEF_COLUMNS с начала строки (дальше таблица не заполнена). */
  values: readonly number[];
}

const PHI_E_ROWS: readonly PhiERow[] = [
  {
    lambdaBar: 0.5,
    values: [0.967, 0.922, 0.85, 0.782, 0.722, 0.669, 0.62, 0.577, 0.538, 0.469, 0.417, 0.37, 0.337, 0.307, 0.28, 0.26, 0.237, 0.222, 0.21, 0.183, 0.164, 0.15, 0.125, 0.106, 0.09, 0.077],
  },
  {
    lambdaBar: 1,
    values: [0.925, 0.854, 0.778, 0.711, 0.653, 0.6, 0.563, 0.52, 0.484, 0.427, 0.382, 0.341, 0.307, 0.283, 0.259, 0.24, 0.225, 0.209, 0.196, 0.175, 0.157, 0.142, 0.121, 0.103, 0.086, 0.074],
  },
  {
    lambdaBar: 1.5,
    values: [0.875, 0.804, 0.716, 0.647, 0.593, 0.548, 0.507, 0.47, 0.439, 0.388, 0.347, 0.312, 0.283, 0.262, 0.24, 0.223, 0.207, 0.195, 0.182, 0.163, 0.148, 0.134, 0.114, 0.099, 0.082, 0.07],
  },
  {
    lambdaBar: 2,
    values: [0.813, 0.742, 0.653, 0.587, 0.536, 0.496, 0.457, 0.425, 0.397, 0.352, 0.315, 0.286, 0.26, 0.24, 0.222, 0.206, 0.193, 0.182, 0.17, 0.153, 0.138, 0.125, 0.107, 0.094, 0.079, 0.067],
  },
  {
    lambdaBar: 2.5,
    values: [0.742, 0.672, 0.587, 0.526, 0.48, 0.442, 0.41, 0.383, 0.357, 0.317, 0.287, 0.262, 0.238, 0.22, 0.204, 0.19, 0.178, 0.168, 0.158, 0.144, 0.13, 0.118, 0.101, 0.09, 0.076, 0.065],
  },
  {
    lambdaBar: 3,
    values: [0.667, 0.597, 0.52, 0.465, 0.425, 0.395, 0.365, 0.342, 0.32, 0.287, 0.26, 0.238, 0.217, 0.202, 0.187, 0.175, 0.166, 0.156, 0.147, 0.135, 0.123, 0.112, 0.097, 0.086, 0.073, 0.063],
  },
  {
    lambdaBar: 3.5,
    values: [0.587, 0.522, 0.455, 0.408, 0.375, 0.35, 0.325, 0.303, 0.287, 0.258, 0.233, 0.216, 0.198, 0.183, 0.172, 0.162, 0.153, 0.145, 0.137, 0.125, 0.115, 0.106, 0.092, 0.082, 0.069, 0.06],
  },
  {
    lambdaBar: 4,
    values: [0.505, 0.447, 0.394, 0.356, 0.33, 0.309, 0.289, 0.27, 0.256, 0.232, 0.212, 0.197, 0.181, 0.168, 0.158, 0.149, 0.14, 0.135, 0.127, 0.118, 0.108, 0.098, 0.088, 0.078, 0.066, 0.057],
  },
  {
    lambdaBar: 4.5,
    values: [0.418, 0.382, 0.342, 0.31, 0.288, 0.272, 0.257, 0.242, 0.229, 0.208, 0.192, 0.178, 0.165, 0.155, 0.146, 0.137, 0.13, 0.125, 0.118, 0.11, 0.101, 0.093, 0.083, 0.075, 0.064, 0.055],
  },
  {
    lambdaBar: 5,
    values: [0.354, 0.326, 0.295, 0.273, 0.253, 0.239, 0.225, 0.215, 0.205, 0.188, 0.175, 0.162, 0.15, 0.143, 0.135, 0.126, 0.12, 0.117, 0.111, 0.103, 0.095, 0.088, 0.079, 0.072, 0.062, 0.053],
  },
  {
    lambdaBar: 5.5,
    values: [0.302, 0.28, 0.256, 0.24, 0.224, 0.212, 0.2, 0.192, 0.184, 0.17, 0.158, 0.148, 0.138, 0.132, 0.124, 0.117, 0.112, 0.108, 0.104, 0.095, 0.089, 0.084],
  },
  {
    lambdaBar: 6,
    values: [0.258, 0.244, 0.223, 0.21, 0.198, 0.19, 0.178, 0.172, 0.166, 0.153, 0.145, 0.137, 0.128, 0.12, 0.115, 0.109, 0.104, 0.1],
  },
  {
    lambdaBar: 6.5,
    values: [0.223, 0.213, 0.196, 0.185, 0.176, 0.17, 0.16, 0.155, 0.149, 0.14, 0.132, 0.125, 0.117, 0.112, 0.106, 0.101, 0.097, 0.094],
  },
  {
    lambdaBar: 7,
    values: [0.194, 0.186, 0.173, 0.163, 0.157, 0.152, 0.145, 0.141, 0.136, 0.127, 0.121, 0.115, 0.108, 0.102, 0.098, 0.094, 0.091, 0.087],
  },
  {
    lambdaBar: 8,
    values: [0.152, 0.146, 0.138, 0.133, 0.128, 0.121, 0.117, 0.115, 0.113, 0.106, 0.1, 0.095, 0.091, 0.087, 0.083, 0.081, 0.078, 0.076],
  },
  {
    lambdaBar: 9,
    values: [0.122, 0.117, 0.112, 0.107, 0.103, 0.1, 0.098, 0.096, 0.093],
  },
];

const LAMBDA_MIN = PHI_E_ROWS[0].lambdaBar;
const LAMBDA_MAX = PHI_E_ROWS[PHI_E_ROWS.length - 1].lambdaBar;
const MEF_MIN = PHI_E_MEF_COLUMNS[0];
const MEF_MAX = PHI_E_MEF_COLUMNS[PHI_E_MEF_COLUMNS.length - 1];

export interface PhiETableLookup {
  /** Значение φ_e по табл. Д.3 (двойная линейная интерполяция). */
  phiE: number;
  /** Принятая (после ограничений) условная гибкость λ̄. */
  lambdaBar: number;
  /** Принятый (после ограничений) приведённый относительный эксцентриситет m_ef. */
  reducedEccentricity: number;
  /** Строки таблицы, между которыми интерполируется λ̄. */
  lambdaBrackets: readonly [number, number];
  /** Столбцы таблицы, между которыми интерполируется m_ef. */
  mefBrackets: readonly [number, number];
  lambdaClampedLow: boolean;
  lambdaClampedHigh: boolean;
  mefClampedLow: boolean;
  mefClampedHigh: boolean;
  /** m_ef больше последнего заполненного столбца строки — принято крайнее табличное значение. */
  rowClamped: boolean;
}

function rowLookup(row: PhiERow, mEf: number): { value: number; lo: number; hi: number; clamped: boolean } {
  const n = row.values.length;
  const lastM = PHI_E_MEF_COLUMNS[n - 1];
  if (mEf >= lastM - 1e-12) {
    return { value: row.values[n - 1], lo: lastM, hi: lastM, clamped: mEf > lastM + 1e-12 };
  }
  let j = 0;
  while (j < n - 2 && PHI_E_MEF_COLUMNS[j + 1] < mEf) j += 1;
  const m0 = PHI_E_MEF_COLUMNS[j];
  const m1 = PHI_E_MEF_COLUMNS[j + 1];
  const t = (mEf - m0) / (m1 - m0);
  return { value: row.values[j] + (row.values[j + 1] - row.values[j]) * t, lo: m0, hi: m1, clamped: false };
}

/** Двойная линейная интерполяция φ_e по табл. Д.3 СП 16.13330.2017 с ограничениями по примечаниям. */
export function lookupPhiE(lambdaBar: number, reducedEccentricity: number): PhiETableLookup {
  if (!Number.isFinite(lambdaBar)) throw new RangeError('Условная гибкость λ̄: значение должно быть конечным.');
  if (!Number.isFinite(reducedEccentricity) || reducedEccentricity < 0) {
    throw new RangeError('Приведённый эксцентриситет m_ef: значение не может быть отрицательным.');
  }
  const lambdaClampedLow = lambdaBar < LAMBDA_MIN;
  const lambdaClampedHigh = lambdaBar > LAMBDA_MAX;
  const lambdaUsed = Math.min(LAMBDA_MAX, Math.max(LAMBDA_MIN, lambdaBar));
  const mefClampedLow = reducedEccentricity < MEF_MIN;
  const mefClampedHigh = reducedEccentricity > MEF_MAX;
  const mefUsed = Math.min(MEF_MAX, Math.max(MEF_MIN, reducedEccentricity));

  let i0 = 0;
  let i1 = 0;
  if (!lambdaClampedLow && !lambdaClampedHigh) {
    while (i0 < PHI_E_ROWS.length - 2 && PHI_E_ROWS[i0 + 1].lambdaBar < lambdaUsed) i0 += 1;
    i1 = Math.min(i0 + 1, PHI_E_ROWS.length - 1);
  } else if (lambdaClampedHigh) {
    i0 = PHI_E_ROWS.length - 1;
    i1 = i0;
  }

  const row0 = PHI_E_ROWS[i0];
  const row1 = PHI_E_ROWS[i1];
  const v0 = rowLookup(row0, mefUsed);
  const v1 = i1 === i0 ? v0 : rowLookup(row1, mefUsed);
  const lambdaFrac = i1 === i0 ? 0 : (lambdaUsed - row0.lambdaBar) / (row1.lambdaBar - row0.lambdaBar);
  const phiE = v0.value + (v1.value - v0.value) * lambdaFrac;

  return {
    phiE,
    lambdaBar: lambdaUsed,
    reducedEccentricity: mefUsed,
    lambdaBrackets: [row0.lambdaBar, row1.lambdaBar],
    mefBrackets: [v0.lo, v0.hi],
    lambdaClampedLow,
    lambdaClampedHigh,
    mefClampedLow,
    mefClampedHigh,
    rowClamped: v0.clamped || v1.clamped,
  };
}
