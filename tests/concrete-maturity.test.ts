import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { database } from '../src/infrastructure/database/database';
import { createBackup, readBackup } from '../src/infrastructure/backup/backupService';
import type { ProjectRegistry } from '../src/core/projects/model';
import {
  evaluateConcreteMaturity,
  validateConcretePourLog,
  type ConcretePourLog,
} from '../src/core/pto/concreteMaturity';

const stamp = '2026-12-10T00:00:00.000Z';
const registry: ProjectRegistry = {
  projects: [{ id: 'p-1', code: 'S-01', name: 'Корпус 1', description: '', status: 'active', defaultUnitSystem: 'metric', createdAt: stamp, updatedAt: stamp }],
  objects: [],
  buildings: [],
  levels: [],
  elements: [],
};

afterEach(async () => { await database.delete({ disableAutoOpen: false }); });

describe('concrete maturity curing journal and backup v14', () => {
  it('computes Nurse-Saul maturity and flags sub-zero frost risk before critical strength', () => {
    const warmLog: ConcretePourLog = {
      id: 'pour-warm',
      projectId: 'p-1',
      elementId: null,
      structureName: 'Плита 1 этажа',
      pourDate: '2026-12-01',
      concreteClass: 'B25',
      volumeM3: 24,
      targetStrengthPercent: 70,
      datumTempC: -10,
      readings: [
        { id: 'r1', hoursFromPour: 0, tempC: 20, note: 'Укладка' },
        { id: 'r2', hoursFromPour: 168, tempC: 20, note: '7 суток' },
      ],
      note: '',
      createdAt: stamp,
      updatedAt: stamp,
      revision: 1,
    };
    expect(validateConcretePourLog(warmLog).valid).toBe(true);
    const evalWarm = evaluateConcreteMaturity(warmLog);
    // 168 h * (20 - (-10)) = 5040 deg*h -> ~75.9% >= 70% target
    expect(evalWarm.maturityDegHours).toBeCloseTo(5040, 4);
    expect(evalWarm.estimatedPercentR28).toBeGreaterThan(70);
    expect(evalWarm.targetReached).toBe(true);
    expect(evalWarm.frostRiskBeforeCritical).toBe(false);

    const frostLog: ConcretePourLog = {
      ...warmLog,
      id: 'pour-frost',
      readings: [
        { id: 'f1', hoursFromPour: 0, tempC: 8, note: '' },
        { id: 'f2', hoursFromPour: 12, tempC: -3, note: 'Отказ прогрева' },
      ],
    };
    const evalFrost = evaluateConcreteMaturity(frostLog);
    expect(evalFrost.frostRiskBeforeCritical).toBe(true);
    expect(evalFrost.warnings.some(w => w.includes('ЗАМОРАЖИВАНИЯ'))).toBe(true);
  });

  it('persists and restores concretePourLogs in ZIP backup v14', async () => {
    const log: ConcretePourLog = {
      id: 'pour-1',
      projectId: 'p-1',
      elementId: null,
      structureName: 'Колонны К-1..К-8',
      pourDate: '2026-12-10',
      concreteClass: 'B30',
      volumeM3: 14.5,
      targetStrengthPercent: 75,
      datumTempC: -10,
      readings: [{ id: 'r1', hoursFromPour: 0, tempC: 18, note: '' }],
      note: 'ПНСВ',
      createdAt: stamp,
      updatedAt: stamp,
      revision: 1,
    };
    await database.concretePourLogs.put(log);
    const blob = await createBackup(registry);
    const restored = await readBackup(blob);
    expect(restored.concretePourLogs).toHaveLength(1);
    expect(restored.concretePourLogs[0].structureName).toBe('Колонны К-1..К-8');
  });
});
