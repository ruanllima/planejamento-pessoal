import { SHIFTS, getMonthKey, getMonthCalendarCells } from './dateUtils.js';

export class CompensationEngine {
  constructor(state) {
    this.state = state;
  }

  getCategoryById(categoryId) {
    return this.state.categories.find((c) => c.id === categoryId) || null;
  }

  /**
   * Retorna os dias e turnos permitidos exclusivamente para realocação
   * de uma categoria em um mês específico (YYYY-MM).
   * Não restringe criação manual direta.
   */
  getAllowedReallocationTargets(categoryId, monthKey) {
    const rule = this.state.reallocationRules?.[monthKey]?.[categoryId];
    const allowedDays = Array.isArray(rule?.allowedDays) ? rule.allowedDays : null; // 0..6
    const allowedShifts = Array.isArray(rule?.allowedShifts) ? rule.allowedShifts : SHIFTS.map((s) => s.id);

    const cells = getMonthCalendarCells(`${monthKey}-01`).filter((c) => c.inMonth);
    const slots = [];

    for (const cell of cells) {
      const dayOfWeek = new Date(`${cell.dateKey}T12:00:00`).getDay();
      if (allowedDays && !allowedDays.includes(dayOfWeek)) continue;

      for (const shiftId of allowedShifts) {
        const occupied = this.state.events.some(
          (ev) => ev.dateKey === cell.dateKey && ev.shiftId === shiftId
        );
        if (!occupied) {
          slots.push({ dateKey: cell.dateKey, shiftId });
        }
      }
    }

    return slots;
  }

  /**
   * Realoca um evento não realizado/pendente dentro do mesmo mês,
   * respeitando o limite de 1 evento por turno e regras do mês.
   */
  reallocateWithinMonth(eventId, targetDateKey, targetShiftId) {
    const idx = this.state.events.findIndex((e) => e.id === eventId);
    if (idx === -1) {
      return { ok: false, reason: 'Evento não encontrado.' };
    }

    const event = this.state.events[idx];
    if (event.unalterable) {
      return { ok: false, reason: 'Este evento está marcado como inalterável.' };
    }

    const category = this.getCategoryById(event.categoryId);
    if (category?.fixed) {
      return { ok: false, reason: 'Categoria fixa não é realocada automaticamente.' };
    }

    const originMonth = getMonthKey(event.dateKey);
    const targetMonth = getMonthKey(targetDateKey);
    if (originMonth !== targetMonth) {
      return { ok: false, reason: 'Compensação permitida apenas dentro do mesmo mês.' };
    }

    const conflict = this.state.events.some(
      (e) => e.id !== eventId && e.dateKey === targetDateKey && e.shiftId === targetShiftId
    );
    if (conflict) {
      return { ok: false, reason: 'O turno de destino já possui um evento.' };
    }

    this.state.events[idx] = {
      ...event,
      dateKey: targetDateKey,
      shiftId: targetShiftId,
      status: 'pendente',
      compensatedFrom: event.dateKey,
      isNew: true
    };

    return { ok: true, event: this.state.events[idx] };
  }
}
