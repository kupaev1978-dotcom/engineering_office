# Базовая модель данных (проект 0.1)

## Идентификаторы и общие поля
Все сущности используют UUID v4, ISO-8601 UTC timestamps (`createdAt`, `updatedAt`) и `schemaVersion` при необходимости. Удаление в локальной базе по умолчанию логическое, пока не определена политика очистки.

## Основные сущности

### Project
`id, code?, name, description?, status, defaultUnitSystem, createdAt, updatedAt`

### ConstructionObject
`id, projectId, name, address, description, status, createdAt, updatedAt`

### Building
`id, projectId, objectId, name, purpose, createdAt, updatedAt`

### Level
`id, projectId, buildingId, name, elevationMm?, order, createdAt, updatedAt`

### ConstructionElement
`id, projectId, buildingId?, levelId?, code, name, elementType, source, revision, createdAt, updatedAt`

### CalculationRecord
`id, projectId, elementId?, moduleId, calculationType, inputSnapshot, resultSnapshot, engineVersion, normativeSnapshot, warnings[], status, createdAt`

### NormativeDocument
`id, designation, title, documentType, jurisdiction, edition, effectiveFrom?, effectiveTo?, status, sourceUri?, verificationStatus, verifiedAt?`

### NormativeProfile
`id, name, jurisdiction, documentIds[], coefficientSetVersion, createdAt, updatedAt`

### Material
`id, name, category, properties, normativeRefs[], source, verifiedAt?, revision`

### Attachment
`id, projectId, ownerType, ownerId, filename, mimeType, sizeBytes, checksum, storageKey, createdAt`

## Важные инварианты
- Нельзя хранить длины/площади/объёмы без явной единицы.
- Все расчётные входы нормализуются в базовые единицы до передачи в расчётное ядро.
- Исходные данные расчёта неизменяемы после сохранения; исправление создаёт новую ревизию.
- Нормативный снимок фиксирует редакцию и изменения, использованные расчётом.
- `projectId` обязателен для всех пользовательских инженерных данных.


## Реализация итерации 0.3
- Иерархия проекта: `Project → ConstructionObject → Building → Level`; `ConstructionElement` принадлежит проекту и может ссылаться на здание и уровень.
- Идентификаторы создаются через `crypto.randomUUID()`. Время создания и изменения хранится в ISO-8601 UTC.
- Шифры проектов уникальны без учёта регистра, если указаны; названия объектов уникальны в рамках проекта, зданий — в рамках объекта, уровней — в рамках здания; коды элементов уникальны в рамках проекта.
- Перемещение родительской сущности с существующими дочерними связями ограничено, чтобы не создавать несогласованную иерархию.
- До итерации 0.5 `ProjectRegistry` существует только в памяти приложения; доменные операции изолированы от React и готовы к подключению репозитория.


## Единицы измерения (0.4)
- Каталог единиц находится в `src/core/units/model.ts`; единица определяется идентификатором и размерностью.
- Канонические единицы: длина — м; площадь — м²; объём — м³; масса — кг; сила — Н; давление/напряжение — Па; плотность — кг/м³; время — с; угол — рад.
- Поля модели обязаны указывать единицу в имени или контракте (например, `elevationMm`). В следующих расчётных контрактах следует хранить исходное значение вместе с `unitId`, а в снимке расчёта фиксировать нормализованное значение и версию/идентификатор каталога.
- `Project.defaultUnitSystem` пока остаётся общим признаком `metric`; индивидуальные единицы отображения не сохраняются до реализации настроек/хранилища.


## Физическое хранение (0.5)
- Таблицы IndexedDB: `projects`, `objects`, `buildings`, `levels`, `elements`, `metadata`. Первичный ключ сущностей — `id`; индексы соответствуют родительским ссылкам и часто используемым полям.
- Версия схемы Dexie — 2. Таблица `metadata` хранит служебные значения с ключом и временем изменения.
- Резервная копия сериализует `ProjectRegistry` в `data/registry.json`; `manifest.json` фиксирует формат, версию формата, версию приложения, версию схемы, время создания и SHA-256 содержимого.

## Calculation tasks and normative references (schema v3)
- `CalculationTask` is linked to a project and optionally an object, building and construction element. It stores workspace, module identifier, engine identifier/version, input values, status and current snapshot.
- `CalculationRevision` stores an immutable copy of each accepted calculation snapshot. Revisions are numbered per task.
- `CalculationSnapshot` captures schema version, timestamp, engine/version, SHA-256 hash of inputs, inputs, results, warnings/errors, a frozen normative profile and the exact document identifiers/designations/editions used.
- `NormDocument` records SP/GOST/other designation, title, edition, validity interval, verification state and source. New user-entered records are always `unverified` until checked against an official source.
- `NormativeProfile` groups document IDs for a jurisdiction and engineering method. The profile is copied into the snapshot, so later edits do not rewrite historical calculations.


## Нагрузочная модель (итерация 2.1)

- `LoadCase` — загружение в пределах одного проекта: тип воздействия, описание, ссылка на нормативный документ/пункт, даты и номер ревизии.
- `LoadAction` — отдельное воздействие, связанное с загружением и, опционально, с конструктивным элементом того же проекта.
- Форма воздействия задаёт размерность: `point` → kN, `line` → kN/m, `area` → kN/m2. Несоответствие формы и единицы отклоняется валидатором.
- Направление хранится как глобальная ось X/Y/Z и отдельный знак +1/−1; значение сохраняется положительным, знак не теряется в текстовом поле.
- `LoadCaseRevision` и `LoadActionRevision` сохраняют неизменяемые снимки при создании/сохранении.
- IndexedDB schema v9 добавляет `loadCases`, `loadActions`, `loadCaseRevisions`, `loadActionRevisions`. ZIP-архив содержит эти таблицы и проверяет целостность ссылок при восстановлении.
