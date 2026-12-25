import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProjectRegistry } from '../src/core/projects/model';
import { PLATFORM_VERSION } from '../src/core/identity';
import {
  SELF_CHECK_STEP_META,
  buildSelfCheckReport,
  buildSelfCheckReportFileName,
  buildSelfCheckReportHtml,
  selfCheckStatusLabel,
  type SelfCheckStepResult,
} from '../src/core/selfCheck/selfCheck';
import { database } from '../src/infrastructure/database/database';
import { projectRepository } from '../src/infrastructure/database/projectRepository';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';
import { runSelfCheck } from '../src/infrastructure/selfCheck/selfCheckService';

function step(overrides: Partial<SelfCheckStepResult> & { id: SelfCheckStepResult['id'] }): SelfCheckStepResult {
  return {
    order: 1,
    title: 'Шаг',
    status: 'passed',
    detail: 'Выполнено',
    durationMs: 12,
    ...overrides,
  };
}

function windowStub() {
  const store = new Map<string, string>();
  const events: string[] = [];
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() { return store.size; },
  };
  class CustomEventStub {
    public readonly detail: unknown;
    constructor(public readonly type: string, init?: { detail?: unknown }) {
      this.detail = init?.detail;
    }
  }
  const win = {
    localStorage: storage,
    dispatchEvent: (event: { type: string }) => { events.push(event.type); return true; },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  vi.stubGlobal('window', win);
  vi.stubGlobal('CustomEvent', CustomEventStub);
  return { store, events };
}

const USER_REGISTRY: ProjectRegistry = {
  projects: [{
    id: 'user-p1', code: 'U-01', name: 'Пользовательский объект', description: '', status: 'active',
    defaultUnitSystem: 'metric', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  }],
  objects: [{
    id: 'user-o1', projectId: 'user-p1', name: 'Площадка', address: '', description: '', status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  }],
  buildings: [],
  levels: [],
  elements: [],
};

afterEach(async () => {
  vi.unstubAllGlobals();
  await database.delete({ disableAutoOpen: false });
});

describe('отчёт самопроверки', () => {
  it('считает пройденные, упавшие и пропущенные шаги', () => {
    const report = buildSelfCheckReport({
      startedAt: '2026-06-20T09:00:00.000Z',
      finishedAt: '2026-06-20T09:00:02.500Z',
      kitId: 'izhs-gas-house',
      kitName: 'ИЖС',
      steps: [
        step({ id: 'create-kit', order: 2, status: 'passed' }),
        step({ id: 'act-sign', order: 1, status: 'failed', detail: 'Акт не сохранён' }),
        step({ id: 'export-word', order: 3, status: 'skipped', detail: 'Пропущено: нет акта' }),
      ],
    });
    expect(report.ok).toBe(false);
    expect(report.totalCount).toBe(3);
    expect(report.passedCount).toBe(1);
    expect(report.failedCount).toBe(1);
    expect(report.skippedCount).toBe(1);
    expect(report.durationMs).toBe(2500);
    expect(report.appVersion).toBe(PLATFORM_VERSION);
    expect(report.summaryLabel).toContain('Пройдено 1 из 3');
    expect(report.summaryLabel).toContain('упало 1');
    expect(report.summaryLabel).toContain('пропущено 1');
    expect(report.steps.map(item => item.order)).toEqual([1, 2, 3]);
    expect(selfCheckStatusLabel('passed')).toBe('Пройдено');
    expect(selfCheckStatusLabel('failed')).toBe('Упало');
    expect(selfCheckStatusLabel('skipped')).toBe('Пропущено');
  });

  it('успешен только когда все шаги пройдены', () => {
    const report = buildSelfCheckReport({
      startedAt: '2026-06-20T09:00:00.000Z',
      finishedAt: '2026-06-20T09:00:01.000Z',
      kitId: 'izhs-gas-house',
      kitName: 'ИЖС',
      steps: [step({ id: 'create-kit', order: 1 }), step({ id: 'cleanup', order: 2 })],
    });
    expect(report.ok).toBe(true);
    expect(report.summaryLabel).toBe('Пройдено 2 из 2 шагов');
    expect(report.durationMs).toBe(1000);
  });

  it('формирует автономный HTML-отчёт с экранированием и именем файла', () => {
    const report = buildSelfCheckReport({
      startedAt: '2026-06-20T09:00:00.000Z',
      finishedAt: '2026-06-20T09:00:01.000Z',
      kitId: 'izhs-gas-house',
      kitName: 'ИЖС <тест>',
      steps: [step({ id: 'create-kit', detail: '<script>alert(1)</script> & проверка' })],
    });
    const html = buildSelfCheckReportHtml(report);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('Самопроверка приложения');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; проверка');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('ИЖС &lt;тест&gt;');
    expect(html).toContain('Пройдено');
    const fileName = buildSelfCheckReportFileName(report);
    expect(fileName).toMatch(/^samoproverka-\d{8}T\d{4,6}\.html$/);
  });
});

describe('запуск самопроверки на изолированном демо-проекте', () => {
  it('проходит все сценарии, удаляет демо-данные и сохраняет пользовательские объекты', async () => {
    await projectRepository.replace(USER_REGISTRY);
    await ptoRepository.saveAttachment({
      id: 'user-att-1', projectId: 'user-p1', ownerKind: 'photo', ownerId: 'album',
      fileName: 'user.jpg', mimeType: 'image/jpeg', sizeBytes: 3, sha256: 'h',
      dataBase64: 'AAAA', createdAt: '2026-01-01T00:00:00.000Z',
    });
    const win = windowStub();
    const liveSteps: SelfCheckStepResult[] = [];

    const report = await runSelfCheck({
      kitId: 'izhs-gas-house',
      onStep: item => liveSteps.push(item),
    });

    expect(report.ok).toBe(true);
    expect(report.totalCount).toBe(SELF_CHECK_STEP_META.length);
    expect(report.passedCount).toBe(SELF_CHECK_STEP_META.length);
    expect(report.failedCount).toBe(0);
    expect(report.steps.map(item => item.id)).toEqual(SELF_CHECK_STEP_META.map(item => item.id));
    expect(liveSteps).toHaveLength(SELF_CHECK_STEP_META.length);
    const byId = new Map(report.steps.map(item => [item.id, item] as const));
    expect(byId.get('act-sign')?.detail).toContain('подписан');
    expect(byId.get('export-word')?.detail).toContain('Word');
    expect(byId.get('id-kit')?.detail).toContain('Том ИД собран');
    expect(byId.get('read-only')?.detail).toContain('режим просмотра');
    expect(byId.get('sync-merge')?.detail).toContain('Снимок слит');
    expect(byId.get('cleanup')?.detail).toContain('удалены');

    const registry = await projectRepository.load();
    expect(registry.projects.map(item => item.id)).toEqual(['user-p1']);
    expect(registry.objects.map(item => item.id)).toEqual(['user-o1']);
    expect(await ptoRepository.listWorkItems()).toHaveLength(0);
    expect(await ptoRepository.listActs()).toHaveLength(0);
    expect(await ptoRepository.listAttachments('user-p1')).toHaveLength(1);
    expect(await ptoRepository.listAttachments()).toHaveLength(1);
    expect(Array.from(win.store.keys()).filter(key => key.startsWith('eo-team:'))).toHaveLength(0);

    const html = buildSelfCheckReportHtml(report);
    expect(html).toContain('Проверка пройдена');
    expect(html).toContain('Демо-данные после проверки удалены');
  }, 30_000);
});
