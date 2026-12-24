import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  CLOUD_SYNC_FORMAT,
  CLOUD_SYNC_SNAPSHOT_FORMAT,
  CLOUD_SYNC_VERSION,
  buildCloudSyncUrl,
  buildSyncProtocolDescription,
  computeSyncSnapshotHash,
  countSyncSnapshotRecords,
  emptySyncCollections,
  mergeSyncSnapshots,
  normalizeCloudSyncEnvelope,
  normalizeSyncSnapshot,
  type ProjectSyncSnapshot,
  type SyncCollectionKey,
  type SyncCollections,
  type SyncRecord,
} from '../src/core/pto/cloudSync';
import type { TeamMember, TeamRole } from '../src/core/pto/teamAccess';
import type { ExecutiveActRecord } from '../src/core/pto/acts';
import { database } from '../src/infrastructure/database/database';
import { applySyncMerge, collectProjectSyncSnapshot } from '../src/infrastructure/sync/cloudSyncService';

const TS = '2026-03-15T10:00:00.000Z';

function member(id: string, name: string, role: TeamRole, createdAt: string): TeamMember {
  return { id, name, role, position: '', organization: '', contact: '', note: '', active: true, createdAt };
}

function collections(over: Partial<Record<SyncCollectionKey, SyncRecord[]>>): SyncCollections {
  return { ...emptySyncCollections(), ...over } as unknown as SyncCollections;
}

function makeSnapshot(over: Partial<ProjectSyncSnapshot> = {}): ProjectSyncSnapshot {
  return {
    projectId: 'p1',
    projectCode: 'УЧ-01',
    projectName: 'Учебный объект',
    exportedAt: TS,
    schemaVersion: 23,
    project: null,
    collections: emptySyncCollections(),
    team: null,
    ...over,
  };
}

describe('cloud sync merge', () => {
  it('merges records by revision and updatedAt, keeping newer versions on both sides', () => {
    const local = makeSnapshot({
      collections: collections({
        acts: [{ id: 'a1', revision: 2, updatedAt: '2026-03-02T00:00:00.000Z', workDescription: 'локальная редакция' }],
        workItems: [{ id: 'w1', revision: 1, updatedAt: '2026-03-01T00:00:00.000Z', name: 'Бетонирование' }],
        participants: [{ projectId: 'p1', revision: 1, updatedAt: '2026-03-01T00:00:00.000Z', contractorOrg: 'Подрядчик' }],
      }),
      team: {
        teamName: 'Команда объекта',
        syncRoom: 'УЧ-01',
        members: [member('m1', 'Иванов И.И.', 'ptoEngineer', '2026-03-01T00:00:00.000Z')],
      },
    });
    const remote = makeSnapshot({
      collections: collections({
        acts: [
          { id: 'a1', revision: 1, updatedAt: '2026-03-01T00:00:00.000Z', workDescription: 'старая облачная' },
          { id: 'a2', revision: 1, updatedAt: '2026-03-05T00:00:00.000Z', workDescription: 'новый облачный' },
        ],
        workItems: [{ id: 'w1', revision: 2, updatedAt: '2026-03-06T00:00:00.000Z', name: 'Бетонирование плиты' }],
        participants: [{ projectId: 'p1', revision: 1, updatedAt: '2026-03-01T00:00:00.000Z', contractorOrg: 'Подрядчик' }],
      }),
      team: {
        teamName: 'Команда объекта',
        syncRoom: 'УЧ-01',
        members: [
          member('m1', 'Иванов И.И. (обновлён)', 'ptoEngineer', '2026-03-04T00:00:00.000Z'),
          member('m2', 'Петров П.П.', 'foreman', '2026-03-04T00:00:00.000Z'),
        ],
      },
    });
    const result = mergeSyncSnapshots(local, remote);
    const mergedActs = result.merged.collections.acts as unknown as SyncRecord[];
    expect(mergedActs).toHaveLength(2);
    expect(mergedActs.find(act => act.id === 'a1')?.workDescription).toBe('локальная редакция');
    expect(mergedActs.find(act => act.id === 'a2')?.workDescription).toBe('новый облачный');

    const mergedWork = result.merged.collections.workItems as unknown as SyncRecord[];
    expect(mergedWork).toHaveLength(1);
    expect(mergedWork[0].name).toBe('Бетонирование плиты');
    expect(mergedWork[0].revision).toBe(2);

    const mergedParticipants = result.merged.collections.participants as unknown as SyncRecord[];
    expect(mergedParticipants).toHaveLength(1);
    expect(mergedParticipants[0].contractorOrg).toBe('Подрядчик');

    expect(result.stats.added).toBe(2);
    expect(result.stats.updated).toBe(2);
    expect(result.stats.conflicts).toBe(3);
    expect(result.stats.keptLocal).toBe(0);
    expect(result.stats.skipped).toBe(0);
    expect(result.stats.mergedTotal).toBe(6);

    const changedActs = result.changed.acts ?? [];
    expect(changedActs.map(row => row.id)).toEqual(['a2']);
    expect((result.changed.workItems ?? []).map(row => row.id)).toEqual(['w1']);
    expect(result.changed.participants).toBeUndefined();

    expect(result.changedTeam.map(row => row.id)).toEqual(['m1', 'm2']);
    expect(result.changedTeam[0].name).toBe('Иванов И.И. (обновлён)');
    expect(result.merged.team?.members.map(row => row.id).sort()).toEqual(['m1', 'm2']);
  });

  it('keeps local-only records and counts them for upload', () => {
    const local = makeSnapshot({
      collections: collections({
        notices: [{ id: 'n1', revision: 1, updatedAt: TS, kind: 'commencement' }],
        testReports: [{ id: 't1', revision: 1, updatedAt: TS }],
      }),
    });
    const remote = makeSnapshot({
      collections: collections({
        testReports: [{ id: 't1', revision: 1, updatedAt: TS }],
      }),
    });
    const result = mergeSyncSnapshots(local, remote);
    expect(result.stats.keptLocal).toBe(1);
    expect(result.stats.added).toBe(0);
    expect(result.stats.updated).toBe(0);
    expect(result.stats.conflicts).toBe(0);
    expect((result.merged.collections.notices as unknown as SyncRecord[]).map(row => row.id)).toEqual(['n1']);
    expect(result.changed.notices).toBeUndefined();
  });

  it('skips malformed records and same-time differences pick local version', () => {
    const local = makeSnapshot({
      collections: collections({
        weldingLogs: [
          { id: 'w1', revision: 1, updatedAt: TS, note: 'локальная' },
          { revision: 1, updatedAt: TS },
        ],
      }),
    });
    const remote = makeSnapshot({
      collections: collections({
        weldingLogs: [{ id: 'w1', revision: 1, updatedAt: TS, note: 'облачная' }],
      }),
    });
    const result = mergeSyncSnapshots(local, remote);
    expect(result.stats.conflicts).toBe(1);
    expect(result.stats.updated).toBe(0);
    expect(result.stats.skipped).toBe(1);
    const merged = result.merged.collections.weldingLogs as unknown as SyncRecord[];
    expect(merged[0].note).toBe('локальная');
  });

  it('validates snapshots and envelopes', () => {
    expect(() => normalizeSyncSnapshot(null)).toThrow(/не распознан/);
    expect(() => normalizeSyncSnapshot({ projectId: 'p1' })).toThrow(/не содержит данных/);
    expect(() => normalizeSyncSnapshot(makeSnapshot(), 'p2')).toThrow(/другому проекту/);
    const normalized = normalizeSyncSnapshot({
      projectId: 'p1',
      collections: { acts: [{ id: 'a1', revision: 1 }, 'bad', null], unknown: [] },
    });
    expect(normalized.collections.acts).toHaveLength(1);
    expect(normalized.collections.workItems).toEqual([]);

    const envelope = {
      format: CLOUD_SYNC_FORMAT,
      version: CLOUD_SYNC_VERSION,
      room: 'УЧ-01',
      revision: 4,
      baseRevision: 3,
      deviceName: 'iPhone прораба',
      updatedAt: TS,
      snapshotHash: '',
      snapshot: makeSnapshot(),
    };
    const parsed = normalizeCloudSyncEnvelope(envelope, 'p1');
    expect(parsed.revision).toBe(4);
    expect(parsed.baseRevision).toBe(3);
    expect(parsed.deviceName).toBe('iPhone прораба');
    expect(() => normalizeCloudSyncEnvelope({ ...envelope, version: 99 })).toThrow(/не поддерживается/);
    expect(() => normalizeCloudSyncEnvelope({ ...envelope, format: 'other' })).toThrow(/не распознан/);
  });

  it('builds secure sync urls and protocol description', () => {
    expect(buildCloudSyncUrl('https://sync.example.ru/api/eo-sync', 'УЧ-01', 'p 1')).toBe(
      'https://sync.example.ru/api/eo-sync?room=%D0%A3%D0%A7-01&project=p+1',
    );
    expect(() => buildCloudSyncUrl('', 'r', 'p')).toThrow(/Укажите адрес/);
    expect(() => buildCloudSyncUrl('http://sync.example.ru', 'r', 'p')).toThrow(/https/);
    expect(() => buildCloudSyncUrl('not-a-url', 'r', 'p')).toThrow(/указан неверно/);

    const protocol = buildSyncProtocolDescription();
    expect(protocol).toContain('GET');
    expect(protocol).toContain('PUT');
    expect(protocol).toContain('Authorization: Bearer');
    expect(protocol).toContain('baseRevision');
    expect(protocol).toContain('room');
    expect(protocol).toContain('snapshotHash');
  });

  it('computes stable snapshot hash regardless of key order', async () => {
    const first = makeSnapshot({
      collections: collections({
        acts: [{ id: 'a1', revision: 1, updatedAt: TS }],
      }),
    });
    const reordered = makeSnapshot({
      collections: collections({
        acts: [{ updatedAt: TS, revision: 1, id: 'a1' }],
      }),
    });
    const hashA = await computeSyncSnapshotHash(first);
    const hashB = await computeSyncSnapshotHash(reordered);
    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
    expect(hashA).toBe(hashB);
    expect(countSyncSnapshotRecords(first)).toBe(1);
  });

  it('exports snapshot format constants for file transfer', () => {
    expect(CLOUD_SYNC_SNAPSHOT_FORMAT).toBe('engineering-office-pro-sync-snapshot');
  });
});

describe('cloud sync service', () => {
  it('collects a project snapshot and applies remote records to the database', async () => {
    const projectId = 'sync-test-project';
    await database.projects.put({
      id: projectId,
      code: 'УЧ-99',
      name: 'Тестовый объект',
      description: '',
      status: 'active',
      defaultUnitSystem: 'metric',
      createdAt: TS,
      updatedAt: TS,
    });
    await database.executiveActs.put({
      id: 'act-local',
      projectId,
      templateId: 'aosr-344',
      actNumber: '1',
      actDate: '2026-03-01',
      revision: 1,
      updatedAt: '2026-03-01T00:00:00.000Z',
      createdAt: '2026-03-01T00:00:00.000Z',
    } as unknown as ExecutiveActRecord);

    try {
      const local = await collectProjectSyncSnapshot(projectId);
      expect(local.projectName).toBe('Тестовый объект');
      expect(local.projectCode).toBe('УЧ-99');
      expect(local.collections.acts.map(act => act.id)).toEqual(['act-local']);

      const remote = makeSnapshot({
        projectId,
        projectName: 'Тестовый объект',
        collections: collections({
          acts: [
            { id: 'act-local', projectId, revision: 3, updatedAt: '2026-03-05T00:00:00.000Z', actNumber: '2' },
            { id: 'act-remote', projectId, revision: 1, updatedAt: '2026-03-05T00:00:00.000Z', actNumber: '3' },
          ],
        }),
      });
      const merge = mergeSyncSnapshots(local, remote);
      await applySyncMerge(projectId, merge);

      const stored = await database.executiveActs.where('projectId').equals(projectId).toArray();
      expect(stored.map(act => act.id).sort()).toEqual(['act-local', 'act-remote']);
      expect(stored.find(act => act.id === 'act-local')?.revision).toBe(3);
      expect(stored.find(act => act.id === 'act-local')?.actNumber).toBe('2');
    } finally {
      await database.executiveActs.where('projectId').equals(projectId).delete();
      await database.projects.delete(projectId);
    }
  });
});
