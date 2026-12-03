import { LocalStorageAdapter } from './repositories/LocalStorageAdapter.js';
import { RecurrenceService } from './services/RecurrenceService.js';
import { StatusLifecycleService } from './services/StatusLifecycleService.js';
import { CompensationEngine } from './services/CompensationEngine.js';
import { AgendaView } from './ui/AgendaView.js';
import { CompensationsView } from './ui/CompensationsView.js';
import { RecurrencesView } from './ui/RecurrencesView.js';
import { SettingsView } from './ui/SettingsView.js';
import { TodoView } from './ui/TodoView.js';
import { ModalManager } from './ui/ModalManager.js';
import { ToastManager } from './ui/ToastManager.js';

class RitmApp {
  constructor() {
    this.repo = new LocalStorageAdapter();
    this.recurrenceService = new RecurrenceService(this.repo);
    this.lifecycleService = new StatusLifecycleService(this.repo);
    this.compensationEngine = new CompensationEngine(this.repo);

    this.modal = new ModalManager();
    this.toast = new ToastManager();
    this.activeTab = 'agenda';
    this.settingsSubpage = null;

    const onStateChange = () => this.refreshAll();
    const showToast = (msg, actionLabel = null, onAction = null) =>
      this.toast.show(msg, actionLabel, onAction);

    this.agendaView = new AgendaView({
      container: document.getElementById('view-agenda'),
      repo: this.repo,
      compensationEngine: this.compensationEngine,
      recurrenceService: this.recurrenceService,
      modal: this.modal,
      onStateChange,
      showToast
    });

    this.compensationsView = new CompensationsView({
      container: document.getElementById('view-compensations'),
      repo: this.repo,
      compensationEngine: this.compensationEngine,
      modal: this.modal,
      onStateChange,
      showToast
    });

    this.recurrencesView = new RecurrencesView({
      container: document.getElementById('view-recurrences'),
      repo: this.repo,
      modal: this.modal,
      onStateChange,
      showToast,
      onBackToSettings: () => this.openSettingsSubpage(null)
    });

    this.settingsView = new SettingsView({
      container: document.getElementById('view-settings'),
      repo: this.repo,
      modal: this.modal,
      onStateChange,
      showToast,
      onOpenRecurrences: () => this.openSettingsSubpage('recurrences')
    });

    this.todoView = new TodoView({
      container: document.getElementById('view-todo'),
      repo: this.repo,
      modal: this.modal,
      onStateChange,
      showToast
    });
  }

  async init() {
    const settings = await this.repo.getSettings();
    if (!settings.seeded) {
      await this.repo.saveSettings({ seeded: true });
    }
    document.documentElement.setAttribute('data-theme', settings.theme || 'dark');

    await this.recurrenceService.enforceSingleEventPerSlot();
    await this.lifecycleService.syncStatuses();

    this._syncDynamicCalendarIcon();
    this._bindNavigation();
    this._registerServiceWorker();
    window.addEventListener('resize', () => this._positionNavPill({ animate: false }), { passive: true });
    await this.refreshAll();

    setInterval(async () => {
      this._syncDynamicCalendarIcon();
      const changed = await this.lifecycleService.syncStatuses();
      if (changed > 0) await this.refreshAll();
    }, 60 * 1000);
  }

  _syncDynamicCalendarIcon() {
    const dayEl = document.getElementById('nav-cal-today-num');
    if (dayEl) {
      dayEl.textContent = String(new Date().getDate());
    }
  }

  _syncNavActiveState({ animate = true } = {}) {
    const isMonthView = this.activeTab === 'agenda' && this.agendaView.viewMode === 'month';
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      const shortcut = btn.dataset.agendaShortcut;
      let isSelected = false;
      if (this.activeTab === 'agenda' && shortcut) {
        isSelected = shortcut === 'month' ? isMonthView : !isMonthView;
      } else if (!shortcut) {
        isSelected = btn.dataset.tab === this.activeTab;
      }
      btn.classList.toggle('active', isSelected);
      if (isSelected) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    this._positionNavPill({ animate: animate && Boolean(this._navPillInitialized) });
    this._navPillInitialized = true;
  }

  _positionNavPill({ animate = false } = {}) {
    const navItems = document.querySelector('.nav-items');
    if (!navItems) return;
    const pill = navItems.querySelector('.nav-sliding-pill');
    const activeBtn = navItems.querySelector('.nav-btn.active');
    if (!pill || !activeBtn) return;

    pill.classList.toggle('is-animated', animate);
    pill.style.width = `${activeBtn.offsetWidth}px`;
    pill.style.transform = `translate3d(${activeBtn.offsetLeft}px, 0, 0)`;
  }

  _bindNavigation() {
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetTab = btn.dataset.tab;
        const shortcut = btn.dataset.agendaShortcut;
        if (targetTab === 'agenda' && shortcut) {
          if (shortcut === 'month') {
            this.agendaView.setViewMode('month', { animate: this.activeTab === 'agenda' });
          } else {
            const fallbackMode =
              this.agendaView.lastNonMonthMode && this.agendaView.lastNonMonthMode !== 'month'
                ? this.agendaView.lastNonMonthMode
                : 'week';
            if (this.agendaView.viewMode === 'month') {
              this.agendaView.setViewMode(fallbackMode, { animate: this.activeTab === 'agenda' });
            }
          }
        }
        if (targetTab === 'settings') {
          this.settingsSubpage = null;
        }
        this.switchTab(targetTab);
      });
    });
  }

  openSettingsSubpage(subpage = null) {
    this.activeTab = 'settings';
    this.settingsSubpage = subpage;
    this._syncVisibleSection();
    this.refreshAll();
  }

  _syncVisibleSection() {
    const activeSectionId =
      this.activeTab === 'settings' && this.settingsSubpage === 'recurrences'
        ? 'view-recurrences'
        : `view-${this.activeTab}`;

    const mainEl = document.getElementById('app-main');
    if (mainEl) {
      mainEl.classList.toggle('has-agenda-header', this.activeTab === 'agenda');
      mainEl.classList.toggle('is-todo-view', this.activeTab === 'todo');
    }
    document.body.classList.toggle('is-todo-active', this.activeTab === 'todo');

    document.querySelectorAll('.view-section').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== activeSectionId);
      sec.classList.toggle('active', sec.id === activeSectionId);
    });
  }

  switchTab(tabName) {
    this.activeTab = tabName;
    if (tabName !== 'settings') {
      this.settingsSubpage = null;
    }
    if (tabName !== 'todo') {
      this.todoView?.closeDrawer?.();
      document.body.classList.remove('todo-keyboard-open');
    } else {
      window.scrollTo(0, 0);
    }

    this._syncNavActiveState();
    this._syncVisibleSection();
    this.refreshAll();
  }

  async refreshAll() {
    this._syncNavActiveState();
    this._syncVisibleSection();
    await this._updateCompensationBadge();

    if (this.activeTab === 'agenda') {
      await this.agendaView.render();
    } else if (this.activeTab === 'compensations') {
      await this.compensationsView.render(this.agendaView.anchorDate);
    } else if (this.activeTab === 'todo') {
      await this.todoView.render();
    } else if (this.activeTab === 'settings') {
      if (this.settingsSubpage === 'recurrences') {
        await this.recurrencesView.render();
      } else {
        await this.settingsView.render();
      }
    }
  }

  async _updateCompensationBadge() {
    const logs = await this.repo.getCompensationLogs();
    const pendingCount = logs.filter((l) => l.status === 'pending_review').length;
    const badgeEl = document.getElementById('comp-badge');
    if (pendingCount > 0) {
      badgeEl.textContent = String(pendingCount);
      badgeEl.classList.remove('hidden');
    } else {
      badgeEl.classList.add('hidden');
    }
  }

  _registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new RitmApp();
  app.init();
});
