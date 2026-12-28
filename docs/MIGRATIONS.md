# Безопасные миграции

Из корня: `pnpm build`, затем `pnpm db:migrate`. Автоматической schema sync
при старте API нет. Runner читает SQL из `apps/api/migrations` в фиксированном
порядке, проверяет SHA-256 ранее применённых файлов, serializes runners через
advisory lock и выполняет каждую миграцию в отдельной транзакции.
Lock timeout 5s, statement timeout 60s. Ошибка откатывает текущий файл полностью.
Применённые SQL менять нельзя: новые изменения — новый migration file.

001 — expand-only: новые таблицы/индексы/constraints, category seeds,
PostGIS extension и append-only audit/history triggers. Foundation tables/data
не изменяются. Extension может потребовать отдельный привилегированный
migration user; runtime DB account должен иметь только нужные DML-права.
Локальный Compose user имеет права для extension/CREATEDB тестов; это не
образец production ACL.

Индексы соответствуют текущим запросам: session token (unique) и user revoke;
membership by user; property owner/org; listing owner/org; listing history;
audit entity/id; pending moderation (unique); queue claim by available_at;
addresses GiST для будущих геозапросов. Search indexes/partitioning не добавлялись.

Rollback приложения: остановить media worker и вернуть previous API artifact;
оставить новые таблицы/данные, старый Foundation ими не пользуется. Запрещено
автоматически DROP новых таблиц после появления данных. Forward-fix — отдельная
миграция по expand → backfill → switch → contract; backfill отдельно от длинных
locking schema operations. Перед production migrations нужны backup/restore
и review конкретного deployment; этот этап ничего в production не применяет.

Тесты проверяют clean apply, repeatability, checksum mismatch и rollback
неудачной миграции. Integration runner создаёт отдельную local DB и удаляет
только её. `pnpm infra:down` сохраняет volume; не используйте `down -v` для
обычного сброса приложения. Audit/history удаления намеренно запрещены даже
локально: для тестов используются изолированные базы.

Phase 3 adds expand-only `002_search_product.sql`; see [search/product rollout](PHASE_3_SEARCH_PRODUCT.md). Migration 001 remains immutable. Integration suites use separate temporary databases and verify repeat execution.

## Срез кабинетов v3

Активные 014, 015 и 016 побайтово совпадают с файлами 1d78c37. Первая
назначает существующим и новым пользователям независимые числовые ID.
Вторая создаёт таблицу полномочий сотрудников, которую расширяет полная 016. В 016 кроме статуса есть очередь, частичный индекс ожидающих заявок
и разрешения на просмотр и обработку регистраций. По умолчанию статус
остаётся approved. Сама миграция не включает процедуру ручного одобрения.

Срез 116b147 уже записывал под именем 016_registration_approval.sql только
первый ALTER TABLE. Его точная копия сохранена в migrations/legacy.
При переходе с этой версии runner проверяет оба SHA-256 и наличие поля
со штатным ограничением. В одной транзакции он сохраняет прежнюю запись
под именем legacy/016_registration_approval.sql с исходными checksum и
applied_at, выполняет только недостающие команды полной 016 и записывает
её штатную сумму. При ошибке транзакция откатывается. Не редактируйте журнал
вручную. На чистой БД 17 активных записей, после обновления v2 дополнительно
остаётся одна архивная. Повторное применение полной версии не выполняет DDL.

### Адреса без кода региона

В строках до 013 есть свободный текст и вручную заданная точка. Границы
в обоих YAML отсутствуют. Название города может входить в название улицы,
а населённый пункт и координаты могут противоречить друг другу. Автоматически
назначать регион таким адресам нельзя. Без фильтра они остаются в выдаче при
выполнении общих условий публикации. При явном фильтре нужен подтверждённый
код региона. Для последующего заполнения нужны проверенный источник привязки,
отдельная проверка неоднозначных строк и обновление индекса поиска.
