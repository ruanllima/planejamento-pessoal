const STORAGE_KEY = 'ritmo_adaptive_agenda_v1';

const DEFAULT_CATEGORIES = [
  { id: 'cat-trabalho', name: 'Trabalho', color: '#38bdf8', priority: 1, fixed: false },
  { id: 'cat-estudo', name: 'Estudo', color: '#a78bfa', priority: 2, fixed: false },
  { id: 'cat-igreja', name: 'Igreja', color: '#f472b6', priority: 3, fixed: true },
  { id: 'cat-namorada', name: 'Rafa', color: '#fb7185', priority: 4, fixed: false },
  { id: 'cat-lazer', name: 'Lazer', color: '#34d399', priority: 5, fixed: false },
  { id: 'cat-livre', name: 'Livre', color: '#fbbf24', priority: 6, fixed: false }
];

function createDefaultState() {
  return {
    categories: DEFAULT_CATEGORIES,
    events: [],
    reallocationRules: {}
  };
}

export class StorageRepository {
  constructor() {
    this.cache = null;
  }

  async load() {
    if (this.cache) {
      return structuredClone(this.cache);
    }

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        this.cache = createDefaultState();
        await this.save(this.cache);
        return structuredClone(this.cache);
      }

      const parsed = JSON.parse(raw);
      this.cache = {
        categories: Array.isArray(parsed.categories) && parsed.categories.length
          ? parsed.categories
          : DEFAULT_CATEGORIES,
        events: Array.isArray(parsed.events) ? parsed.events : [],
        reallocationRules:
          parsed.reallocationRules && typeof parsed.reallocationRules === 'object'
            ? parsed.reallocationRules
            : {}
      };
      return structuredClone(this.cache);
    } catch {
      this.cache = createDefaultState();
      return structuredClone(this.cache);
    }
  }

  async save(nextState) {
    this.cache = {
      categories: Array.isArray(nextState.categories) ? nextState.categories : [],
      events: Array.isArray(nextState.events) ? nextState.events : [],
      reallocationRules:
        nextState.reallocationRules && typeof nextState.reallocationRules === 'object'
          ? nextState.reallocationRules
          : {}
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.cache));
    return structuredClone(this.cache);
  }
}
