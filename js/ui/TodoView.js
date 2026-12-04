import { DEFAULT_TODO_LIST_ID, createTodoItem } from '../domain/entities.js';
import { escapeHtml } from './domUtils.js';

const ICONS = {
  lists: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>`,
  listItem: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="9" y1="6" x2="20" y2="6"/><line x1="9" y1="12" x2="20" y2="12"/><line x1="9" y1="18" x2="20" y2="18"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/></svg>`,
  send: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>`,
  check: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
  trash: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>`,
  trashSmall: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
  close: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  edit: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>`,
  plus: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  chevron: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>`
};

export class TodoView {
  constructor({ container, repo, modal, showToast }) {
    this.container = container;
    this.repo = repo;
    this.modal = modal;
    this.showToast = showToast;

    this.activeListId = DEFAULT_TODO_LIST_ID;
    this.drawerOpen = false;
    this.completedExpanded = true;
    this._shellMounted = false;
    this._activeListLoaded = false;
    this._submitting = false;
    this._renderSeq = 0;
    this._editingItemId = null;
    this._editingHeader = false;
    this._cancelHeaderEditFn = null;
    this._creatingList = false;
    this._deletingIds = new Set();
    this._togglingIds = new Set();
    this._virtualKeyboardOpen = false;
    this._blurSyncTimers = [];
    this._listsCache = [];
    this._allItemsCache = [];
    this._vvHandler = null;
    this._escHandler = null;
  }

  async _setActiveList(listId) {
    this.activeListId = listId;
    await this.repo.saveSettings({ active_todo_list_id: listId });
  }

  async render({ force = false, resetScroll = false } = {}) {
    if ((this._editingItemId || this._editingHeader) && !force) return;
    if (force && this._editingHeader && this._cancelHeaderEditFn) {
      this._cancelHeaderEditFn();
    }
    this._ensureShell();

    const seq = ++this._renderSeq;
    const queries = [
      this.repo.getTodoLists(),
      this.repo.getTodoItems()
    ];
    if (!this._activeListLoaded) {
      queries.push(this.repo.getSettings());
    }

    const [lists, allItems, settings] = await Promise.all(queries);
    if (seq !== this._renderSeq) return;
    if ((this._editingItemId || this._editingHeader) && !force) return;

    if (!this._activeListLoaded) {
      this.activeListId = settings?.active_todo_list_id || DEFAULT_TODO_LIST_ID;
      this.completedExpanded = settings?.todo_completed_expanded !== false;
      this._activeListLoaded = true;
    }

    this._listsCache = lists;
    this._allItemsCache = allItems;

    if (!lists.some((l) => l.id === this.activeListId)) {
      const fallbackId = lists[0]?.id || DEFAULT_TODO_LIST_ID;
      await this._setActiveList(fallbackId);
      if (seq !== this._renderSeq) return;
    }

    const scrollArea = this.container.querySelector('#todo-scroll-area');
    const prevScrollTop = scrollArea ? scrollArea.scrollTop : 0;

    const activeList = lists.find((l) => l.id === this.activeListId) || lists[0];
    const listItems = allItems.filter(
      (item) => item.list_id === activeList.id && !this._deletingIds.has(item.id)
    );
    const pendingItems = listItems.filter((item) => !item.completed);
    const completedItems = listItems.filter((item) => item.completed);

    this._renderHeader(activeList, pendingItems.length, completedItems.length);
    this._renderLists(pendingItems, completedItems);
    this._renderDrawerLists(lists, allItems);
    this._syncDrawerState();
    this._syncSubmitButtonState();

    if (scrollArea) {
      scrollArea.scrollTop = resetScroll ? 0 : prevScrollTop;
    }
  }

  _ensureShell() {
    if (this._shellMounted && this.container.querySelector('.todo-view-shell')) return;
    this._shellMounted = true;

    this.container.innerHTML = `
      <div class="todo-view-shell">
        <header class="todo-header">
          <div class="todo-header-title-wrap">
            <div class="todo-header-title-left">
              <button
                type="button"
                class="todo-drawer-trigger"
                id="todo-drawer-trigger"
                aria-label="Abrir listas de tarefas"
                aria-expanded="false"
                aria-controls="todo-drawer"
              >
                ${ICONS.lists}
              </button>
              <h1 class="view-title todo-list-title" id="todo-current-list-title"></h1>
              <button
                type="button"
                class="todo-header-rename-btn"
                id="todo-rename-active-list"
                aria-label="Renomear lista atual"
                title="Renomear lista"
              >${ICONS.edit}</button>
            </div>
            <span class="todo-list-count" id="todo-current-list-count"></span>
          </div>
        </header>

        <div class="todo-scroll-area" id="todo-scroll-area">
          <div class="todo-items-list" id="todo-active-list"></div>

          <section class="todo-completed-section hidden" id="todo-completed-section" aria-label="Tarefas concluídas">
            <button
              type="button"
              class="todo-completed-toggle"
              id="todo-completed-toggle"
              aria-expanded="true"
              aria-controls="todo-completed-list"
            >
              <span class="todo-completed-chevron" aria-hidden="true">${ICONS.chevron}</span>
              <span id="todo-completed-label">Concluídas · 0</span>
            </button>
            <div class="todo-items-list todo-completed-list" id="todo-completed-list"></div>
          </section>

          <div class="todo-empty-state hidden" id="todo-empty-state">
            <p class="empty-state-title">Nenhuma tarefa nesta lista</p>
            <p class="empty-state-desc">Digite abaixo para adicionar sua primeira tarefa rapidamente.</p>
          </div>
        </div>

        <div class="todo-composer-bar" id="todo-composer-bar">
          <form class="todo-composer-form" id="todo-composer-form">
            <input
              type="text"
              class="todo-composer-input"
              id="todo-new-input"
              maxlength="240"
              autocomplete="off"
              enterkeyhint="done"
              placeholder="Adicionar tarefa..."
              aria-label="Nova tarefa"
            />
            <button
              type="submit"
              class="todo-composer-submit"
              id="todo-composer-submit"
              aria-label="Adicionar tarefa"
              disabled
            >
              ${ICONS.send}
            </button>
          </form>
        </div>

        <div class="todo-drawer-backdrop hidden" id="todo-drawer-backdrop" aria-hidden="true"></div>
        <aside class="todo-drawer" id="todo-drawer" aria-label="Listas de tarefas" aria-hidden="true" inert>
          <div class="todo-drawer-header">
            <h2 class="todo-drawer-title">Minhas Listas</h2>
            <button type="button" class="btn-icon todo-drawer-close" id="todo-drawer-close" aria-label="Fechar menu de listas">
              ${ICONS.close}
            </button>
          </div>
          <div class="todo-drawer-list" id="todo-drawer-list"></div>
          <form class="todo-drawer-new-form" id="todo-drawer-new-form">
            <span class="todo-drawer-new-icon" aria-hidden="true">${ICONS.plus}</span>
            <input
              type="text"
              class="todo-drawer-new-input"
              id="todo-drawer-new-input"
              maxlength="80"
              autocomplete="off"
              enterkeyhint="done"
              placeholder="Nova lista..."
              aria-label="Criar nova lista"
            />
            <button
              type="submit"
              class="todo-drawer-new-save"
              id="todo-drawer-new-save"
              aria-label="Salvar nova lista"
              disabled
            >${ICONS.check}</button>
          </form>
        </aside>
      </div>
    `;

    this._bindShellEvents();
  }

  _bindShellEvents() {
    const shell = this.container.querySelector('.todo-view-shell');
    const input = this.container.querySelector('#todo-new-input');
    const form = this.container.querySelector('#todo-composer-form');
    const submitBtn = this.container.querySelector('#todo-composer-submit');
    const renameActiveBtn = this.container.querySelector('#todo-rename-active-list');
    const triggerBtn = this.container.querySelector('#todo-drawer-trigger');
    const backdrop = this.container.querySelector('#todo-drawer-backdrop');
    const closeDrawerBtn = this.container.querySelector('#todo-drawer-close');
    const drawerNewForm = this.container.querySelector('#todo-drawer-new-form');
    const drawerNewInput = this.container.querySelector('#todo-drawer-new-input');
    const drawerNewSave = this.container.querySelector('#todo-drawer-new-save');
    const completedToggle = this.container.querySelector('#todo-completed-toggle');

    input.addEventListener('input', () => this._syncSubmitButtonState());

    input.addEventListener('focus', () => {
      const scrollArea = this.container.querySelector('#todo-scroll-area');
      if (scrollArea) scrollArea.scrollTop = 0;
      window.scrollTo(0, 0);
      this._updateKeyboardViewport();
      this._scheduleViewportSync([80, 260]);
    });

    input.addEventListener('blur', () => {
      this._virtualKeyboardOpen = false;
      this._updateKeyboardViewport();
      this._scheduleViewportSync([60, 220, 380]);
    });

    if (shell) {
      shell.addEventListener('pointerdown', (e) => {
        const activeEl = document.activeElement;
        if (
          activeEl === input &&
          !e.target.closest('.todo-composer-form') &&
          !e.target.closest('.todo-drawer') &&
          !e.target.closest('.todo-drawer-trigger')
        ) {
          input.blur();
          this._virtualKeyboardOpen = false;
          this._updateKeyboardViewport();
          this._scheduleViewportSync([80, 260]);
        } else if (
          activeEl &&
          activeEl.classList?.contains('todo-inline-input') &&
          !e.target.closest('.todo-item-card.is-editing')
        ) {
          activeEl.blur();
        } else if (
          activeEl &&
          activeEl.classList?.contains('todo-header-title-input') &&
          !e.target.closest('.todo-header-title-left')
        ) {
          activeEl.blur();
        }
      });
    }

    if (submitBtn) {
      submitBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this._submitting) return;
      const rawTitle = input.value.trim();
      if (!rawTitle) return;

      this._submitting = true;
      try {
        const item = createTodoItem({
          list_id: this.activeListId,
          title: rawTitle
        });
        await this.repo.saveTodoItem(item);
        await this._setActiveList(this.activeListId);
        input.value = '';
        this._syncSubmitButtonState();
        this._virtualKeyboardOpen = false;
        input.blur();
        this._updateKeyboardViewport();
        this._scheduleViewportSync([80, 280]);
        await this.render({ resetScroll: true });
      } catch (err) {
        this.showToast(err?.message || 'Não foi possível criar a tarefa.');
      } finally {
        this._submitting = false;
      }
    });

    if (renameActiveBtn) {
      renameActiveBtn.addEventListener('click', () => {
        if (this._editingHeader) return;
        const activeList = this._listsCache.find((l) => l.id === this.activeListId) || this._listsCache[0];
        if (activeList) this._startHeaderTitleEdit(activeList);
      });
    }

    triggerBtn.addEventListener('click', () => {
      if (this.drawerOpen) this.closeDrawer();
      else this.openDrawer();
    });

    backdrop.addEventListener('click', () => this.closeDrawer());
    closeDrawerBtn.addEventListener('click', () => this.closeDrawer());

    if (drawerNewInput && drawerNewSave && drawerNewForm) {
      drawerNewInput.addEventListener('input', () => {
        drawerNewSave.disabled = drawerNewInput.value.trim().length === 0;
      });
      drawerNewSave.addEventListener('pointerdown', (e) => {
        e.preventDefault();
      });
      drawerNewInput.addEventListener('focus', () => {
        this._updateKeyboardViewport();
        this._scheduleViewportSync([80, 260]);
      });
      drawerNewInput.addEventListener('blur', () => {
        this._virtualKeyboardOpen = false;
        this._updateKeyboardViewport();
        this._scheduleViewportSync([60, 220, 380]);
      });
      drawerNewForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (this._creatingList) return;
        const name = drawerNewInput.value.trim();
        if (!name) return;

        this._creatingList = true;
        try {
          const created = await this.repo.saveTodoList({ name });
          await this._setActiveList(created.id);
          drawerNewInput.value = '';
          drawerNewSave.disabled = true;
          this._virtualKeyboardOpen = false;
          drawerNewInput.blur();
          this.closeDrawer();
          this._updateKeyboardViewport();
          this._scheduleViewportSync([80, 280]);
          this.showToast(`Lista "${created.name}" criada.`);
          await this.render({ resetScroll: true });
        } catch (err) {
          this.showToast(err?.message || 'Não foi possível criar a lista.');
        } finally {
          this._creatingList = false;
        }
      });
    }

    completedToggle.addEventListener('click', async () => {
      this.completedExpanded = !this.completedExpanded;
      this._syncCompletedAccordion();
      try {
        await this.repo.saveSettings({ todo_completed_expanded: this.completedExpanded });
      } catch (err) {
        this.showToast(err?.message || 'Não foi possível salvar a preferência.');
      }
    });

    if (!this._escHandler) {
      this._escHandler = (e) => {
        if (e.key === 'Escape' && this.drawerOpen && !document.body.classList.contains('modal-open')) {
          this.closeDrawer();
        }
      };
      document.addEventListener('keydown', this._escHandler);
    }

    if (window.visualViewport && !this._vvHandler) {
      this._vvHandler = () => this._updateKeyboardViewport();
      window.visualViewport.addEventListener('resize', this._vvHandler, { passive: true });
      window.visualViewport.addEventListener('scroll', this._vvHandler, { passive: true });
    }
  }

  _clearBlurSyncTimers() {
    while (this._blurSyncTimers.length > 0) {
      clearTimeout(this._blurSyncTimers.pop());
    }
  }

  _scheduleViewportSync(delays = [60, 220, 380]) {
    this._clearBlurSyncTimers();
    for (const ms of delays) {
      const id = setTimeout(() => {
        this._updateKeyboardViewport();
      }, ms);
      this._blurSyncTimers.push(id);
    }
  }

  _updateKeyboardViewport() {
    const shell = this.container.querySelector('.todo-view-shell');
    const input = this.container.querySelector('#todo-new-input');
    const drawerNewInput = this.container.querySelector('#todo-drawer-new-input');
    if (!shell) return;

    const isTodoVisible =
      !this.container.classList.contains('hidden') &&
      !document.body.classList.contains('modal-open');

    if (!isTodoVisible) {
      shell.style.setProperty('--todo-keyboard-offset', '0px');
      shell.classList.remove('is-composer-focused');
      document.documentElement.style.removeProperty('--todo-vv-height');
      document.documentElement.style.removeProperty('--todo-vv-offset-top');
      document.body.classList.remove('todo-keyboard-open', 'todo-composer-focused', 'todo-inline-editing');
      this._virtualKeyboardOpen = false;
      return;
    }

    const vv = window.visualViewport;
    let keyboardOffset = 0;
    if (vv) {
      keyboardOffset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    }

    if (keyboardOffset > 120) {
      this._virtualKeyboardOpen = true;
    } else if (this._virtualKeyboardOpen && keyboardOffset < 40) {
      this._virtualKeyboardOpen = false;
      const cur = document.activeElement;
      if (
        cur === input ||
        cur === drawerNewInput ||
        cur?.classList?.contains('todo-inline-input') ||
        cur?.classList?.contains('todo-header-title-input')
      ) {
        cur.blur();
      }
    }

    const activeEl = document.activeElement;
    const isComposerFocused = activeEl === input;
    const isCardInlineEditing = Boolean(activeEl && activeEl.classList?.contains('todo-inline-input'));
    const isHeaderEditing = Boolean(activeEl && activeEl.classList?.contains('todo-header-title-input'));
    const isDrawerNewFocused = activeEl === drawerNewInput;
    const isInlineEditing = isCardInlineEditing || isHeaderEditing;
    const isInputFocused = isComposerFocused || isInlineEditing || isDrawerNewFocused;
    const isKeyboardOpen = isInputFocused || (this._virtualKeyboardOpen && keyboardOffset > 120);

    if (vv && isKeyboardOpen) {
      document.documentElement.style.setProperty('--todo-vv-height', `${Math.round(vv.height)}px`);
      document.documentElement.style.setProperty('--todo-vv-offset-top', `${Math.round(vv.offsetTop)}px`);
    } else {
      document.documentElement.style.removeProperty('--todo-vv-height');
      document.documentElement.style.removeProperty('--todo-vv-offset-top');
    }

    shell.style.setProperty('--todo-keyboard-offset', `${isKeyboardOpen ? Math.round(keyboardOffset) : 0}px`);
    shell.classList.toggle('is-composer-focused', isComposerFocused);
    document.body.classList.toggle('todo-keyboard-open', isKeyboardOpen);
    document.body.classList.toggle('todo-composer-focused', isComposerFocused);
    document.body.classList.toggle('todo-inline-editing', isInlineEditing);
  }

  deactivate() {
    this._clearBlurSyncTimers();
    this.closeDrawer();
    if (this._editingHeader && this._cancelHeaderEditFn) {
      this._cancelHeaderEditFn();
    }

    const newInput = this.container.querySelector('#todo-new-input');
    const inlineInput = this.container.querySelector('.todo-inline-input');
    const drawerInput = this.container.querySelector('#todo-drawer-new-input');
    if (document.activeElement === newInput) newInput?.blur();
    if (document.activeElement === inlineInput) inlineInput?.blur();
    if (document.activeElement === drawerInput) drawerInput?.blur();

    this._virtualKeyboardOpen = false;
    this._editingItemId = null;
    this._editingHeader = false;
    this._cancelHeaderEditFn = null;

    const shell = this.container.querySelector('.todo-view-shell');
    if (shell) {
      shell.style.setProperty('--todo-keyboard-offset', '0px');
      shell.classList.remove('is-composer-focused');
    }
    document.documentElement.style.removeProperty('--todo-vv-height');
    document.documentElement.style.removeProperty('--todo-vv-offset-top');
    document.body.classList.remove('todo-keyboard-open', 'todo-composer-focused', 'todo-inline-editing');
  }

  destroy() {
    this.deactivate();
    if (this._escHandler) {
      document.removeEventListener('keydown', this._escHandler);
      this._escHandler = null;
    }
    if (window.visualViewport && this._vvHandler) {
      window.visualViewport.removeEventListener('resize', this._vvHandler);
      window.visualViewport.removeEventListener('scroll', this._vvHandler);
      this._vvHandler = null;
    }
  }

  _syncSubmitButtonState() {
    const input = this.container.querySelector('#todo-new-input');
    const submitBtn = this.container.querySelector('#todo-composer-submit');
    if (!input || !submitBtn) return;
    const hasText = input.value.trim().length > 0;
    submitBtn.disabled = !hasText;
  }

  openDrawer() {
    this.container.querySelector('#todo-new-input')?.blur();
    this.container.querySelector('.todo-inline-input')?.blur();
    this.container.querySelector('.todo-header-title-input')?.blur();
    this._virtualKeyboardOpen = false;
    this._updateKeyboardViewport();

    this.drawerOpen = true;
    this._syncDrawerState();
    const closeBtn = this.container.querySelector('#todo-drawer-close');
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  }

  closeDrawer() {
    if (!this.drawerOpen) return;
    const drawerNewInput = this.container.querySelector('#todo-drawer-new-input');
    if (drawerNewInput && document.activeElement === drawerNewInput) {
      drawerNewInput.blur();
      this._virtualKeyboardOpen = false;
      this._updateKeyboardViewport();
    }
    this.drawerOpen = false;
    this._syncDrawerState();
  }

  _syncDrawerState() {
    const drawer = this.container.querySelector('#todo-drawer');
    const backdrop = this.container.querySelector('#todo-drawer-backdrop');
    const trigger = this.container.querySelector('#todo-drawer-trigger');
    if (!drawer || !backdrop || !trigger) return;

    drawer.classList.toggle('is-open', this.drawerOpen);
    drawer.setAttribute('aria-hidden', String(!this.drawerOpen));
    drawer.inert = !this.drawerOpen;

    backdrop.classList.toggle('hidden', !this.drawerOpen);
    backdrop.classList.toggle('is-open', this.drawerOpen);
    backdrop.setAttribute('aria-hidden', String(!this.drawerOpen));

    trigger.setAttribute('aria-expanded', String(this.drawerOpen));
  }

  _renderHeader(activeList, pendingCount, completedCount) {
    const titleEl = this.container.querySelector('#todo-current-list-title');
    const countEl = this.container.querySelector('#todo-current-list-count');
    if (titleEl) {
      titleEl.textContent = activeList ? activeList.name : 'Tarefas';
    }
    if (countEl) {
      const total = pendingCount + completedCount;
      countEl.textContent = total > 0 ? `${pendingCount} pendente${pendingCount === 1 ? '' : 's'}` : '';
    }
  }

  _renderLists(pendingItems, completedItems) {
    const activeListEl = this.container.querySelector('#todo-active-list');
    const completedSectionEl = this.container.querySelector('#todo-completed-section');
    const completedListEl = this.container.querySelector('#todo-completed-list');
    const completedLabelEl = this.container.querySelector('#todo-completed-label');
    const emptyEl = this.container.querySelector('#todo-empty-state');

    if (!activeListEl || !completedSectionEl || !completedListEl || !emptyEl) return;

    activeListEl.innerHTML = '';
    completedListEl.innerHTML = '';

    for (const item of pendingItems) {
      activeListEl.appendChild(this._buildTodoRow(item));
    }

    if (completedItems.length > 0) {
      completedSectionEl.classList.remove('hidden');
      if (completedLabelEl) {
        completedLabelEl.textContent = `Concluídas · ${completedItems.length}`;
      }
      for (const item of completedItems) {
        completedListEl.appendChild(this._buildTodoRow(item));
      }
      this._syncCompletedAccordion();
    } else {
      completedSectionEl.classList.add('hidden');
    }

    const isTotallyEmpty = pendingItems.length === 0 && completedItems.length === 0;
    emptyEl.classList.toggle('hidden', !isTotallyEmpty);
  }

  _syncCompletedAccordion() {
    const toggle = this.container.querySelector('#todo-completed-toggle');
    const list = this.container.querySelector('#todo-completed-list');
    if (!toggle || !list) return;
    toggle.setAttribute('aria-expanded', String(this.completedExpanded));
    toggle.classList.toggle('is-collapsed', !this.completedExpanded);
    list.classList.toggle('hidden', !this.completedExpanded);
  }

  _buildTodoRow(item) {
    const shell = document.createElement('div');
    shell.className = `todo-swipe-shell ${item.completed ? 'is-completed' : ''}`;
    shell.dataset.todoId = item.id;

    shell.innerHTML = `
      <div class="todo-swipe-bg" aria-hidden="true">
        <span class="todo-swipe-icon is-left">${ICONS.trash}</span>
        <span class="todo-swipe-icon is-right">${ICONS.trash}</span>
      </div>
      <div class="todo-item-card" tabindex="0">
        <span class="todo-item-title">${escapeHtml(item.title)}</span>
        <button
          type="button"
          class="todo-check-btn ${item.completed ? 'is-checked' : ''}"
          role="checkbox"
          aria-checked="${item.completed}"
          aria-label="Marcar '${escapeHtml(item.title)}' como ${item.completed ? 'pendente' : 'concluída'}"
        >
          <span class="todo-check-circle">${item.completed ? ICONS.check : ''}</span>
        </button>
      </div>
    `;

    const card = shell.querySelector('.todo-item-card');
    const checkBtn = shell.querySelector('.todo-check-btn');

    checkBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    checkBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (card.classList.contains('is-editing') || this._togglingIds.has(item.id)) return;
      this._togglingIds.add(item.id);
      try {
        await this.repo.toggleTodoItem(item.id);
        await this._setActiveList(this.activeListId);
        await this.render();
      } catch (err) {
        this.showToast(err?.message || 'Não foi possível atualizar a tarefa.');
      } finally {
        this._togglingIds.delete(item.id);
      }
    });

    card.addEventListener('keydown', async (e) => {
      if (card.classList.contains('is-editing') || e.target !== card) return;
      if (e.key === 'Delete') {
        e.preventDefault();
        if (this._deletingIds.has(item.id)) return;
        await this._animateAndDelete(shell, card, item, 1);
      } else if (e.key === 'Enter' || e.key === 'F2') {
        e.preventDefault();
        this._startInlineEdit(shell, card, item);
      }
    });

    this._bindSwipeToDelete(shell, card, item);
    return shell;
  }

  _bindSwipeToDelete(shell, card, item) {
    const LONG_PRESS_MS = 380;
    const PRESS_VISUAL_DELAY_MS = 100;
    const MOVE_CANCEL_PX = 10;
    const bg = shell.querySelector('.todo-swipe-bg');

    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let prevX = 0;
    let lastTime = 0;
    let prevTime = 0;
    let lockedAxis = null;
    let activePointerId = null;
    let armedNotified = false;
    let deleting = false;
    let pressVisualTimer = null;
    let longPressTimer = null;
    let inlineInputFromLongPress = null;
    let suppressNextClick = false;

    const clearLongPress = () => {
      if (pressVisualTimer !== null) {
        clearTimeout(pressVisualTimer);
        pressVisualTimer = null;
      }
      if (longPressTimer !== null) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
      }
      card.classList.remove('is-pressing');
    };

    const resetCard = () => {
      shell.classList.remove('is-swiping', 'is-swiping-left', 'is-swiping-right', 'is-armed');
      card.style.transition = 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)';
      card.style.transform = 'translate3d(0, 0, 0)';
      if (bg) {
        bg.style.transition = 'opacity 200ms ease';
        bg.style.opacity = '0';
      }
      armedNotified = false;
    };

    card.addEventListener('contextmenu', (e) => {
      if (!card.classList.contains('is-editing')) {
        e.preventDefault();
      }
    });

    card.addEventListener(
      'click',
      (e) => {
        if (suppressNextClick) {
          suppressNextClick = false;
          if (!e.target.closest('.todo-inline-input') && !e.target.closest('.todo-inline-save-btn')) {
            e.preventDefault();
            e.stopPropagation();
          }
        }
      },
      true
    );

    card.addEventListener('pointerdown', (e) => {
      if (deleting || card.classList.contains('is-editing')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (
        e.target.closest('.todo-check-btn') ||
        e.target.closest('.todo-inline-input') ||
        e.target.closest('.todo-inline-save-btn')
      ) {
        return;
      }

      activePointerId = e.pointerId;
      const now = performance.now();
      startX = e.clientX;
      startY = e.clientY;
      lastX = e.clientX;
      prevX = e.clientX;
      lastTime = now;
      prevTime = now;
      lockedAxis = null;
      armedNotified = false;
      inlineInputFromLongPress = null;
      suppressNextClick = false;

      clearLongPress();
      pressVisualTimer = setTimeout(() => {
        pressVisualTimer = null;
        if (activePointerId !== null && lockedAxis === null) {
          card.classList.add('is-pressing');
        }
      }, PRESS_VISUAL_DELAY_MS);

      longPressTimer = setTimeout(() => {
        longPressTimer = null;
        clearLongPress();
        lockedAxis = 'edit';
        suppressNextClick = true;
        if (navigator.vibrate) {
          try {
            navigator.vibrate(12);
          } catch (_) {
            // Vibração opcional não suportada
          }
        }
        inlineInputFromLongPress = this._startInlineEdit(shell, card, item);
      }, LONG_PRESS_MS);
    });

    card.addEventListener('pointermove', (e) => {
      if (deleting || lockedAxis === 'edit' || e.pointerId !== activePointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (lockedAxis === null) {
        const dist = Math.hypot(dx, dy);
        if (dist < MOVE_CANCEL_PX) return;
        clearLongPress();
        if (Math.abs(dx) >= 8 && Math.abs(dx) > Math.abs(dy) * 1.1) {
          lockedAxis = 'x';
          card.setPointerCapture?.(e.pointerId);
          shell.classList.add('is-swiping');
        } else {
          lockedAxis = 'y';
          activePointerId = null;
          return;
        }
      }

      if (lockedAxis !== 'x') return;

      const now = performance.now();
      if (now - lastTime >= 16) {
        prevX = lastX;
        prevTime = lastTime;
        lastX = e.clientX;
        lastTime = now;
      } else {
        lastX = e.clientX;
      }

      const cardWidth = Math.max(card.offsetWidth, 240);
      const threshold = Math.min(108, cardWidth * 0.33);
      const absDx = Math.abs(dx);
      const progress = Math.min(1, absDx / threshold);

      card.style.transition = 'none';
      card.style.transform = `translate3d(${dx}px, 0, 0)`;

      shell.classList.toggle('is-swiping-left', dx < 0);
      shell.classList.toggle('is-swiping-right', dx > 0);
      if (bg) {
        bg.style.transition = 'none';
        bg.style.opacity = String(Math.max(0.25, progress));
      }

      const isArmed = absDx >= threshold;
      shell.classList.toggle('is-armed', isArmed);
      if (isArmed && !armedNotified) {
        armedNotified = true;
        if (navigator.vibrate) {
          try {
            navigator.vibrate(10);
          } catch (_) {
            // Vibração opcional não suportada
          }
        }
      } else if (!isArmed) {
        armedNotified = false;
      }
    });

    const finishGesture = async (e) => {
      clearLongPress();
      if (lockedAxis === 'edit' && e.pointerId === activePointerId) {
        activePointerId = null;
        lockedAxis = null;
        if (inlineInputFromLongPress && document.activeElement !== inlineInputFromLongPress) {
          inlineInputFromLongPress.focus({ preventScroll: true });
          const len = inlineInputFromLongPress.value.length;
          try {
            inlineInputFromLongPress.setSelectionRange(len, len);
          } catch (_) {
            // Seleção de cursor opcional
          }
        }
        inlineInputFromLongPress = null;
        setTimeout(() => {
          suppressNextClick = false;
        }, 120);
        return;
      }

      if (deleting || e.pointerId !== activePointerId) return;
      const axis = lockedAxis;
      const dx = lastX - startX;
      const dt = Math.max(16, performance.now() - prevTime);
      const velocity = (lastX - prevX) / dt;
      activePointerId = null;
      lockedAxis = null;

      if (axis !== 'x') return;

      const cardWidth = Math.max(card.offsetWidth, 240);
      const threshold = Math.min(108, cardWidth * 0.33);
      const draggedPast = Math.abs(dx) >= threshold && velocity * dx >= -0.18;
      const quickFlick = Math.abs(dx) > 46 && Math.abs(velocity) > 0.45 && Math.sign(velocity) === Math.sign(dx);

      if (draggedPast || quickFlick) {
        deleting = true;
        await this._animateAndDelete(shell, card, item, dx < 0 ? -1 : 1);
      } else {
        resetCard();
      }
    };

    card.addEventListener('pointerup', finishGesture);
    card.addEventListener('pointercancel', (e) => {
      clearLongPress();
      if (e.pointerId !== activePointerId) return;
      const axis = lockedAxis;
      activePointerId = null;
      lockedAxis = null;
      inlineInputFromLongPress = null;
      if (axis === 'x' && !deleting) resetCard();
    });
    card.addEventListener('pointerleave', (e) => {
      if (e.pointerId !== activePointerId || lockedAxis === 'x' || lockedAxis === 'edit') return;
      clearLongPress();
    });
    card.addEventListener('lostpointercapture', (e) => {
      if (e.pointerId !== activePointerId || lockedAxis !== 'x' || deleting) return;
      activePointerId = null;
      lockedAxis = null;
      resetCard();
    });
  }

  _startInlineEdit(shell, card, item) {
    if (card.classList.contains('is-editing')) return null;
    const titleEl = card.querySelector('.todo-item-title');
    if (!titleEl) return null;

    this._editingItemId = item.id;

    const input = document.createElement('textarea');
    input.rows = 1;
    input.className = 'todo-inline-input';
    input.maxLength = 240;
    input.autocomplete = 'off';
    input.enterKeyHint = 'done';
    input.setAttribute('aria-label', 'Editar título da tarefa');
    input.value = item.title || '';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'todo-inline-save-btn';
    saveBtn.setAttribute('aria-label', 'Salvar alteração');
    saveBtn.title = 'Salvar';
    saveBtn.innerHTML = ICONS.check;

    const autoResize = () => {
      input.style.height = 'auto';
      input.style.height = `${input.scrollHeight}px`;
    };

    card.classList.add('is-editing');
    shell.classList.add('is-editing');
    titleEl.replaceWith(input);
    const checkBtn = card.querySelector('.todo-check-btn');
    if (checkBtn) card.insertBefore(saveBtn, checkBtn);
    else card.appendChild(saveBtn);

    let settled = false;
    const cleanupEditState = () => {
      if (this._editingItemId === item.id) {
        this._editingItemId = null;
      }
      this._virtualKeyboardOpen = false;
      document.body.classList.remove('todo-inline-editing');
    };

    const restoreDisplay = () => {
      saveBtn.remove();
      input.replaceWith(titleEl);
      card.classList.remove('is-editing');
      shell.classList.remove('is-editing');
      cleanupEditState();
      this._updateKeyboardViewport();
      this._scheduleViewportSync([60, 220, 360]);
    };

    const commitEdit = async () => {
      if (settled) return;
      settled = true;
      const nextTitle = input.value.trim();
      if (document.activeElement === input) {
        input.blur();
      }
      if (!nextTitle || nextTitle === item.title) {
        restoreDisplay();
        return;
      }

      cleanupEditState();
      try {
        await this.repo.saveTodoItem({ ...item, title: nextTitle });
        await this._setActiveList(this.activeListId);
        await this.render({ force: true });
      } catch (err) {
        this.showToast(err?.message || 'Não foi possível salvar a tarefa.');
        await this.render({ force: true });
      } finally {
        this._updateKeyboardViewport();
        this._scheduleViewportSync([60, 220, 360]);
      }
    };

    const cancelEdit = () => {
      if (settled) return;
      settled = true;
      if (document.activeElement === input) {
        input.blur();
      }
      restoreDisplay();
    };

    saveBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    saveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      commitEdit();
    });

    input.addEventListener('pointerdown', (e) => e.stopPropagation());
    input.addEventListener('input', autoResize);
    input.addEventListener('focus', () => {
      document.body.classList.add('todo-inline-editing');
      this._updateKeyboardViewport();
    });
    input.addEventListener('keydown', async (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        await commitEdit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancelEdit();
      }
    });
    input.addEventListener('blur', () => {
      if (!settled) {
        commitEdit();
      } else {
        this._updateKeyboardViewport();
        this._scheduleViewportSync([60, 220, 360]);
      }
    });

    autoResize();
    input.focus({ preventScroll: true });
    const len = input.value.length;
    try {
      input.setSelectionRange(len, len);
    } catch (_) {
      // Seleção de cursor opcional
    }
    document.body.classList.add('todo-inline-editing');
    this._updateKeyboardViewport();
    card.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    return input;
  }

  async _animateAndDelete(shell, card, item, direction = 1) {
    this._deletingIds.add(item.id);
    try {
      const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!reduced) {
        const bg = shell.querySelector('.todo-swipe-bg');
        if (bg) bg.style.opacity = '1';
        shell.classList.add('is-swiping', direction < 0 ? 'is-swiping-left' : 'is-swiping-right', 'is-armed');
        card.style.transition = 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)';
        card.style.transform = `translate3d(${direction * 108}%, 0, 0)`;

        await new Promise((r) => setTimeout(r, 180));
        const h = shell.offsetHeight;
        shell.style.maxHeight = `${h}px`;
        void shell.offsetHeight;
        shell.classList.add('is-collapsing');
        shell.style.maxHeight = '0px';
        await new Promise((r) => setTimeout(r, 180));
      }

      const removed = await this.repo.deleteTodoItem(item.id);
      this._deletingIds.delete(item.id);
      await this.render();

      if (removed) {
        this.showToast('Tarefa excluída.', 'Desfazer', async () => {
          await this.repo.saveTodoItem(removed);
          await this.render();
        });
      }
    } finally {
      this._deletingIds.delete(item.id);
    }
  }

  _renderDrawerLists(lists, allItems) {
    const listContainer = this.container.querySelector('#todo-drawer-list');
    if (!listContainer) return;
    listContainer.innerHTML = '';

    for (const list of lists) {
      const pendingCount = allItems.filter((i) => i.list_id === list.id && !i.completed).length;
      const isActive = list.id === this.activeListId;

      const row = document.createElement('div');
      row.className = `todo-drawer-row ${isActive ? 'is-active' : ''}`;

      const selectBtn = document.createElement('button');
      selectBtn.type = 'button';
      selectBtn.className = 'todo-drawer-item';
      selectBtn.setAttribute('aria-current', isActive ? 'true' : 'false');
      selectBtn.innerHTML = `
        <span class="todo-drawer-item-icon">${ICONS.listItem}</span>
        <span class="todo-drawer-item-name">${escapeHtml(list.name)}</span>
        <span class="todo-drawer-item-count">${pendingCount > 0 ? pendingCount : ''}</span>
      `;
      selectBtn.addEventListener('click', async () => {
        await this._setActiveList(list.id);
        this.closeDrawer();
        await this.render({ resetScroll: true });
      });
      row.appendChild(selectBtn);

      if (!list.is_default && list.id !== DEFAULT_TODO_LIST_ID && lists.length > 1) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'todo-drawer-del-btn';
        delBtn.setAttribute('aria-label', `Excluir lista ${list.name}`);
        delBtn.title = 'Excluir lista';
        delBtn.innerHTML = ICONS.trashSmall;
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const countInList = allItems.filter((i) => i.list_id === list.id).length;
          this._confirmDeleteListModal(list, countInList);
        });
        row.appendChild(delBtn);
      }

      listContainer.appendChild(row);
    }
  }

  _startHeaderTitleEdit(activeList) {
    const titleWrap = this.container.querySelector('.todo-header-title-left');
    const titleEl = this.container.querySelector('#todo-current-list-title');
    const renameBtn = this.container.querySelector('#todo-rename-active-list');
    if (!titleWrap || !titleEl || this._editingHeader) return;

    this._editingHeader = true;
    titleWrap.classList.add('is-editing-title');
    if (renameBtn) renameBtn.disabled = true;

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'todo-header-title-input';
    input.maxLength = 80;
    input.autocomplete = 'off';
    input.enterKeyHint = 'done';
    input.setAttribute('aria-label', 'Renomear lista atual');
    input.value = activeList.name || '';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'todo-inline-save-btn';
    saveBtn.setAttribute('aria-label', 'Salvar nome da lista');
    saveBtn.title = 'Salvar';
    saveBtn.innerHTML = ICONS.check;

    titleEl.replaceWith(input);
    titleWrap.appendChild(saveBtn);

    let settled = false;
    const restoreHeader = () => {
      saveBtn.remove();
      if (input.isConnected) {
        input.replaceWith(titleEl);
      } else if (!titleEl.isConnected) {
        titleWrap.appendChild(titleEl);
      }
      titleWrap.classList.remove('is-editing-title');
      if (renameBtn) renameBtn.disabled = false;
      this._editingHeader = false;
      this._cancelHeaderEditFn = null;
      this._virtualKeyboardOpen = false;
      document.body.classList.remove('todo-inline-editing');
      this._updateKeyboardViewport();
      this._scheduleViewportSync([60, 220, 360]);
    };

    const commitHeaderEdit = async () => {
      if (settled) return;
      settled = true;
      const nextName = input.value.trim();
      if (document.activeElement === input) {
        input.blur();
      }
      if (!nextName || nextName === activeList.name) {
        restoreHeader();
        return;
      }

      try {
        const saved = await this.repo.saveTodoList({ id: activeList.id, name: nextName });
        await this._setActiveList(saved.id);
        restoreHeader();
        this.showToast(`Lista "${saved.name}" renomeada.`);
        await this.render({ force: true });
      } catch (err) {
        restoreHeader();
        this.showToast(err?.message || 'Não foi possível renomear a lista.');
        await this.render({ force: true });
      }
    };

    const cancelHeaderEdit = () => {
      if (settled) return;
      settled = true;
      if (document.activeElement === input) {
        input.blur();
      }
      restoreHeader();
    };
    this._cancelHeaderEditFn = cancelHeaderEdit;

    saveBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    saveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      commitHeaderEdit();
    });

    input.addEventListener('pointerdown', (e) => e.stopPropagation());
    input.addEventListener('focus', () => {
      document.body.classList.add('todo-inline-editing');
      this._updateKeyboardViewport();
    });
    input.addEventListener('keydown', async (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        await commitHeaderEdit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancelHeaderEdit();
      }
    });
    input.addEventListener('blur', () => {
      if (!settled) {
        commitHeaderEdit();
      }
    });

    input.focus({ preventScroll: true });
    input.select();
    document.body.classList.add('todo-inline-editing');
    this._updateKeyboardViewport();
  }

  _confirmDeleteListModal(list, itemCount) {
    const wrap = document.createElement('div');
    wrap.className = 'form-grid';
    wrap.innerHTML = `
      <p class="modal-text-body">
        Deseja excluir a lista <strong>${escapeHtml(list.name)}</strong>${itemCount > 0 ? ` e suas <strong>${itemCount}</strong> tarefa(s)` : ''}?
      </p>
      <div class="modal-footer-actions">
        <button type="button" class="btn btn-secondary flex-1" id="todo-del-list-cancel">Cancelar</button>
        <button type="button" class="btn btn-danger flex-1" id="todo-del-list-confirm">Excluir</button>
      </div>
    `;

    wrap.querySelector('#todo-del-list-cancel').addEventListener('click', () => this.modal.close());
    wrap.querySelector('#todo-del-list-confirm').addEventListener('click', async () => {
      try {
        await this.repo.deleteTodoList(list.id);
        if (this.activeListId === list.id) {
          await this._setActiveList(DEFAULT_TODO_LIST_ID);
        }
        this.modal.close();
        this.showToast('Lista excluída.');
        await this.render({ resetScroll: true });
      } catch (err) {
        this.showToast(err?.message || 'Não foi possível excluir a lista.');
      }
    });

    this.modal.open('Excluir Lista', wrap);
  }
}
