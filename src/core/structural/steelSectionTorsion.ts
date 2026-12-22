import type { SteelIBeamProfile } from './beamBending';

/**
 * Крутильная постоянная Сен-Венана J_t считается по геометрии сечения (без справочной
 * оценки): каждый прямоугольный элемент — по уточнённой формуле Сен-Венана
 * J = (1/3)·a·b³·(1 − 0,63·b/a + 0,052·(b/a)⁵) при a ≥ b; замкнутая труба — по
 * формуле Бредта J = 4·A_m²·t/∮ds = 2·A_m²·t/((h − t) + (b − t)).
 *
 * Галтели (радиусы сопряжений полок со стенкой) прокатного профиля не учитываются:
 * они повышают J_t (для 30Б1 примерно на 15 %) и дают запас в общую устойчивость.
 */

/** J_t прямоугольника a×b, мм⁴ (a — длина, b — толщина). */
export function torsionRectMm4(aMm: number, bMm: number): number {
  const a = Math.max(aMm, bMm);
  const b = Math.min(aMm, bMm);
  if (!(a > 0) || !(b > 0)) return 1e-6;
  const k = b / a;
  return ((a * b ** 3) / 3) * (1 - 0.63 * k + 0.052 * k ** 5);
}

/** J_t сечения по геометрии профиля (двутавр, швеллер, уголок, труба), мм⁴. */
export function torsionConstantMm4(profile: SteelIBeamProfile, twMm: number, tfMm: number): number {
  const hMm = profile.hMm;
  const bMm = profile.bMm;
  if (profile.family === 'tube') {
    // Замкнутый контур (Бредт): J = 4·A_m²·t/∮ds = 2·A_m²·t/((h−t)+(b−t))
    const t = (twMm + tfMm) / 2;
    const aM = (hMm - t) * (bMm - t);
    return (2 * aM * aM * t) / ((hMm - t) + (bMm - t));
  }
  if (profile.family === 'angle') {
    // Уголок: полка b×t_f и вторая полка (h − t_f)×t_w
    return torsionRectMm4(bMm, tfMm) + torsionRectMm4(hMm - tfMm, twMm);
  }
  // Двутавр и швеллер: стенка (h − 2t_f)×t_w и две полки b×t_f
  return torsionRectMm4(hMm - 2 * tfMm, twMm) + 2 * torsionRectMm4(bMm, tfMm);
}
