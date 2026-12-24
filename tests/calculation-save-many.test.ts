import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createFieldCalculationRecord } from '../src/core/field/calculationSnapshot';
import { calculationRepository } from '../src/infrastructure/database/calculationRepository';
import { database } from '../src/infrastructure/database/database';

afterEach(async () => { await database.delete({ disableAutoOpen: false }); });

describe('calculationRepository.saveMany', () => {
  it('saves several calculations with their revisions in one call', async () => {
    const records = await Promise.all([1, 2, 3].map(i => createFieldCalculationRecord({
      projectId: 'p1',
      elementId: 'el1',
      moduleId: 'designer-batch-test',
      title: `Проверка ${i}`,
      inputs: [],
      results: [{ key: 'passes', label: 'Проверка пройдена', value: true }],
      steps: [],
      workspace: 'constructor',
    })));

    await calculationRepository.saveMany(records);
    const list = await calculationRepository.list();
    expect(list).toHaveLength(3);
    for (const record of records) {
      const revisions = await calculationRepository.revisions(record.task.id);
      expect(revisions).toHaveLength(1);
    }

    await calculationRepository.remove(records[0].task.id);
    expect(await calculationRepository.list()).toHaveLength(2);
  });
});
