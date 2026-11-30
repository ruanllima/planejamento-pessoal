import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { createCategory, createEvent, EVENT_STATUS } from '../js/domain/entities.js';
import { isEventInFuture, isSlotOccupying, validateEventInput, validateCategoryInput } from '../js/domain/DateUtils.js';
import { StatusLifecycleService } from '../js/services/StatusLifecycleService.js';
import { CompensationEngine } from '../js/services/CompensationEngine.js';
import { RecurrenceService } from '../js/services/RecurrenceService.js';

function createMemoryStorageMock() {
  const store = new Map();
  globalThis.localStorage = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
    clear() { store.clear(); }
  };
  return store;
}

const { LocalStorageAdapter } = await import('../js/repositories/LocalStorageAdapter.js');

describe('Auditoria Ritm — Testes Unitarios, Integracao e Regressao', () => {
  let store;
  let repo;

  beforeEach(async () => {
    store = createMemoryStorageMock();
    repo = new LocalStorageAdapter();
    await repo.clearAll();
  });

  it('UT-ENTITY-01/02 & UT-SLOT-01: validacao de entidades e unicidade de slot', async () => {
    assert.equal(validateCategoryInput({ name: '   ', allowed_shifts: ['morning'] }).valid, false);
    assert.equal(validateCategoryInput({ name: 'Estudo', allowed_shifts: ['morning'], allowed_days: [] }).valid, false);
    assert.equal(validateCategoryInput({ name: 'Estudo', allowed_shifts: ['morning'], allowed_days: [1, 2, 3] }).valid, true);
    const defaultCategory = createCategory({ name: 'Livre' });
    assert.deepEqual(defaultCategory.allowed_days, [0, 1, 2, 3, 4, 5, 6]);
    assert.equal(Object.hasOwn(defaultCategory, 'weekly_goal'), false);
    assert.equal(createEvent({ title: 'Compromisso', category_id: 'c1', date: '2026-12-10', shift: 'morning' }).is_untouchable, false);

    const ev1 = createEvent({ title: 'Bloco A', category_id: 'c1', date: '2026-12-10', shift: 'morning' });
    const ev2 = createEvent({ title: 'Bloco B', category_id: 'c1', date: '2026-12-10', shift: 'morning' });
    await repo.saveEvent(ev1);
    await repo.saveEvent(ev2);

    const events = await repo.getEvents();
    const morningEvents = events.filter((e) => e.date === '2026-12-10' && e.shift === 'morning');
    assert.equal(morningEvents.length, 1);
    assert.equal(morningEvents[0].id, ev2.id);
    assert.equal(isSlotOccupying(morningEvents[0], new Date('2026-12-01T10:00:00')), true);
  });

  it('P1-01/02: lifecycle realiza automaticamente no inicio do turno e preserva falha manual', async () => {
    const lifecycle = new StatusLifecycleService(repo);
    const futureEv = createEvent({
      id: 'ev-fut',
      title: 'Futuro',
      category_id: 'c1',
      date: '2026-12-20',
      shift: 'morning',
      status: EVENT_STATUS.DONE
    });
    const pastPendingEv = createEvent({
      id: 'ev-past',
      title: 'Ontem Pendente',
      category_id: 'c1',
      date: '2026-11-26',
      shift: 'morning',
      status: EVENT_STATUS.PENDING
    });
    const currentShiftEv = createEvent({
      id: 'ev-current-shift',
      title: 'Turno que já começou',
      category_id: 'c1',
      date: '2026-11-27',
      shift: 'morning',
      status: EVENT_STATUS.PENDING
    });
    const manualFailedEv = createEvent({
      id: 'ev-manual-failed',
      title: 'Falha marcada pelo usuário',
      category_id: 'c1',
      date: '2026-12-20',
      shift: 'night',
      status: EVENT_STATUS.FAILED,
      manual_status_override: true
    });
    await repo.saveEventsBulk([futureEv, pastPendingEv, currentShiftEv, manualFailedEv]);

    const now = new Date('2026-11-27T08:00:00');
    assert.equal(isEventInFuture(futureEv, now), true);

    await lifecycle.syncStatuses(now);
    const updated = await repo.getEvents();
    const futAfter = updated.find((e) => e.id === 'ev-fut');
    const pastAfter = updated.find((e) => e.id === 'ev-past');

    assert.equal(futAfter.status, EVENT_STATUS.PENDING);
    assert.equal(pastAfter.status, EVENT_STATUS.DONE);
    const currentShiftAfter = updated.find((e) => e.id === 'ev-current-shift');
    assert.equal(currentShiftAfter.status, EVENT_STATUS.DONE);
    const manualFailedAfter = updated.find((e) => e.id === 'ev-manual-failed');
    assert.equal(manualFailedAfter.status, EVENT_STATUS.FAILED);
  });

  it('P0-02 & P1-04: compensacao idempotente e rollback protege edicao posterior do usuario', async () => {
    const engine = new CompensationEngine(repo);
    const catWork = createCategory({ id: 'cat-work', name: 'Trabalho', priority_order: 0, is_relocatable: true, in_global_list: false });
    const catFree = createCategory({ id: 'cat-free', name: 'Livre', priority_order: 1, is_relocatable: true, in_global_list: true });
    await repo.saveCategoriesBulk([catWork, catFree]);

    const evWork = createEvent({
      id: 'ev-work-1',
      title: 'Turno Trabalho',
      category_id: 'cat-work',
      date: '2026-11-27',
      shift: 'morning',
      status: EVENT_STATUS.PENDING
    });
    const evFree = createEvent({
      id: 'ev-free-1',
      title: 'Turno Livre',
      category_id: 'cat-free',
      date: '2026-11-27',
      shift: 'afternoon',
      status: EVENT_STATUS.PENDING
    });
    await repo.saveEventsBulk([evWork, evFree]);

    const firstComp = await engine.markEventAsFailedAndCompensate('ev-work-1');
    assert.equal(firstComp.compensated, true);
    const logsAfterFirst = await repo.getCompensationLogs();
    assert.equal(logsAfterFirst.filter((l) => l.status !== 'reverted').length, 1);

    const secondComp = await engine.markEventAsFailedAndCompensate('ev-work-1');
    assert.equal(secondComp.compensated, false);
    const logsAfterSecond = await repo.getCompensationLogs();
    assert.equal(logsAfterSecond.filter((l) => l.status !== 'reverted').length, 1);

    const createdId = firstComp.log.created_event_ids[0];
    const eventsNow = await repo.getEvents();
    const createdEv = eventsNow.find((e) => e.id === createdId);
    await repo.saveEvent({ ...createdEv, title: 'Editado pelo Usuario' });

    const rollbackConflict = await engine.rollbackCompensation(firstComp.log.id);
    assert.equal(rollbackConflict.reverted, false);
    assert.equal(rollbackConflict.conflict, true);

    const rollbackForced = await engine.rollbackCompensation(firstComp.log.id, { forceOverwrite: true });
    assert.equal(rollbackForced.reverted, true);
    const rollbackRepeat = await engine.rollbackCompensation(firstComp.log.id);
    assert.equal(rollbackRepeat.reverted, false);
  });

  it('COMP-01: realocacao respeita turno/dia permitido e protege compromisso intocavel', async () => {
    const engine = new CompensationEngine(repo);
    const work = createCategory({
      id: 'work', name: 'Trabalho', in_global_list: false,
      allowed_shifts: ['afternoon'], allowed_days: [6]
    });
    const study = createCategory({
      id: 'study', name: 'Estudo', in_global_list: true, is_relocatable: false
    });
    const failed = createEvent({ id: 'work-failed', title: 'Trabalho', category_id: 'work', date: '2026-11-27', shift: 'morning', status: EVENT_STATUS.FAILED });
    const studyMorning = createEvent({ id: 'study-morning', title: 'Estudo manhã', category_id: 'study', date: '2026-11-28', shift: 'morning' });
    const studyAfternoon = createEvent({ id: 'study-afternoon', title: 'Estudo tarde', category_id: 'study', date: '2026-11-28', shift: 'afternoon', is_untouchable: true });
    const categories = [work, study];
    const events = [failed, studyMorning, studyAfternoon];
    const now = new Date('2026-11-27T06:01:00');

    let plans = await engine.findBestPlans(failed, categories, events, now);
    assert.equal(plans.length, 0, 'não pode usar manhã proibida nem substituir compromisso intocável');

    studyAfternoon.is_untouchable = false;
    plans = await engine.findBestPlans(failed, categories, events, now);
    assert.ok(plans.length > 0);
    assert.equal(plans[0].targetSlot.date, '2026-11-28');
    assert.equal(plans[0].targetSlot.shift, 'afternoon');
    assert.equal(plans[0].displacedEvent.id, 'study-afternoon');
  });

  it('COMP-02: a busca de compensacao termina no ultimo dia do mes', async () => {
    const engine = new CompensationEngine(repo);
    const work = createCategory({ id: 'month-work', name: 'Trabalho', allowed_shifts: ['night'], allowed_days: [1] });
    const failed = createEvent({ id: 'month-failed', title: 'Trabalho', category_id: work.id, date: '2026-11-30', shift: 'night', status: EVENT_STATUS.FAILED });
    const plans = await engine.findBestPlans(failed, [work], [failed], new Date('2026-11-30T18:01:00'));
    assert.equal(plans.length, 0, 'não deve criar compensação em dezembro');
  });

  it('P0-04: importacao rejeita IDs duplicados e faz round-trip valido', async () => {
    const cat = createCategory({ id: 'cat-1', name: 'Estudo' });
    const ev = createEvent({ id: 'ev-1', title: 'Algoritmos', category_id: 'cat-1', date: '2026-12-05', shift: 'night' });
    await repo.saveCategoriesBulk([cat]);
    await repo.saveEvent(ev);

    const exported = await repo.exportAll();
    const invalidDup = {
      ...exported,
      events: [ev, { ...ev }]
    };

    await assert.rejects(() => repo.importAll(invalidDup), /duplicado/i);

    await repo.clearAll();
    await repo.importAll(exported);
    const importedEvents = await repo.getEvents();
    assert.equal(importedEvents.length, 1);
    assert.equal(importedEvents[0].title, 'Algoritmos');
    assert.equal(validateEventInput(importedEvents[0]).valid, true);
  });

  it('P1-05: recorrencia nao duplica ocorrencias e respeita ocorrencia suprimida', async () => {
    const recService = new RecurrenceService(repo);
    const cat = createCategory({ id: 'cat-rec', name: 'Igreja' });
    await repo.saveCategoriesBulk([cat]);
    await repo.saveRecurrence({
      id: 'rec-1',
      title: 'Culto',
      category_id: 'cat-rec',
      frequency: 'weekly',
      days_of_week: [0],
      day_of_month: null,
      shifts: ['morning'],
      start_time: null,
      end_time: null,
      active: true
    });

    const created1 = await recService.ensureEventsForRange(['2026-11-29']);
    assert.equal(created1, 1);
    const created2 = await recService.ensureEventsForRange(['2026-11-29']);
    assert.equal(created2, 0);

    const [ev] = await repo.getEvents();
    await repo.addSuppressedRecurrence('2026-11-29::morning::rec-1');
    await repo.deleteEvent(ev.id);
    const created3 = await recService.ensureEventsForRange(['2026-11-29']);
    assert.equal(created3, 0);
  });
});
