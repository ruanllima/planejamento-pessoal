import { EVENT_STATUS, SHIFTS } from '../domain/entities.js';

function hasShiftStarted(event, now) {
  const shift = Object.values(SHIFTS).find((item) => item.id === event.shift);
  const [year, month, day] = event.date.split('-').map(Number);
  const [hour, minute] = (shift?.start || '06:00').split(':').map(Number);
  const shiftStart = new Date(year, month - 1, day, hour, minute, 0, 0);
  return shiftStart.getTime() <= now.getTime();
}

export class StatusLifecycleService {
  constructor(repository) {
    this.repo = repository;
  }

  async syncStatuses(now = new Date()) {
    const events = await this.repo.getEvents();
    const changed = [];

    for (const ev of events) {
      const shiftStarted = hasShiftStarted(ev, now);

      // Preserve statuses explicitly set by the user, including an early "Não fiz".
      if (ev.manual_status_override) continue;

      // Undo automatic completion if an event was moved into a future shift.
      if (!shiftStarted) {
        if (ev.status === EVENT_STATUS.DONE || ev.status === EVENT_STATUS.FAILED) {
          changed.push({ ...ev, status: EVENT_STATUS.PENDING });
        }
        continue;
      }

      // At the shift's start, planned activities are considered completed by default.
      // A missed activity is only recorded through an explicit user action.
      if (ev.status === EVENT_STATUS.PENDING || ev.status === EVENT_STATUS.FAILED) {
        changed.push({ ...ev, status: EVENT_STATUS.DONE });
      }
    }

    if (changed.length > 0) {
      await this.repo.saveEventsBulk(changed);
    }
    return changed.length;
  }
}
