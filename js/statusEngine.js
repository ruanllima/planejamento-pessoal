import { SHIFTS, getTodayKey, getCurrentMinutesOfDay } from './dateUtils.js';

/**
 * Calcula o status efetivo de um evento considerando data, turno e horário atual.
 * - Dias anteriores a hoje: eventos 'pendente' viram 'realizado' automaticamente
 *   (a menos que tenham sido marcados explicitamente como 'nao_realizado' ou bloqueados).
 * - Dia de hoje: se o turno já encerrou (06:00, 12:00, 18:00/24:00), 'pendente' vira 'realizado'.
 * - Dias futuros: permanecem 'pendente' (ou o status registrado se não futuro).
 */
export function computeEffectiveStatus(event, now = new Date()) {
  if (!event) return 'pendente';

  const todayKey = getTodayKey(now);
  const currentMinutes = getCurrentMinutesOfDay(now);

  // Respeita status explícito se já foi concluído ou explicitamente marcado como não realizado
  if (event.status === 'realizado') return 'realizado';
  if (event.status === 'nao_realizado') return 'nao_realizado';

  if (event.dateKey < todayKey) {
    return 'realizado';
  }

  if (event.dateKey === todayKey) {
    const shift = SHIFTS.find((s) => s.id === event.shiftId);
    if (shift && currentMinutes >= shift.endMinutes) {
      return 'realizado';
    }
  }

  return 'pendente';
}

/**
 * Calcula o status consolidado de um dia inteiro com base nos eventos daquele dia.
 * Retorna:
 * - 'realizado': há eventos e todos estão 'realizado'
 * - 'nao_realizado': há algum evento 'nao_realizado'
 * - 'pendente': há eventos pendentes ou sem eventos cadastrados
 */
export function computeDaySummaryStatus(dayEvents, now = new Date()) {
  if (!Array.isArray(dayEvents) || dayEvents.length === 0) {
    return 'pendente';
  }

  const statuses = dayEvents.map((ev) => computeEffectiveStatus(ev, now));

  if (statuses.some((st) => st === 'nao_realizado')) {
    return 'nao_realizado';
  }

  if (statuses.every((st) => st === 'realizado')) {
    return 'realizado';
  }

  return 'pendente';
}
