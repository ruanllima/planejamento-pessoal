export const SHIFTS = [
  { id: 'manha', label: 'Manhã', startMinutes: 6 * 60, endMinutes: 12 * 60, windowText: '06:00 – 12:00' },
  { id: 'tarde', label: 'Tarde', startMinutes: 12 * 60, endMinutes: 18 * 60, windowText: '12:00 – 18:00' },
  { id: 'noite', label: 'Noite', startMinutes: 18 * 60, endMinutes: 24 * 60, windowText: '18:00 – 24:00' }
];

const MONTHS_PT = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

const WEEKDAYS_SHORT_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WEEKDAYS_LONG_PT = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatDateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function parseDateKey(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function getTodayKey(now = new Date()) {
  return formatDateKey(now);
}

export function getCurrentMinutesOfDay(now = new Date()) {
  return now.getHours() * 60 + now.getMinutes();
}

export function addDays(dateKey, deltaDays) {
  const dt = parseDateKey(dateKey);
  dt.setDate(dt.getDate() + deltaDays);
  return formatDateKey(dt);
}

export function getMonthKey(dateKey) {
  return dateKey.slice(0, 7);
}

export function formatMonthYear(dateKey) {
  const dt = parseDateKey(dateKey);
  return `${MONTHS_PT[dt.getMonth()]} ${dt.getFullYear()}`;
}

export function formatDayShort(dateKey) {
  const dt = parseDateKey(dateKey);
  return `${WEEKDAYS_SHORT_PT[dt.getDay()]}, ${pad2(dt.getDate())}/${pad2(dt.getMonth() + 1)}`;
}

export function formatDayFull(dateKey) {
  const dt = parseDateKey(dateKey);
  return `${WEEKDAYS_LONG_PT[dt.getDay()]}, ${pad2(dt.getDate())} de ${MONTHS_PT[dt.getMonth()].toLowerCase()}`;
}

export function getWeekStartKey(dateKey) {
  const dt = parseDateKey(dateKey);
  const diff = dt.getDay(); // Domingo como início da semana
  dt.setDate(dt.getDate() - diff);
  return formatDateKey(dt);
}

export function getWeekDates(dateKey) {
  const startKey = getWeekStartKey(dateKey);
  return Array.from({ length: 7 }, (_, idx) => addDays(startKey, idx));
}

export function getMonthCalendarCells(dateKey) {
  const dt = parseDateKey(dateKey);
  const year = dt.getFullYear();
  const month = dt.getMonth();

  const firstDay = new Date(year, month, 1, 12, 0, 0, 0);
  const lastDay = new Date(year, month + 1, 0, 12, 0, 0, 0);

  const startOffset = firstDay.getDay();
  const totalDays = lastDay.getDate();

  const cells = [];

  for (let i = startOffset - 1; i >= 0; i--) {
    const prev = new Date(year, month, -i, 12, 0, 0, 0);
    cells.push({ dateKey: formatDateKey(prev), inMonth: false });
  }

  for (let d = 1; d <= totalDays; d++) {
    const cur = new Date(year, month, d, 12, 0, 0, 0);
    cells.push({ dateKey: formatDateKey(cur), inMonth: true });
  }

  while (cells.length % 7 !== 0) {
    const nextIdx = cells.length - (startOffset + totalDays) + 1;
    const next = new Date(year, month + 1, nextIdx, 12, 0, 0, 0);
    cells.push({ dateKey: formatDateKey(next), inMonth: false });
  }

  return cells;
}

export function getWeekdaysShort() {
  return WEEKDAYS_SHORT_PT;
}
