import { StorageRepository } from './StorageRepository.js';
import {
  DEFAULT_TODO_LIST_ID,
  EVENT_STATUS,
  createTodoItem,
  createTodoList,
  nowISO
} from '../domain/entities.js';
import { isEventInFuture, isValidDateStr, validateEventInput } from '../domain/DateUtils.js';

const STORAGE_KEYS = {
  CATEGORIES: 'chronos_categories_v1',
  EVENTS: 'chronos_events_v1',
  RECURRENCES: 'chronos_recurrences_v1',
  SUPPRESSED_REC: 'chronos_suppressed_rec_v1',
  COMPENSATIONS: 'chronos_compensations_v1',
  SETTINGS: 'chronos_settings_v1',
  DAY_HIGHLIGHTS: 'chronos_day_highlights_v1',
  TODO_LISTS: 'chronos_todo_lists_v1',
  TODO_ITEMS: 'chronos_todo_items_v1'
};

export const DAY_HIGHLIGHT_TONES = Object.freeze([
  { id: 'pink', label: 'Rosa', defaultEmoji: '❤️' },
  { id: 'green', label: 'Verde', defaultEmoji: '🏖️' },
  { id: 'yellow', label: 'Amarelo', defaultEmoji: '⭐' },
  { id: 'cyan', label: 'Ciano', defaultEmoji: null },
  { id: 'purple', label: 'Roxo', defaultEmoji: null }
]);

const VALID_TONE_IDS = new Set(DAY_HIGHLIGHT_TONES.map((t) => t.id));

export function normalizeHighlightSlots(rawSlots) {
  const byId = new Map();
  if (Array.isArray(rawSlots)) {
    for (const item of rawSlots) {
      if (item && typeof item.id === 'string' && VALID_TONE_IDS.has(item.id)) {
        const emoji = typeof item.emoji === 'string' && item.emoji.trim() ? item.emoji.trim() : null;
        byId.set(item.id, emoji);
      }
    }
  }
  const hasSaved = Array.isArray(rawSlots) && rawSlots.length > 0;
  return DAY_HIGHLIGHT_TONES.map((tone) => ({
    id: tone.id,
    label: tone.label,
    emoji: hasSaved ? (byId.has(tone.id) ? byId.get(tone.id) : null) : tone.defaultEmoji
  }));
}

function normalizeDayHighlightsMap(raw) {
  const result = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const [dateStr, val] of Object.entries(raw)) {
    if (!isValidDateStr(dateStr)) continue;
    if (!val || typeof val !== 'object') continue;
    const emoji = typeof val.emoji === 'string' ? val.emoji.trim() : '';
    const tone = typeof val.tone === 'string' && VALID_TONE_IDS.has(val.tone) ? val.tone : 'pink';
    if (emoji) {
      result[dateStr] = { emoji, tone };
    }
  }
  return result;
}

function ensureDefaultTodoList(rawLists) {
  const lists = [];
  const seenIds = new Set();
  let hasDefault = false;

  if (Array.isArray(rawLists)) {
    for (const item of rawLists) {
      if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.trim()) continue;
      if (seenIds.has(item.id)) continue;
      const name = typeof item.name === 'string' ? item.name.trim().slice(0, 80) : '';
      if (!name) continue;
      const isDefault = Boolean(item.is_default || item.id === DEFAULT_TODO_LIST_ID);
      if (isDefault) hasDefault = true;
      seenIds.add(item.id);
      lists.push({
        id: item.id,
        name,
        is_default: isDefault,
        created_at: typeof item.created_at === 'string' ? item.created_at : nowISO(),
        updated_at: typeof item.updated_at === 'string' ? item.updated_at : nowISO()
      });
    }
  }

  if (!hasDefault) {
    lists.unshift(
      createTodoList({
        id: DEFAULT_TODO_LIST_ID,
        name: 'Tarefas',
        is_default: true
      })
    );
  } else {
    lists.sort((a, b) => Number(b.is_default) - Number(a.is_default));
  }

  return lists;
}

function normalizeTodoItems(rawItems, validListIds) {
  if (!Array.isArray(rawItems)) return [];
  const result = [];
  const seenIds = new Set();
  for (const item of rawItems) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.trim()) continue;
    if (seenIds.has(item.id)) continue;
    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 240) : '';
    if (!title) continue;
    seenIds.add(item.id);
    const listId =
      typeof item.list_id === 'string' && validListIds.has(item.list_id)
        ? item.list_id
        : DEFAULT_TODO_LIST_ID;
    const completed = Boolean(item.completed);
    result.push({
      id: item.id,
      list_id: listId,
      title,
      completed,
      completed_at: completed && typeof item.completed_at === 'string' ? item.completed_at : (completed ? nowISO() : null),
      created_at: typeof item.created_at === 'string' ? item.created_at : nowISO(),
      updated_at: typeof item.updated_at === 'string' ? item.updated_at : nowISO()
    });
  }
  return result;
}


const DEFAULT_ALLOWED_DAYS = Object.freeze([0, 1, 2, 3, 4, 5, 6]);

function normalizeAllowedDays(value) {
  if (!Array.isArray(value)) return [...DEFAULT_ALLOWED_DAYS];
  const days = [...new Set(value.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))];
  return days.length ? days : [...DEFAULT_ALLOWED_DAYS];
}

const DEFAULT_SETTINGS = {
  time_mode: 'shifts',
  theme: 'dark',
  seeded: true,
  active_todo_list_id: DEFAULT_TODO_LIST_ID,
  todo_completed_expanded: true,
  day_highlight_slots: DAY_HIGHLIGHT_TONES.map((t) => ({
    id: t.id,
    label: t.label,
    emoji: t.defaultEmoji
  }))
};

export class LocalStorageAdapter extends StorageRepository {
  _read(key, fallback = []) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (err) {
      console.error(`Erro ao ler ${key}:`, err);
      return fallback;
    }
  }

  _write(key, data) {
    localStorage.setItem(key, JSON.stringify(data));
  }

  _snapshotAllKeys() {
    const snap = {};
    for (const key of Object.values(STORAGE_KEYS)) {
      snap[key] = localStorage.getItem(key);
    }
    return snap;
  }

  _restoreSnapshot(snap) {
    for (const [key, val] of Object.entries(snap)) {
      if (val === null || val === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, val);
    }
  }

  async commitAtomic(mutatorFn) {
    const snap = this._snapshotAllKeys();
    try {
      return await mutatorFn();
    } catch (err) {
      this._restoreSnapshot(snap);
      if (err && err.name === 'QuotaExceededError') {
        throw new Error('Armazenamento local cheio (QuotaExceededError). Exporte um backup ou limpe dados antigos.');
      }
      throw err;
    }
  }

  async getCategories() {
    const raw = this._read(STORAGE_KEYS.CATEGORIES, []);
    return raw
      .map((c, idx) => {
        const normalized = {
        ...c,
        priority_order: Number.isFinite(Number(c.priority_order)) ? Number(c.priority_order) : idx,
        allowed_days: normalizeAllowedDays(c.allowed_days),
        is_relocatable:
          typeof c.is_relocatable === 'boolean'
            ? c.is_relocatable
            : typeof c.is_compensable === 'boolean'
              ? c.is_compensable
              : true,
        in_global_list:
          typeof c.in_global_list === 'boolean'
            ? c.in_global_list
            : typeof c.is_sacrificeable === 'boolean'
              ? c.is_sacrificeable
              : false
        };
        delete normalized.weekly_goal;
        return normalized;
      })
      .sort((a, b) => a.priority_order - b.priority_order);
  }

  async saveCategory(category) {
    return this.commitAtomic(async () => {
      const list = await this.getCategories();
      const record = {
        ...category,
        priority_order: Number.isFinite(Number(category.priority_order))
          ? Number(category.priority_order)
          : list.length,
        allowed_days: normalizeAllowedDays(category.allowed_days),
        is_relocatable: Boolean(category.is_relocatable),
        in_global_list: Boolean(category.in_global_list),
        updated_at: nowISO()
      };
      delete record.is_sacrificeable;
      delete record.weekly_goal;

      const idx = list.findIndex((c) => c.id === record.id);
      if (idx >= 0) list[idx] = record;
      else list.push(record);
      this._write(STORAGE_KEYS.CATEGORIES, list);
      return record;
    });
  }

  async saveCategoriesBulk(categories) {
    return this.commitAtomic(async () => {
      const normalized = categories.map((c, idx) => {
        const rec = {
          ...c,
          priority_order: Number.isFinite(Number(c.priority_order)) ? Number(c.priority_order) : idx,
          allowed_days: normalizeAllowedDays(c.allowed_days),
          is_relocatable: Boolean(c.is_relocatable),
          in_global_list: Boolean(c.in_global_list),
          updated_at: nowISO()
        };
        delete rec.is_sacrificeable;
        delete rec.weekly_goal;
        return rec;
      });
      this._write(STORAGE_KEYS.CATEGORIES, normalized);
      return normalized;
    });
  }

  async deleteCategory(id) {
    return this.commitAtomic(async () => {
      const list = (await this.getCategories()).filter((c) => c.id !== id);
      this._write(STORAGE_KEYS.CATEGORIES, list);
    });
  }

  async getEvents() {
    return this._read(STORAGE_KEYS.EVENTS, []);
  }

  async saveEvent(event) {
    return this.commitAtomic(async () => {
      const list = await this.getEvents();
      const record = { ...event, updated_at: nowISO() };

      const filtered = list.filter((existing) => {
        if (existing.id === record.id) return false;
        const sameSlot = existing.date === record.date && existing.shift === record.shift;
        if (!sameSlot) return true;
        const bothOccupied =
          (isEventInFuture(existing) || existing.status !== EVENT_STATUS.FAILED) &&
          (isEventInFuture(record) || record.status !== EVENT_STATUS.FAILED);
        return !bothOccupied;
      });

      filtered.push(record);
      this._write(STORAGE_KEYS.EVENTS, filtered);
      return record;
    });
  }

  async saveEventsBulk(events) {
    return this.commitAtomic(async () => {
      const list = await this.getEvents();
      const map = new Map(list.map((e) => [e.id, e]));
      for (const ev of events) {
        map.set(ev.id, { ...ev, updated_at: nowISO() });
      }

      const incomingIds = new Set(events.map((e) => e.id));
      const allMerged = Array.from(map.values());
      const result = [];
      const occupiedSlotById = new Map();

      for (const ev of allMerged) {
        if (!incomingIds.has(ev.id)) continue;
        const slotKey = `${ev.date}::${ev.shift}`;
        const isOccupied = isEventInFuture(ev) || ev.status !== EVENT_STATUS.FAILED;
        if (isOccupied) occupiedSlotById.set(slotKey, ev.id);
        result.push(ev);
      }

      for (const ev of allMerged) {
        if (incomingIds.has(ev.id)) continue;
        const slotKey = `${ev.date}::${ev.shift}`;
        const isOccupied = isEventInFuture(ev) || ev.status !== EVENT_STATUS.FAILED;
        if (isOccupied && occupiedSlotById.has(slotKey)) {
          continue;
        }
        if (isOccupied) occupiedSlotById.set(slotKey, ev.id);
        result.push(ev);
      }

      this._write(STORAGE_KEYS.EVENTS, result);
      return result;
    });
  }

  async deleteEvent(id) {
    return this.commitAtomic(async () => {
      const list = (await this.getEvents()).filter((e) => e.id !== id);
      this._write(STORAGE_KEYS.EVENTS, list);
    });
  }

  async deleteEventsByIds(ids) {
    if (!Array.isArray(ids) || ids.length === 0) return;
    const idSet = new Set(ids);
    return this.commitAtomic(async () => {
      const list = (await this.getEvents()).filter((e) => !idSet.has(e.id));
      this._write(STORAGE_KEYS.EVENTS, list);
    });
  }

  async deleteEventsByRecurrenceId(recurrenceId) {
    return this.commitAtomic(async () => {
      const list = (await this.getEvents()).filter((e) => e.recurrence_id !== recurrenceId);
      this._write(STORAGE_KEYS.EVENTS, list);
    });
  }

  async getRecurrences() {
    return this._read(STORAGE_KEYS.RECURRENCES, []);
  }

  async saveRecurrence(recurrence) {
    return this.commitAtomic(async () => {
      const list = await this.getRecurrences();
      const record = { ...recurrence, updated_at: nowISO() };
      const idx = list.findIndex((r) => r.id === record.id);
      if (idx >= 0) list[idx] = record;
      else list.push(record);
      this._write(STORAGE_KEYS.RECURRENCES, list);
      return record;
    });
  }

  async deleteRecurrence(id) {
    return this.commitAtomic(async () => {
      const list = (await this.getRecurrences()).filter((r) => r.id !== id);
      this._write(STORAGE_KEYS.RECURRENCES, list);
    });
  }

  async getSuppressedRecurrences() {
    return this._read(STORAGE_KEYS.SUPPRESSED_REC, []);
  }

  async addSuppressedRecurrence(key) {
    return this.commitAtomic(async () => {
      const list = await this.getSuppressedRecurrences();
      if (!list.includes(key)) {
        list.push(key);
        this._write(STORAGE_KEYS.SUPPRESSED_REC, list);
      }
    });
  }

  async removeSuppressedRecurrence(key) {
    return this.commitAtomic(async () => {
      const list = (await this.getSuppressedRecurrences()).filter((k) => k !== key);
      this._write(STORAGE_KEYS.SUPPRESSED_REC, list);
    });
  }

  async getCompensationLogs() {
    return this._read(STORAGE_KEYS.COMPENSATIONS, []);
  }

  async saveCompensationLog(log) {
    return this.commitAtomic(async () => {
      const list = await this.getCompensationLogs();
      const record = { ...log, updated_at: nowISO() };
      const idx = list.findIndex((l) => l.id === record.id);
      if (idx >= 0) list[idx] = record;
      else list.unshift(record);
      this._write(STORAGE_KEYS.COMPENSATIONS, list);
      return record;
    });
  }

  async getSettings() {
    const merged = { ...DEFAULT_SETTINGS, ...this._read(STORAGE_KEYS.SETTINGS, {}) };
    merged.day_highlight_slots = normalizeHighlightSlots(merged.day_highlight_slots);
    return merged;
  }

  async saveSettings(partial) {
    return this.commitAtomic(async () => {
      const current = await this.getSettings();
      const updated = { ...current, ...partial };
      updated.day_highlight_slots = normalizeHighlightSlots(updated.day_highlight_slots);
      this._write(STORAGE_KEYS.SETTINGS, updated);
      return updated;
    });
  }

  async getDayHighlights() {
    return normalizeDayHighlightsMap(this._read(STORAGE_KEYS.DAY_HIGHLIGHTS, {}));
  }

  async setDayHighlight(dateStr, highlight) {
    if (!isValidDateStr(dateStr)) {
      throw new Error(`Data inválida para destaque: ${dateStr}`);
    }
    return this.commitAtomic(async () => {
      const map = await this.getDayHighlights();
      if (!highlight || !highlight.emoji) {
        delete map[dateStr];
      } else {
        const tone = VALID_TONE_IDS.has(highlight.tone) ? highlight.tone : 'pink';
        map[dateStr] = { emoji: String(highlight.emoji).trim(), tone };
      }
      this._write(STORAGE_KEYS.DAY_HIGHLIGHTS, map);
      return map[dateStr] || null;
    });
  }

  async getTodoLists() {
    return ensureDefaultTodoList(this._read(STORAGE_KEYS.TODO_LISTS, []));
  }

  async saveTodoList(list) {
    return this.commitAtomic(async () => {
      const lists = await this.getTodoLists();
      const idx = list?.id ? lists.findIndex((existing) => existing.id === list.id) : -1;
      const existing = idx >= 0 ? lists[idx] : null;
      const record = createTodoList({
        ...(existing || {}),
        ...list,
        is_default: existing ? existing.is_default : Boolean(list?.is_default),
        created_at: existing ? existing.created_at : (list?.created_at || nowISO()),
        updated_at: nowISO()
      });
      const duplicate = lists.find(
        (other) =>
          other.id !== record.id &&
          other.name.toLowerCase() === record.name.toLowerCase()
      );
      if (duplicate) {
        throw new Error('Já existe uma lista com esse nome.');
      }

      if (idx >= 0) {
        lists[idx] = record;
      } else {
        lists.push(record);
      }

      this._write(STORAGE_KEYS.TODO_LISTS, lists);
      return record;
    });
  }

  async deleteTodoList(listId) {
    return this.commitAtomic(async () => {
      const lists = await this.getTodoLists();
      const target = lists.find((l) => l.id === listId);
      if (!target) {
        throw new Error('Lista não encontrada.');
      }
      if (target.is_default || target.id === DEFAULT_TODO_LIST_ID || lists.length <= 1) {
        throw new Error('A lista padrão não pode ser excluída.');
      }

      const nextLists = lists.filter((l) => l.id !== listId);
      const validIds = new Set(nextLists.map((l) => l.id));
      const allItems = normalizeTodoItems(
        this._read(STORAGE_KEYS.TODO_ITEMS, []),
        new Set(lists.map((l) => l.id))
      );
      const removedItems = allItems.filter((item) => item.list_id === listId);
      const remainingItems = allItems.filter((item) => item.list_id !== listId && validIds.has(item.list_id));

      this._write(STORAGE_KEYS.TODO_LISTS, nextLists);
      this._write(STORAGE_KEYS.TODO_ITEMS, remainingItems);
      return { list: target, items: removedItems };
    });
  }

  async getTodoItems(listId = null) {
    const lists = await this.getTodoLists();
    const validIds = new Set(lists.map((l) => l.id));
    const items = normalizeTodoItems(this._read(STORAGE_KEYS.TODO_ITEMS, []), validIds);
    const filtered = listId ? items.filter((item) => item.list_id === listId) : items;
    return filtered.sort((a, b) => {
      if (a.completed !== b.completed) return Number(a.completed) - Number(b.completed);
      if (!a.completed) {
        return String(b.created_at).localeCompare(String(a.created_at));
      }
      return String(b.completed_at || b.updated_at).localeCompare(String(a.completed_at || a.updated_at));
    });
  }

  async saveTodoItem(item) {
    return this.commitAtomic(async () => {
      const lists = await this.getTodoLists();
      const validIds = new Set(lists.map((l) => l.id));
      const allItems = normalizeTodoItems(this._read(STORAGE_KEYS.TODO_ITEMS, []), validIds);
      const idx = item?.id ? allItems.findIndex((existing) => existing.id === item.id) : -1;
      const existing = idx >= 0 ? allItems[idx] : null;

      const candidateListId = item?.list_id ?? existing?.list_id ?? DEFAULT_TODO_LIST_ID;
      const targetListId = validIds.has(candidateListId) ? candidateListId : DEFAULT_TODO_LIST_ID;
      const record = createTodoItem({
        ...(existing || {}),
        ...item,
        list_id: targetListId,
        created_at: existing ? existing.created_at : (item?.created_at || nowISO()),
        updated_at: nowISO()
      });

      if (idx >= 0) {
        allItems[idx] = record;
      } else {
        allItems.unshift(record);
      }

      this._write(STORAGE_KEYS.TODO_ITEMS, allItems);
      return record;
    });
  }

  async toggleTodoItem(id) {
    return this.commitAtomic(async () => {
      const lists = await this.getTodoLists();
      const validIds = new Set(lists.map((l) => l.id));
      const allItems = normalizeTodoItems(this._read(STORAGE_KEYS.TODO_ITEMS, []), validIds);
      const idx = allItems.findIndex((item) => item.id === id);
      if (idx < 0) {
        throw new Error('Tarefa não encontrada.');
      }

      const current = allItems[idx];
      const nextCompleted = !current.completed;
      const now = nowISO();
      const updated = {
        ...current,
        completed: nextCompleted,
        completed_at: nextCompleted ? now : null,
        updated_at: now
      };
      allItems[idx] = updated;
      this._write(STORAGE_KEYS.TODO_ITEMS, allItems);
      return updated;
    });
  }

  async deleteTodoItem(id) {
    return this.commitAtomic(async () => {
      const lists = await this.getTodoLists();
      const validIds = new Set(lists.map((l) => l.id));
      const allItems = normalizeTodoItems(this._read(STORAGE_KEYS.TODO_ITEMS, []), validIds);
      const removed = allItems.find((item) => item.id === id) || null;
      if (!removed) return null;

      const remaining = allItems.filter((item) => item.id !== id);
      this._write(STORAGE_KEYS.TODO_ITEMS, remaining);
      return removed;
    });
  }

  async exportAll() {
    return {
      version: 6,
      exported_at: nowISO(),
      categories: await this.getCategories(),
      events: await this.getEvents(),
      recurrences: await this.getRecurrences(),
      suppressed_recurrences: await this.getSuppressedRecurrences(),
      compensations: await this.getCompensationLogs(),
      settings: await this.getSettings(),
      day_highlights: await this.getDayHighlights(),
      todo_lists: await this.getTodoLists(),
      todo_items: await this.getTodoItems()
    };
  }

  async importAll(payload) {
    if (!payload || typeof payload !== 'object' || !Array.isArray(payload.categories) || !Array.isArray(payload.events)) {
      throw new Error('Arquivo de backup inválido: categorias e eventos devem ser arrays.');
    }
    if (payload.events.length > 5000 || payload.categories.length > 500) {
      throw new Error('Arquivo de backup excede o limite permitido de registros.');
    }

    const catIds = new Set();
    for (const cat of payload.categories) {
      if (!cat || typeof cat.id !== 'string' || !cat.id.trim() || typeof cat.name !== 'string' || !cat.name.trim()) {
        throw new Error('Categoria inválida no arquivo de backup.');
      }
      if (catIds.has(cat.id)) {
        throw new Error(`ID de categoria duplicado no backup: ${cat.id}`);
      }
      catIds.add(cat.id);
    }

    const eventIds = new Set();
    const normalizedEvents = payload.events.map((ev) => {
      if (!ev || typeof ev.id !== 'string' || !ev.id.trim()) {
        throw new Error('Evento sem ID válido no backup.');
      }
      if (eventIds.has(ev.id)) {
        throw new Error(`ID de evento duplicado no backup: ${ev.id}`);
      }
      eventIds.add(ev.id);

      const check = validateEventInput(ev, { categoryIds: catIds });
      if (!check.valid) {
        throw new Error(`Evento inválido (${ev.id}): ${check.errors.join(' ')}`);
      }

      if (isEventInFuture(ev) && ev.status === EVENT_STATUS.DONE) {
        return { ...ev, status: EVENT_STATUS.PENDING, manual_status_override: false };
      }
      return ev;
    });

    const recurrences = Array.isArray(payload.recurrences) ? payload.recurrences : [];
    const suppressed = Array.isArray(payload.suppressed_recurrences)
      ? payload.suppressed_recurrences.filter((k) => typeof k === 'string')
      : [];
    const compensations = Array.isArray(payload.compensations) ? payload.compensations : [];

    for (const key of suppressed) {
      const datePart = key.split('::')[0];
      if (datePart && !isValidDateStr(datePart)) {
        throw new Error(`Chave de recorrência suprimida inválida: ${key}`);
      }
    }

    const hasTodoLists = Array.isArray(payload.todo_lists);
    const hasTodoItems = Array.isArray(payload.todo_items);
    if (hasTodoLists && payload.todo_lists.length > 200) {
      throw new Error('Arquivo de backup excede o limite de listas To-Do.');
    }
    if (hasTodoItems && payload.todo_items.length > 5000) {
      throw new Error('Arquivo de backup excede o limite de tarefas To-Do.');
    }

    if (hasTodoLists) {
      const seenListIds = new Set();
      for (const l of payload.todo_lists) {
        if (!l || typeof l.id !== 'string' || !l.id.trim() || typeof l.name !== 'string' || !l.name.trim()) {
          throw new Error('Lista To-Do inválida no arquivo de backup.');
        }
        if (seenListIds.has(l.id)) {
          throw new Error(`ID de lista To-Do duplicado no backup: ${l.id}`);
        }
        seenListIds.add(l.id);
      }
    }

    if (hasTodoItems) {
      const seenItemIds = new Set();
      for (const it of payload.todo_items) {
        if (!it || typeof it.id !== 'string' || !it.id.trim() || typeof it.title !== 'string' || !it.title.trim()) {
          throw new Error('Tarefa To-Do inválida no arquivo de backup.');
        }
        if (seenItemIds.has(it.id)) {
          throw new Error(`ID de tarefa To-Do duplicado no backup: ${it.id}`);
        }
        seenItemIds.add(it.id);
      }
    }

    const normalizedTodoLists = ensureDefaultTodoList(hasTodoLists ? payload.todo_lists : []);
    const validTodoListIds = new Set(normalizedTodoLists.map((l) => l.id));
    const normalizedTodoItems = normalizeTodoItems(hasTodoItems ? payload.todo_items : [], validTodoListIds);

    return this.commitAtomic(async () => {
      this._write(STORAGE_KEYS.CATEGORIES, payload.categories);
      this._write(STORAGE_KEYS.EVENTS, normalizedEvents);
      this._write(STORAGE_KEYS.RECURRENCES, recurrences);
      this._write(STORAGE_KEYS.SUPPRESSED_REC, suppressed);
      this._write(STORAGE_KEYS.COMPENSATIONS, compensations);
      if (payload.settings && typeof payload.settings === 'object') {
        const nextSettings = { ...DEFAULT_SETTINGS, ...payload.settings };
        nextSettings.day_highlight_slots = normalizeHighlightSlots(nextSettings.day_highlight_slots);
        this._write(STORAGE_KEYS.SETTINGS, nextSettings);
      }
      if (payload.day_highlights && typeof payload.day_highlights === 'object') {
        this._write(STORAGE_KEYS.DAY_HIGHLIGHTS, normalizeDayHighlightsMap(payload.day_highlights));
      } else {
        this._write(STORAGE_KEYS.DAY_HIGHLIGHTS, {});
      }
      this._write(STORAGE_KEYS.TODO_LISTS, normalizedTodoLists);
      this._write(STORAGE_KEYS.TODO_ITEMS, normalizedTodoItems);
    });
  }

  async clearAll() {
    return this.commitAtomic(async () => {
      Object.values(STORAGE_KEYS).forEach((k) => localStorage.removeItem(k));
      this._write(STORAGE_KEYS.SETTINGS, { ...DEFAULT_SETTINGS, seeded: true });
    });
  }
}
