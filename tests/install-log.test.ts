import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import type { GeodeticMeasurement } from '../src/core/pto/geodeticSurvey';
import type { ProjectParticipantsTemplate } from '../src/core/pto/acts';
import {
  buildInstallLogDocx,
  buildInstallLogPrintHtml,
  createInstallLogEntry,
  evaluateInstallLogEntry,
  nextInstallLogNumber,
  sortInstallLogEntries,
  summarizeInstallLog,
  validateInstallLogEntry,
  type InstallLogEntry,
} from '../src/core/pto/installLog';
import { createBackup, readBackup } from '../src/infrastructure/backup/backupService';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';
import { database } from '../src/infrastructure/database/database';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';

const ts = '2026-12-20T00:00:00.000Z';

const elements = [{ id: 'el1', code: 'ПК 60.15-4', name: 'Плита перекрытия' }];

const participants: ProjectParticipantsTemplate = {
  projectId: 'pr1',
  objectFullName: 'ЖК Север, корпус 1',
  developerOrg: 'ООО Заказчик',
  contractorOrg: 'ООО Подрядчик',
  subcontractorOrg: '',
  designerOrg: '',
  repDeveloper: 'Иванов И.И.',
  repDeveloperBasis: 'приказ № 1',
  repContractor: 'Петров П.П.',
  repContractorBasis: 'приказ № 2',
  repContractorQuality: 'Сидоров С.С.',
  repContractorQualityBasis: 'приказ № 3',
  repDesigner: '',
  repDesignerBasis: '',
  repSubcontractor: '',
  repSubcontractorBasis: '',
  updatedAt: ts,
  revision: 1,
};

function entry(partial: Partial<InstallLogEntry> = {}): InstallLogEntry {
  return {
    ...createInstallLogEntry({
      projectId: 'pr1',
      projectName: 'ЖК Север',
      objectName: 'Корпус 1',
      elements,
      participants,
      kind: 'slab',
      number: '1',
      today: '2026-12-20',
    }),
    tempFixChecked: true,
    geodeticChecked: true,
    geodeticRef: 'Схема № 12 от 2026-12-20',
    revision: 1,
    ...partial,
  };
}

function geo(partial: Partial<GeodeticMeasurement>): GeodeticMeasurement {
  return {
    id: 'g1', projectId: 'pr1', elementId: 'el1', axisLabel: 'Ось Б/2',
    designXM: 10, designYM: 20, dxMm: 0, dyMm: 0, dhMm: 0,
    allowedPlanMm: 10, allowedElevMm: 10, measuredDate: '2026-12-20', note: '',
    createdAt: ts, updatedAt: ts, revision: 1,
    ...partial,
  };
}

afterEach(async () => { await database.delete({ disableAutoOpen: false }); });

describe('журнал монтажных работ', () => {
  it('оценивает отметки, допуски СП 70 и усилие в ветви стропа', () => {
    const ok = entry({
      designElevationM: 6.3,
      actualElevationM: 6.305,
      allowedElevationMm: 10,
      planDeviationMm: 4,
      allowedPlanMm: 10,
      elementMassT: 2.5,
      slingBranches: 2,
      slingAngleDeg: 30,
      slingSafeLoadT: 2,
    });
    const evOk = evaluateInstallLogEntry({ entry: ok });
    expect(evOk.elevationDeviationMm).toBe(5);
    expect(evOk.slingBranchLoadT).toBeCloseTo(2.5 / (2 * Math.cos(Math.PI / 6)), 6);
    expect(evOk.verdict).toBe('pass');
    expect(evOk.headline).toContain('Δh = +5 мм');
    expect(evOk.headline).toContain('план 4 мм');
    expect(evOk.warnings.join(' ')).not.toContain('превышает');

    const failElev = entry({
      designElevationM: 6.3,
      actualElevationM: 6.32,
      allowedElevationMm: 10,
      planDeviationMm: 4,
      allowedPlanMm: 10,
    });
    const evFail = evaluateInstallLogEntry({ entry: failElev });
    expect(evFail.elevationDeviationMm).toBe(20);
    expect(evFail.verdict).toBe('fail');
    expect(evFail.warnings.join(' ')).toContain('превышает допуск');

    const overload = entry({
      elementMassT: 5,
      slingBranches: 2,
      slingAngleDeg: 30,
      slingSafeLoadT: 2,
      designElevationM: 6.3,
      actualElevationM: 6.305,
      allowedElevationMm: 10,
    });
    const evOverload = evaluateInstallLogEntry({ entry: overload });
    expect(evOverload.slingPasses).toBe(false);
    expect(evOverload.verdict).toBe('fail');
    expect(evOverload.warnings.join(' ')).toContain('Нагрузка на ветвь стропа');

    const steep = entry({
      elementMassT: 2.5,
      slingBranches: 2,
      slingAngleDeg: 60,
      slingSafeLoadT: 5,
      designElevationM: 6.3,
      actualElevationM: 6.305,
    });
    expect(evaluateInstallLogEntry({ entry: steep }).warnings.join(' ')).toContain('45°');

    const panelFail = entry({
      kind: 'panel',
      verticalDeviationMm: 14,
      allowedVerticalMm: 10,
      designElevationM: 3,
      actualElevationM: 3,
    });
    expect(evaluateInstallLogEntry({ entry: panelFail }).verdict).toBe('fail');

    const noMeasurements = entry({ designElevationM: null, actualElevationM: null, planDeviationMm: null });
    const evInfo = evaluateInstallLogEntry({ entry: noMeasurements });
    expect(evInfo.verdict).toBe('info');
    expect(evInfo.headline).toContain('Замеры отметок и допусков не внесены');
  });

  it('учитывает временное закрепление и геодезический контроль по элементу', () => {
    const noGeoCheck = entry({ geodeticChecked: false, tempFixChecked: false });
    const evNoGeo = evaluateInstallLogEntry({ entry: noGeoCheck });
    expect(evNoGeo.warnings.join(' ')).toContain('Временное закрепление');
    expect(evNoGeo.warnings.join(' ')).toContain('Геодезический контроль не отмечен');

    const points: GeodeticMeasurement[] = [
      geo({ id: 'g1', dxMm: 4, dyMm: 3, dhMm: 5 }),
      geo({ id: 'g2', dxMm: 2, dyMm: 0, dhMm: 25 }),
    ];
    const checked = entry({
      designElevationM: 6.3,
      actualElevationM: 6.305,
      geodeticChecked: false,
    });
    const evGeo = evaluateInstallLogEntry({ entry: checked, geodeticPoints: points });
    expect(evGeo.linkedGeodeticCount).toBe(2);
    expect(evGeo.linkedGeodeticFailing).toBe(1);
    expect(evGeo.verdict).toBe('fail');
    expect(evGeo.warnings.join(' ')).toContain('не проходят геодезические замеры');

    const onlyPassing = evaluateInstallLogEntry({ entry: checked, geodeticPoints: [points[0]] });
    expect(onlyPassing.linkedGeodeticCount).toBe(1);
    expect(onlyPassing.linkedGeodeticFailing).toBe(0);
    expect(onlyPassing.verdict).toBe('pass');
  });

  it('проверяет обязательные поля и нумерацию записей', () => {
    const base = entry();
    expect(validateInstallLogEntry(base).valid).toBe(true);
    expect(validateInstallLogEntry({ ...base, logNumber: ' ' }).errors.join(' ')).toContain('номер записи');
    expect(validateInstallLogEntry({ ...base, elementMark: '' }).errors.join(' ')).toContain('марку');
    expect(validateInstallLogEntry({ ...base, installDate: 'не дата' }).errors.join(' ')).toContain('дату монтажа');
    expect(validateInstallLogEntry({ ...base, slingBranches: 0 }).errors.join(' ')).toContain('ветвей');
    expect(validateInstallLogEntry({ ...base, slingAngleDeg: 90 }).errors.join(' ')).toContain('Угол');
    expect(validateInstallLogEntry({ ...base, elementMassT: 0 }).errors.join(' ')).toContain('Масса');
    expect(validateInstallLogEntry({ ...base, allowedElevationMm: 0 }).errors.join(' ')).toContain('Допуск по отметке');

    expect(nextInstallLogNumber([base, { ...base, logNumber: '4' }, { ...base, logNumber: '2' }])).toBe('5');

    const sorted = sortInstallLogEntries([
      entry({ id: 'b', logNumber: '2', installDate: '2026-12-22' }),
      entry({ id: 'a', logNumber: '1', installDate: '2026-12-20' }),
      entry({ id: 'c', logNumber: '10', installDate: '2026-12-20' }),
    ]);
    expect(sorted.map(e => e.id)).toEqual(['a', 'c', 'b']);
  });

  it('сводит итоги и выгружает журнал в Word и печать A4 (альбомная)', async () => {
    const ok = entry({
      id: 'e1', logNumber: '1', installDate: '2026-12-20',
      elementMark: 'ПК 60.15-4', locationAxis: 'Ось Б/2, отм. +3,300',
      designElevationM: 3.3, actualElevationM: 3.305, allowedElevationMm: 10,
      planDeviationMm: 3, allowedPlanMm: 10,
      elementMassT: 2.5, slingBranches: 2, slingAngleDeg: 30, slingSafeLoadT: 2,
    });
    const bad = entry({
      id: 'e2', logNumber: '2', installDate: '2026-12-21', kind: 'panel',
      elementMark: 'ПС-3', locationAxis: 'Ось В/1',
      designElevationM: 6.3, actualElevationM: 6.325, allowedElevationMm: 10,
      verticalDeviationMm: 12, allowedVerticalMm: 10,
      geodeticChecked: false,
    });
    const summary = summarizeInstallLog([ok, bad]);
    expect(summary.total).toBe(2);
    expect(summary.passed).toBe(1);
    expect(summary.failed).toBe(1);
    expect(summary.info).toBe(0);
    expect(summary.byKind.slab).toBe(1);
    expect(summary.byKind.panel).toBe(1);
    expect(summary.withoutGeodetic).toBe(1);

    const docx = readZip(new Uint8Array(await buildInstallLogDocx({
      projectName: 'ЖК Север',
      objectName: 'Корпус 1',
      entries: sortInstallLogEntries([bad, ok]),
      participants,
    }).arrayBuffer()));
    const docXml = utf8.decode(docx.get('word/document.xml')!);
    expect(docXml).toContain('ЖУРНАЛ МОНТАЖНЫХ РАБОТ');
    expect(docXml).toContain('СП 70.13330.2012');
    expect(docXml).toContain('ПК 60.15-4');
    expect(docXml).toContain('ПС-3');
    expect(docXml).toContain('Ось Б/2, отм. +3,300');
    expect(docXml).toContain('Временное закрепление');
    expect(docXml).toContain('Не проходит');

    const html = buildInstallLogPrintHtml({
      projectName: 'ЖК Север',
      objectName: 'Корпус 1',
      entries: [ok, bad],
      participants,
      dateLabel: '20.12.2026',
    });
    expect(html).toContain('ЖУРНАЛ МОНТАЖНЫХ РАБОТ');
    expect(html).toContain('Печать / Сохранить в PDF');
    expect(html).toContain('size: A4 landscape');
    expect(html).toContain('ПК 60.15-4');
    expect(html).toContain('превышает допуск');
    expect(html).toContain('Сидоров С.С.');
  });

  it('сохраняет записи в IndexedDB и включает их в резервную копию', async () => {
    const registry = {
      projects: [{
        id: 'pr1', code: 'УЧ-01', name: 'ЖК Север', description: '', status: 'active' as const,
        defaultUnitSystem: 'metric' as const, createdAt: ts, updatedAt: ts,
      }],
      objects: [], buildings: [], levels: [], elements: [],
    };
    const rec: InstallLogEntry = {
      ...entry({
        id: 'il-1', logNumber: '3', installDate: '2026-12-20', elementId: null,
        designElevationM: 3.3, actualElevationM: 3.305, allowedElevationMm: 10,
      }),
      revision: 1, createdAt: ts, updatedAt: ts,
    };
    await ptoRepository.saveInstallLog(rec);
    const listed = await ptoRepository.listInstallLogs('pr1');
    expect(listed).toHaveLength(1);
    expect(listed[0].logNumber).toBe('3');

    const restored = await readBackup(await createBackup(registry));
    expect(restored.installLogs).toHaveLength(1);
    expect(restored.installLogs[0].id).toBe('il-1');
    expect(restored.installLogs[0].elementMark).toBe('ПК 60.15-4');

    await ptoRepository.deleteInstallLog('il-1');
    expect(await ptoRepository.listInstallLogs('pr1')).toHaveLength(0);
  });
});
