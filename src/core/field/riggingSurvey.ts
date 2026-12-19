export interface SlingTensionResult {
  loadWeightKN: number;
  effectiveBranches: number;
  angleFromVerticalDeg: number;
  includedAngleDeg: number;
  overloadFactor: number;
  tensionPerBranchKN: number;
  requiredCapacityTonsPerBranch: number;
  warnings: string[];
}

export type SlopeInputMode = 'percent' | 'permille' | 'degrees' | 'ratio' | 'rise-run';

export interface SlopeConversionResult {
  percent: number;
  permille: number;
  degrees: number;
  ratioDenominator: number | null;
  riseMm: number;
  runM: number;
  inclinedLengthM: number;
}

export interface ToleranceCheckResult {
  measuredMm: number;
  allowedMm: number;
  utilizationPercent: number;
  excessMm: number;
  withinTolerance: boolean;
}

const GRAVITY = 9.80665;

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label}: значение должно быть конечным и больше нуля.`);
  }
}

/** Расчёт усилия в ветвях стропа с учётом угла наклона и числа рабочих ветвей. */
export function calculateSlingTension(args: {
  massTons: number;
  branchCount: 1 | 2 | 3 | 4;
  angleFromVerticalDeg: number;
  dynamicFactor?: number;
  assumeEqualFourBranches?: boolean;
}): SlingTensionResult {
  positive(args.massTons, 'Масса груза, т');
  if (![1, 2, 3, 4].includes(args.branchCount)) {
    throw new RangeError('Допустимое количество ветвей стропа: 1, 2, 3 или 4.');
  }
  if (!Number.isFinite(args.angleFromVerticalDeg) || args.angleFromVerticalDeg < 0 || args.angleFromVerticalDeg >= 85) {
    throw new RangeError('Угол ветви от вертикали должен быть в диапазоне [0°; 85°).');
  }
  const dynamicFactor = args.dynamicFactor ?? 1.0;
  if (!Number.isFinite(dynamicFactor) || dynamicFactor < 1) {
    throw new RangeError('Коэффициент динамичности должен быть ≥ 1.0.');
  }

  const effectiveBranches =
    args.branchCount === 1
      ? 1
      : args.branchCount === 4 && !args.assumeEqualFourBranches
        ? 3
        : args.branchCount;

  const angleRad = (args.angleFromVerticalDeg * Math.PI) / 180;
  const overloadFactor = args.branchCount === 1 ? 1 : 1 / Math.cos(angleRad);
  const loadWeightKN = args.massTons * GRAVITY;
  const tensionPerBranchKN = (loadWeightKN * dynamicFactor * overloadFactor) / effectiveBranches;
  const requiredCapacityTonsPerBranch = tensionPerBranchKN / GRAVITY;
  const includedAngleDeg = args.branchCount === 1 ? 0 : args.angleFromVerticalDeg * 2;

  const warnings: string[] = [];
  if (args.branchCount === 4 && !args.assumeEqualFourBranches) {
    warnings.push('Для 4-ветвевого стропа при жёстком грузе без балансирной траверсы принято 3 расчётных ветви.');
  }
  if (args.branchCount > 1 && args.angleFromVerticalDeg > 45) {
    warnings.push('ВНИМАНИЕ: угол от вертикали > 45° (между ветвями > 90°) запрещён стандартными правилами строповки для стропов общего назначения.');
  }
  if (args.branchCount === 1 && args.angleFromVerticalDeg > 0) {
    warnings.push('Для одноветвевого стропа принята вертикальная подвеска (cos α = 1).');
  }

  return {
    loadWeightKN,
    effectiveBranches,
    angleFromVerticalDeg: args.branchCount === 1 ? 0 : args.angleFromVerticalDeg,
    includedAngleDeg,
    overloadFactor,
    tensionPerBranchKN,
    requiredCapacityTonsPerBranch,
    warnings,
  };
}

/** Взаимный пересчёт геодезических уклонов (%, ‰, градусы, 1:X, превышение ΔH на длине L). */
export function calculateSlopeConversion(args: {
  mode: SlopeInputMode;
  value: number;
  runLengthM: number;
}): SlopeConversionResult {
  positive(args.runLengthM, 'Базовая горизонтальная длина L, м');
  if (!Number.isFinite(args.value)) {
    throw new RangeError('Значение уклона должно быть конечным числом.');
  }

  let tangent: number;
  if (args.mode === 'percent') {
    tangent = args.value / 100;
  } else if (args.mode === 'permille') {
    tangent = args.value / 1000;
  } else if (args.mode === 'degrees') {
    if (Math.abs(args.value) >= 89.9) throw new RangeError('Угол уклона должен быть менее 89.9°.');
    tangent = Math.tan((args.value * Math.PI) / 180);
  } else if (args.mode === 'ratio') {
    if (args.value === 0) throw new RangeError('Знаменатель X в отношении 1:X не может быть нулём.');
    tangent = 1 / args.value;
  } else {
    // rise-run: value is rise in mm over runLengthM
    tangent = (args.value / 1000) / args.runLengthM;
  }

  const percent = tangent * 100;
  const permille = tangent * 1000;
  const degrees = (Math.atan(tangent) * 180) / Math.PI;
  const ratioDenominator = Math.abs(tangent) > 1e-12 ? 1 / tangent : null;
  const riseMm = tangent * args.runLengthM * 1000;
  const inclinedLengthM = Math.hypot(args.runLengthM, riseMm / 1000);

  return {
    percent,
    permille,
    degrees,
    ratioDenominator,
    riseMm,
    runM: args.runLengthM,
    inclinedLengthM,
  };
}

export function checkGeodeticTolerance(measuredMm: number, allowedMm: number): ToleranceCheckResult {
  if (!Number.isFinite(measuredMm) || !Number.isFinite(allowedMm) || allowedMm <= 0) {
    throw new RangeError('Отклонение должно быть конечным числом, а допуск — положительным.');
  }
  const absMeasured = Math.abs(measuredMm);
  const utilizationPercent = (absMeasured / allowedMm) * 100;
  const excessMm = Math.max(0, absMeasured - allowedMm);
  return {
    measuredMm,
    allowedMm,
    utilizationPercent,
    excessMm,
    withinTolerance: absMeasured <= allowedMm,
  };
}

export interface CraneOutriggerSupportResult {
  padAreaRequiredM2: number;
  minSquarePadSideM: number;
  actualPadAreaM2: number;
  actualGroundPressureKPa: number;
  groundUtilizationPct: number;
  passesGround: boolean;
  warnings: string[];
}

/** Расчёт давления под аутригером (выносной опорой) крана и подбор инвентарной подкладки под грунт. */
export function calculateCraneOutriggerSupport(args: {
  outriggerLoadTons: number;
  groundBearingKPa: number;
  padLengthM: number;
  padWidthM: number;
  safetyFactor?: number;
}): CraneOutriggerSupportResult {
  positive(args.outriggerLoadTons, 'Максимальная реакция на аутригер, т');
  positive(args.groundBearingKPa, 'Расчётное сопротивление грунта R_гр, кПа');
  positive(args.padLengthM, 'Длина инвентарной подкладки, м');
  positive(args.padWidthM, 'Ширина инвентарной подкладки, м');
  const kSafety = args.safetyFactor ?? 1.2;
  if (!Number.isFinite(kSafety) || kSafety < 1) throw new RangeError('Коэффициент надёжности должен быть ≥ 1.0.');

  const loadKN = args.outriggerLoadTons * GRAVITY * kSafety;
  const padAreaRequiredM2 = loadKN / args.groundBearingKPa;
  const minSquarePadSideM = Math.sqrt(padAreaRequiredM2);
  const actualPadAreaM2 = args.padLengthM * args.padWidthM;
  const actualGroundPressureKPa = loadKN / actualPadAreaM2;
  const groundUtilizationPct = (actualGroundPressureKPa / args.groundBearingKPa) * 100;
  const passesGround = groundUtilizationPct <= 100;

  const warnings: string[] = [];
  if (!passesGround) {
    warnings.push(`ПРЕВЫШЕНИЕ: давление ${actualGroundPressureKPa.toFixed(0)} кПа > ${args.groundBearingKPa} кПа. Увеличьте площадь подкладки минимум до ${padAreaRequiredM2.toFixed(2)} м² (квадрат ${minSquarePadSideM.toFixed(2)}×${minSquarePadSideM.toFixed(2)} м) или примените плиту ПАГ.`);
  }
  warnings.push('Устанавливайте аутригер строго на плотное основание / шпальную клетку вне призмы обрушения откоса котлована (ППРк).');

  return {
    padAreaRequiredM2,
    minSquarePadSideM,
    actualPadAreaM2,
    actualGroundPressureKPa,
    groundUtilizationPct,
    passesGround,
    warnings,
  };
}
