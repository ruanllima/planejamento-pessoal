import { createEvent, EVENT_STATUS, SHIFT_ORDER, SHIFTS } from '../domain/entities.js';
import { escapeHtml, renderNormalizedEmoji } from './domUtils.js';
import {
  addDays,
  formatDayMonth,
  formatDayShort,
  getMonthGridDates,
  getMonthName,
  getWeekdayFull,
  getWeekdayLabel,
  getWeekDates,
  inferShiftFromTime,
  isEventInFuture,
  parseDateStr,
  toDateStr
} from '../domain/DateUtils.js';

const ICONS = {
  edit: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>`,
  trash: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>`
};

export class AgendaView {
  constructor({ container, repo, compensationEngine, recurrenceService, modal, onStateChange, showToast }) {
    this.container = container;
    this.repo = repo;
    this.engine = compensationEngine;
    this.recurrenceService = recurrenceService;
    this.modal = modal;
    this.onStateChange = onStateChange;
    this.showToast = showToast;

    this.viewMode = 'week';
    this.lastNonMonthMode = 'week';
    this._prevViewModeForPill = null;
    this.anchorDate = toDateStr(new Date());
    this._scrollToTodayPending = false;
    this._swipeCommitTimer = null;
    this._highlightBarEl = null;
    this._highlightBarCleanup = null;
    this._suppressNextCellClick = false;
    this._latestTodayStr = toDateStr(new Date());
    this._latestDayHighlights = {};

    window.addEventListener('resize', () => {
      this._positionViewModePill();
      this._syncCarouselRestPosition();
      this._closeHighlightBar();
    }, { passive: true });
    window.addEventListener('scroll', () => this._syncScrollTopButton(), { passive: true });
    this._bindContentSwipe();
  }

  setViewMode(nextMode, { animate = true } = {}) {
    if (nextMode === this.viewMode) return;
    this._prevViewModeForPill = animate ? this.viewMode : null;
    this.viewMode = nextMode;
    if (nextMode !== 'month') {
      this.lastNonMonthMode = nextMode;
    }
  }

  async render() {
    this._closeHighlightBar();
    if (this._swipeCommitTimer) {
      clearTimeout(this._swipeCommitTimer);
      this._swipeCommitTimer = null;
    }

    const todayStr = toDateStr(new Date());
    const [categories, settings, dayHighlights] = await Promise.all([
      this.repo.getCategories(),
      this.repo.getSettings(),
      this.repo.getDayHighlights()
    ]);
    this._latestTodayStr = todayStr;
    this._latestDayHighlights = dayHighlights;
    const catMap = new Map(categories.map((c) => [c.id, c]));

    const prevAnchor = this._shiftDateForView(this.anchorDate, -1);
    const nextAnchor = this._shiftDateForView(this.anchorDate, 1);
    const allDates = [
      ...this._getVisibleDatesFor(prevAnchor),
      ...this._getVisibleDatesFor(this.anchorDate),
      ...this._getVisibleDatesFor(nextAnchor)
    ];
    const uniqueDates = [...new Set(allDates)];

    await this.recurrenceService.ensureEventsForRange(uniqueDates);
    const events = await this.repo.getEvents();

    this._ensureShell();
    this._updateHeaderDisplay(todayStr, dayHighlights);

    this.container.querySelectorAll('#view-mode-slider .seg-btn[data-mode]').forEach((btn) => {
      const isActive = btn.dataset.mode === this.viewMode;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });

    this._positionViewModePill();

    const contentEl = this.container.querySelector('#agenda-content');
    if (!contentEl) return;

    contentEl.innerHTML = '';
    const viewport = document.createElement('div');
    viewport.className = 'agenda-carousel-viewport';
    const track = document.createElement('div');
    track.className = 'agenda-carousel-track';

    const panes = [
      { anchor: prevAnchor, isCenter: false },
      { anchor: this.anchorDate, isCenter: true },
      { anchor: nextAnchor, isCenter: false }
    ];

    let centerPaneEl = null;
    for (const item of panes) {
      const paneEl = document.createElement('div');
      paneEl.className = `agenda-carousel-pane ${item.isCenter ? 'is-center' : 'is-neighbor'}`;
      this._renderPaneContent(paneEl, item.anchor, events, categories, catMap, settings, todayStr, dayHighlights);
      if (item.isCenter) centerPaneEl = paneEl;
      track.appendChild(paneEl);
    }

    viewport.appendChild(track);
    contentEl.appendChild(viewport);

    this._syncCarouselRestPosition();
    this._syncScrollTopButton();
    if (centerPaneEl) {
      track.style.setProperty('--center-pane-h', `${Math.max(centerPaneEl.offsetHeight + 16, 320)}px`);
    }

    if (this.viewMode === 'week' && this._scrollToTodayPending && centerPaneEl) {
      this._scrollToTodayPending = false;
      const todayCard = centerPaneEl.querySelector('.day-row-card.is-today');
      if (todayCard) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => this._scrollCardToVisualCenter(todayCard));
        });
      }
    }
  }

  _shiftDateForView(dateStr, direction) {
    if (this.viewMode === 'day') {
      return addDays(dateStr, direction);
    }
    if (this.viewMode === 'week') {
      return addDays(dateStr, direction * 7);
    }
    const d = parseDateStr(dateStr);
    d.setMonth(d.getMonth() + direction);
    return toDateStr(d);
  }

  _getVisibleDatesFor(anchor) {
    if (this.viewMode === 'day') {
      return [anchor];
    }
    if (this.viewMode === 'week') {
      return getWeekDates(anchor);
    }
    const d = parseDateStr(anchor);
    return getMonthGridDates(d.getFullYear(), d.getMonth()).map((x) => x.dateStr);
  }

  _renderPaneContent(paneEl, paneAnchor, events, categories, catMap, settings, todayStr, dayHighlights) {
    if (this.viewMode === 'day') {
      this._renderDayView(paneEl, paneAnchor, events, catMap, settings);
    } else if (this.viewMode === 'week') {
      this._renderWeekView(paneEl, getWeekDates(paneAnchor), events, catMap, settings, todayStr, dayHighlights);
    } else {
      this._renderMonthView(paneEl, paneAnchor, events, categories, catMap, settings, todayStr, dayHighlights);
    }
  }

  _updateHeaderDisplay(todayStr = this._latestTodayStr, dayHighlights = this._latestDayHighlights) {
    const titleEl = this.container.querySelector('.agenda-month-year');
    if (titleEl) {
      titleEl.textContent = this._getFixedMonthYearTitle();
    }
    const coadjuvantsHost = this.container.querySelector('#agenda-coadjuvants-host');
    if (coadjuvantsHost) {
      coadjuvantsHost.innerHTML = this._renderHeaderCoadjuvants(todayStr, dayHighlights);
    }
  }

  _getCarouselStep() {
    const viewport = this.container.querySelector('.agenda-carousel-viewport');
    const track = this.container.querySelector('.agenda-carousel-track');
    const centerPane = track?.querySelector('.agenda-carousel-pane.is-center');
    if (!viewport || !track) return 0;
    const paneWidth = centerPane ? centerPane.offsetWidth : viewport.clientWidth;
    const gap = parseFloat(window.getComputedStyle(track).columnGap || window.getComputedStyle(track).gap) || 0;
    return paneWidth + gap;
  }

  _syncCarouselRestPosition() {
    const track = this.container.querySelector('.agenda-carousel-track');
    const step = this._getCarouselStep();
    if (!track || step <= 0) return;
    track.style.transition = 'none';
    track.style.transform = `translate3d(${-step}px, 0, 0)`;
  }

  _ensureShell() {
    if (this._shellMounted && this.container.querySelector('#agenda-content')) return;
    this._shellMounted = true;
    this.container.innerHTML = `
      <header class="agenda-header-band">
        <div class="agenda-title-line">
          <h1 class="agenda-month-year"></h1>
          <span id="agenda-coadjuvants-host" style="display:contents;"></span>
        </div>

        <div class="agenda-controls-row">
          <div class="segmented-control date-nav-capsule" role="group" aria-label="Navegação de período">
            <button type="button" class="seg-btn seg-nav-arrow" id="nav-prev" aria-label="Período anterior">
              <svg class="date-nav-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="15 18 9 12 15 6"></polyline>
              </svg>
            </button>
            <button type="button" class="seg-btn seg-nav-today" id="nav-today">Hoje</button>
            <button type="button" class="seg-btn seg-nav-arrow" id="nav-next" aria-label="Próximo período">
              <svg class="date-nav-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </button>
          </div>

          <div class="segmented-control view-mode-slider" id="view-mode-slider" role="group" aria-label="Modo de visualização">
            <span class="seg-sliding-pill" aria-hidden="true"></span>
            <button type="button" class="seg-btn" data-mode="day">Dia</button>
            <button type="button" class="seg-btn" data-mode="week">Semana</button>
            <button type="button" class="seg-btn" data-mode="month">Mês</button>
          </div>
        </div>
      </header>

      <div id="agenda-content"></div>
      <button type="button" class="scroll-top-fab" id="agenda-scroll-top" aria-label="Voltar ao topo do calendário" title="Voltar ao topo" aria-hidden="true" tabindex="-1">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="18 15 12 9 6 15"></polyline>
        </svg>
      </button>
    `;
    this._bindHeaderEvents();
    const scrollTopBtn = this.container.querySelector('#agenda-scroll-top');
    if (scrollTopBtn) {
      scrollTopBtn.addEventListener('click', () => {
        const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
      });
    }
  }

  _syncScrollTopButton() {
    const btn = this.container.querySelector('#agenda-scroll-top');
    if (!btn) return;
    const isAgendaVisible = !this.container.classList.contains('hidden');
    const show = isAgendaVisible && window.scrollY > 280;
    btn.classList.toggle('is-visible', show);
    btn.setAttribute('aria-hidden', String(!show));
    btn.tabIndex = show ? 0 : -1;
  }

  _getFixedMonthYearTitle() {
    const d = parseDateStr(this.anchorDate);
    return `${getMonthName(d.getMonth())} ${d.getFullYear()}`;
  }

  _renderHeaderCoadjuvants(todayStr, dayHighlights = {}) {
    if (this.viewMode === 'day') {
      const weekdayFull = getWeekdayFull(this.anchorDate);
      const dayDate = formatDayMonth(this.anchorDate);
      const isToday = this.anchorDate === todayStr;
      const dayHighlight = dayHighlights[this.anchorDate];
      const emojiHtml = dayHighlight
        ? renderNormalizedEmoji(dayHighlight.emoji, 'header-coadjuvant-emoji', 'aria-label="Destaque do dia"')
        : '';
      return `
        <div class="header-coadjuvant-group" aria-live="polite">
          <span class="header-coadjuvant-card">${weekdayFull}</span>
          <span class="header-coadjuvant-card ${isToday ? 'is-today' : ''}">${dayDate}</span>
        </div>
        ${emojiHtml}
      `;
    }

    if (this.viewMode === 'week') {
      const week = getWeekDates(this.anchorDate);
      const startStr = week[0];
      const endStr = week[6];
      const startIsToday = startStr === todayStr;
      const endIsToday = endStr === todayStr;

      return `
        <div class="header-coadjuvant-group" aria-live="polite">
          <span class="header-coadjuvant-card ${startIsToday ? 'is-today' : ''}">${getWeekdayLabel(startStr)} ${formatDayMonth(startStr)}</span>
          <span class="header-coadjuvant-sep" aria-hidden="true">a</span>
          <span class="header-coadjuvant-card ${endIsToday ? 'is-today' : ''}">${getWeekdayLabel(endStr)} ${formatDayMonth(endStr)}</span>
        </div>
      `;
    }

    return '';
  }

  _positionViewModePill() {
    const slider = this.container.querySelector('#view-mode-slider');
    if (!slider) return;
    const pill = slider.querySelector('.seg-sliding-pill');
    const activeBtn = slider.querySelector(`.seg-btn[data-mode="${this.viewMode}"]`);
    if (!pill || !activeBtn) return;

    const prevMode = this._prevViewModeForPill;
    this._prevViewModeForPill = null;
    const prevBtn = prevMode ? slider.querySelector(`.seg-btn[data-mode="${prevMode}"]`) : null;

    if (prevBtn && prevBtn !== activeBtn) {
      pill.classList.remove('is-animated');
      pill.style.width = `${prevBtn.offsetWidth}px`;
      pill.style.transform = `translate3d(${prevBtn.offsetLeft}px, 0, 0)`;
      // Force reflow so browser registers starting position before gliding to activeBtn
      void pill.offsetWidth;
      pill.classList.add('is-animated');
      pill.style.width = `${activeBtn.offsetWidth}px`;
      pill.style.transform = `translate3d(${activeBtn.offsetLeft}px, 0, 0)`;
    } else {
      pill.classList.remove('is-animated');
      pill.style.width = `${activeBtn.offsetWidth}px`;
      pill.style.transform = `translate3d(${activeBtn.offsetLeft}px, 0, 0)`;
    }
  }

  _flashCapsuleButton(btnId) {
    const btn = this.container.querySelector(`#${btnId}`);
    if (!btn) return;
    btn.classList.add('is-pressed');
    setTimeout(() => btn.classList.remove('is-pressed'), 180);
  }

  _scrollCardToVisualCenter(cardEl) {
    if (!cardEl) return;
    const headerEl = this.container.querySelector('.agenda-header-band');
    const navEl = document.querySelector('.app-nav');
    const headerBottom = headerEl ? headerEl.getBoundingClientRect().bottom : 0;
    const navRect = navEl ? navEl.getBoundingClientRect() : null;
    const isBottomNav = Boolean(navRect && navRect.top > window.innerHeight * 0.5);
    const visibleBottom = isBottomNav ? navRect.top : window.innerHeight;

    const visibleCenterY = headerBottom + (visibleBottom - headerBottom) / 2;
    const cardRect = cardEl.getBoundingClientRect();
    const cardCenterY = cardRect.top + cardRect.height / 2;
    const deltaY = cardCenterY - visibleCenterY;

    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const startY = window.scrollY;
    const targetY = Math.max(0, Math.min(maxScroll, startY + deltaY));
    const distance = targetY - startY;

    if (Math.abs(distance) < 2) return;

    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      window.scrollTo(0, targetY);
      return;
    }

    const duration = 240;
    const startTime = performance.now();
    const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

    const step = (now) => {
      const progress = Math.min(1, (now - startTime) / duration);
      window.scrollTo(0, startY + distance * easeOutCubic(progress));
      if (progress < 1) {
        requestAnimationFrame(step);
      }
    };

    requestAnimationFrame(step);
  }

  _bindHeaderEvents() {

    this.container.querySelectorAll('.seg-btn[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.mode;
        if (nextMode === this.viewMode) return;
        this.setViewMode(nextMode, { animate: true });
        this.onStateChange();
      });
    });

    this.container.querySelector('#nav-today').addEventListener('click', () => {
      this._flashCapsuleButton('nav-today');
      this.anchorDate = toDateStr(new Date());
      if (this.viewMode === 'week') {
        this._scrollToTodayPending = true;
      }
      this.render();
    });

    this.container.querySelector('#nav-prev').addEventListener('click', () => {
      this._flashCapsuleButton('nav-prev');
      this._navigatePeriod(-1);
    });

    this.container.querySelector('#nav-next').addEventListener('click', () => {
      this._flashCapsuleButton('nav-next');
      this._navigatePeriod(1);
    });
  }

  _navigatePeriod(direction) {
    const wasCommitting = Boolean(this._swipeCommitTimer);
    if (this._swipeCommitTimer) {
      clearTimeout(this._swipeCommitTimer);
      this._swipeCommitTimer = null;
    }

    const track = this.container.querySelector('.agenda-carousel-track');
    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const step = this._getCarouselStep();

    if (!wasCommitting && track && !reducedMotion && step > 0) {
      const targetX = direction === 1 ? -2 * step : 0;
      this.anchorDate = this._shiftDateForView(this.anchorDate, direction);
      this._updateHeaderDisplay();
      track.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
      track.style.transform = `translate3d(${targetX}px, 0, 0)`;
      this._swipeCommitTimer = setTimeout(() => {
        this._swipeCommitTimer = null;
        this.render();
      }, 265);
      return;
    }

    this.anchorDate = this._shiftDateForView(this.anchorDate, direction);
    this.render();
  }

  _bindContentSwipe() {
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let prevX = 0;
    let lastTime = 0;
    let prevTime = 0;
    let stepSize = 0;
    let lockedAxis = null;
    let activeTrack = null;

    const snapBackToCenter = (track, step) => {
      if (!track || step <= 0) return;
      track.style.transition = 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)';
      track.style.transform = `translate3d(${-step}px, 0, 0)`;
    };

    this.container.addEventListener('touchstart', (e) => {
      if (this._highlightBarEl || this._swipeCommitTimer) return;
      if (e.touches.length !== 1) return;
      if (e.target.closest('input, textarea, select')) return;

      const viewport = e.target.closest('.agenda-carousel-viewport');
      const track = viewport?.querySelector('.agenda-carousel-track');
      if (!viewport || !track) return;

      const touch = e.touches[0];
      const now = performance.now();
      startX = touch.clientX;
      startY = touch.clientY;
      lastX = touch.clientX;
      prevX = touch.clientX;
      lastTime = now;
      prevTime = now;
      stepSize = this._getCarouselStep();
      lockedAxis = null;
      activeTrack = track;
    }, { passive: true });

    this.container.addEventListener('touchmove', (e) => {
      if (!activeTrack || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;

      if (lockedAxis === null) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        lockedAxis = Math.abs(dy) >= Math.abs(dx) * 0.9 ? 'y' : 'x';
      }

      const now = performance.now();
      if (now - lastTime >= 16) {
        prevX = lastX;
        prevTime = lastTime;
        lastX = touch.clientX;
        lastTime = now;
      } else {
        lastX = touch.clientX;
      }

      if (lockedAxis === 'x' && stepSize > 0) {
        const clampedDx = Math.max(-stepSize, Math.min(stepSize, dx));
        activeTrack.style.transition = 'none';
        activeTrack.style.transform = `translate3d(${-stepSize + clampedDx}px, 0, 0)`;
      }
    }, { passive: true });

    const finishSwipe = () => {
      if (!activeTrack) return;
      const track = activeTrack;
      const axis = lockedAxis;
      const step = stepSize;
      const dx = lastX - startX;
      const dt = Math.max(16, performance.now() - prevTime);
      const velocity = (lastX - prevX) / dt; // px/ms

      activeTrack = null;
      lockedAxis = null;

      if (axis !== 'x' || step <= 0) return;

      const draggedFar = Math.abs(dx) > step * 0.28 && velocity * dx >= -0.18;
      const quickFlick = Math.abs(dx) > 28 && Math.abs(velocity) > 0.34 && Math.sign(velocity) === Math.sign(dx);

      if (draggedFar || quickFlick) {
        const direction = dx < 0 ? 1 : -1;
        const targetX = direction === 1 ? -2 * step : 0;
        this.anchorDate = this._shiftDateForView(this.anchorDate, direction);
        this._updateHeaderDisplay();
        track.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
        track.style.transform = `translate3d(${targetX}px, 0, 0)`;
        this._swipeCommitTimer = setTimeout(() => {
          this._swipeCommitTimer = null;
          this.render();
        }, 265);
      } else {
        snapBackToCenter(track, step);
      }
    };

    this.container.addEventListener('touchend', finishSwipe, { passive: true });
    this.container.addEventListener('touchcancel', () => {
      if (activeTrack && lockedAxis === 'x') {
        snapBackToCenter(activeTrack, stepSize);
      }
      activeTrack = null;
      lockedAxis = null;
    }, { passive: true });
  }

  _renderWeekView(container, weekDates, events, catMap, settings, todayStr, dayHighlights = {}) {
    const list = document.createElement('div');
    list.className = 'week-vertical-list';

    for (const dateStr of weekDates) {
      const dayCard = document.createElement('article');
      dayCard.className = `day-row-card ${dateStr === todayStr ? 'is-today' : ''}`;
      dayCard.dataset.date = dateStr;
      const d = parseDateStr(dateStr);
      const dateLabel = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
      const hl = dayHighlights[dateStr];
      const hlHtml = hl
        ? renderNormalizedEmoji(hl.emoji, 'week-day-highlight-emoji', 'aria-label="Destaque do dia"')
        : '';

      dayCard.innerHTML = `
        <div class="day-col-header">
          <span class="day-name">${getWeekdayFull(dateStr)}</span>
          <span class="day-num ${dateStr === todayStr ? 'is-today' : 'is-other'}">${dateLabel}</span>
          ${hlHtml}
        </div>
        <div class="day-shifts-stack"></div>
      `;

      const stack = dayCard.querySelector('.day-shifts-stack');

      for (const shiftId of SHIFT_ORDER) {
        const shiftMeta = SHIFTS[shiftId.toUpperCase()];
        const slotEvent = events.find((e) => e.date === dateStr && e.shift === shiftId);

        const slotWrap = document.createElement('div');
        slotWrap.className = 'shift-slot';
        slotWrap.innerHTML = `
          <div class="shift-label">
            <span>${shiftMeta.label}</span>
          </div>
        `;

        if (!slotEvent) {
          const ghost = document.createElement('button');
          ghost.type = 'button';
          ghost.className = 'slot-ghost';
          ghost.textContent = '+ Adicionar';
          ghost.addEventListener('click', async () => {
            const cats = await this.repo.getCategories();
            this._openQuickEventModal({ date: dateStr, shift: shiftId }, cats, settings);
          });
          slotWrap.appendChild(ghost);
        } else {
          slotWrap.appendChild(this._buildEventCard(slotEvent, catMap.get(slotEvent.category_id), settings));
        }

        stack.appendChild(slotWrap);
      }

      list.appendChild(dayCard);
    }

    container.appendChild(list);
  }

  _renderDayView(container, dateStr, events, catMap, settings) {
    const list = document.createElement('div');
    list.className = 'day-single-list';

    for (const shiftId of SHIFT_ORDER) {
      const shiftMeta = SHIFTS[shiftId.toUpperCase()];
      const slotEvent = events.find((e) => e.date === dateStr && e.shift === shiftId);

      const card = document.createElement('div');
      card.className = 'day-single-card';
      card.innerHTML = `
        <div class="shift-label">
          <span style="font-size:0.82rem; color:var(--text-primary);">${shiftMeta.label}</span>
        </div>
      `;

      if (!slotEvent) {
        const ghost = document.createElement('button');
        ghost.type = 'button';
        ghost.className = 'slot-ghost';
        ghost.textContent = '+ Adicionar';
        ghost.addEventListener('click', async () => {
          const cats = await this.repo.getCategories();
          this._openQuickEventModal({ date: dateStr, shift: shiftId }, cats, settings);
        });
        card.appendChild(ghost);
      } else {
        card.appendChild(this._buildEventCard(slotEvent, catMap.get(slotEvent.category_id), settings));
      }

      list.appendChild(card);
    }

    container.appendChild(list);
  }

 _renderMonthView(container, monthAnchorDate, events, categories, catMap, settings, todayStr, dayHighlights = {}) {
    const d = parseDateStr(monthAnchorDate);
    const cells = getMonthGridDates(d.getFullYear(), d.getMonth());

    const activeMonthDays = cells
      .filter((c) => c.isCurrentMonth)
      .map((c) => {
        const dayEvents = events.filter((e) => e.date === c.dateStr);
        return { cell: c, dayEvents };
      })
      .filter((entry) => entry.dayEvents.length > 0);

    const summaryHtml =
      activeMonthDays.length > 0
        ? `
      <section class="month-summary-card" aria-label="Dias com compromissos no mês">
        <div class="month-summary-list">
          ${activeMonthDays
            .map(({ cell, dayEvents }) => {
              const isToday = cell.dateStr === todayStr;
              const weekdayAbbr = getWeekdayLabel(cell.dateStr);
              const colsHtml = SHIFT_ORDER.map((shiftId) => {
                const shiftMeta = SHIFTS[shiftId.toUpperCase()];
                const ev = dayEvents.find((e) => e.shift === shiftId);
                if (!ev) return '';
                const cat = catMap.get(ev.category_id);
                const color = cat ? cat.color : '#64748B';
                const cleanTitle = ev.title.replace(/\s*\(Compensação\)/gi, '').trim();
                const isFailed = ev.status === EVENT_STATUS.FAILED && !isEventInFuture(ev);
                return `
                  <div class="month-summary-slot ${isFailed ? 'is-failed' : ''}" style="--cat-color:${color};" title="${shiftMeta.label}: ${this._escape(cleanTitle)}">
                    <span class="month-summary-bar" aria-hidden="true"></span>
                    <div class="month-summary-body">
                      <span class="month-summary-title">${this._escape(cleanTitle)}</span>
                      <span class="month-summary-shift">${shiftMeta.label}</span>
                    </div>
                    <svg class="month-summary-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg>
                  </div>
                `;
              }).join('');

              const summaryHl = dayHighlights[cell.dateStr];
              const summaryEmojiHtml = summaryHl
                ? `<span class="month-summary-emoji" aria-hidden="true">${renderNormalizedEmoji(summaryHl.emoji)}</span>`
                : '';

              return `
                <div class="month-summary-row ${isToday ? 'is-today' : ''}" data-date="${cell.dateStr}" role="button" tabindex="0" aria-label="Abrir compromissos de ${weekdayAbbr} ${cell.dayNum}">
                  <div class="month-summary-date-col">
                    <span class="month-summary-weekday">${weekdayAbbr}</span>
                    <span class="month-summary-daynum ${isToday ? 'is-today' : ''}">${cell.dayNum}</span>
                    ${summaryEmojiHtml}
                  </div>
                  <div class="month-summary-cols">${colsHtml}</div>
                </div>
              `;
            })
            .join('')}
        </div>
      </section>
    `
        : '';

    const legendHtml =
      categories.length > 0
        ? `
      <section class="month-legend-card" aria-label="Legenda de categorias">
        <span class="month-legend-title">Categorias</span>
        <div class="month-legend-items">
          ${categories
            .map(
              (c) => `
              <span class="month-legend-item" style="--cat-color:${c.color};">
                <span class="month-legend-dot"></span>
                <span>${this._escape(c.name)}</span>
              </span>
            `
            )
            .join('')}
        </div>
      </section>
    `
        : '';

    const wrapper = document.createElement('div');
    wrapper.innerHTML = `
      <div class="month-weekdays">
        <div>Dom</div><div>Seg</div><div>Ter</div><div>Qua</div><div>Qui</div><div>Sex</div><div>Sáb</div>
      </div>
      <div class="month-grid"></div>
      ${summaryHtml}
      ${legendHtml}
    `;

    const grid = wrapper.querySelector('.month-grid');

    for (const cell of cells) {
      const dayEvents = events.filter((e) => e.date === cell.dateStr);
      const isToday = cell.dateStr === todayStr;
      const cellHighlight = dayHighlights[cell.dateStr] || null;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `month-cell ${cell.isCurrentMonth ? '' : 'other-month'} ${isToday ? 'is-today' : ''}`;
      if (cellHighlight) {
        btn.dataset.highlightTone = cellHighlight.tone;
      }

      const slotsHtml = SHIFT_ORDER.map((shiftId, rowIdx) => {
        const ev = dayEvents.find((e) => e.shift === shiftId);
        if (!ev) {
          return `<span class="month-shift-slot is-empty" style="grid-row:${rowIdx + 1};"></span>`;
        }
        const cat = catMap.get(ev.category_id);
        const color = cat ? cat.color : '#64748B';
        const cleanTitle = ev.title.replace(/\s*\(Compensação\)/gi, '').trim();
        const isFailed = ev.status === EVENT_STATUS.FAILED && !isEventInFuture(ev);
        return `
          <span
            class="month-shift-slot ${isFailed ? 'failed' : ''}"
            style="grid-row:${rowIdx + 1}; --cat-color:${color};"
            title="${SHIFTS[shiftId.toUpperCase()].label}: ${this._escape(cleanTitle)}"
          >${this._escape(cleanTitle)}</span>
        `;
      }).join('');

      const pinHtml = cellHighlight
        ? `<span class="month-cell-pin" aria-hidden="true">${renderNormalizedEmoji(cellHighlight.emoji)}</span>`
        : '';

      btn.innerHTML = `
        ${pinHtml}
        <span class="month-cell-num ${isToday ? 'is-today' : 'is-other'}">${cell.dayNum}</span>
        <div class="month-dots">${slotsHtml}</div>
      `;

      if (cell.isCurrentMonth) {
        this._bindMonthCellLongPress(btn, cell.dateStr, cellHighlight, settings);
      }

      btn.addEventListener('click', async () => {
        if (this._suppressNextCellClick) {
          this._suppressNextCellClick = false;
          return;
        }
        if (this._highlightBarEl) {
          this._closeHighlightBar();
          return;
        }
        const cats = await this.repo.getCategories();
        this._openDayQuickSheet(cell.dateStr, dayEvents, cats, settings);
      });

      grid.appendChild(btn);
    }

    wrapper.querySelectorAll('.month-summary-row').forEach((row) => {
      const openSummaryRow = async () => {
        const dateStr = row.dataset.date;
        const dayEvents = events.filter((e) => e.date === dateStr);
        const cats = await this.repo.getCategories();
        this._openDayQuickSheet(dateStr, dayEvents, cats, settings);
      };
      row.addEventListener('click', openSummaryRow);
      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openSummaryRow();
        }
      });
    });

    container.appendChild(wrapper);
  }

  _buildEventCard(ev, category, settings) {
    const color = category ? category.color : '#64748B';
    const catName = category ? category.name : 'Sem Categoria';
    const isFuture = isEventInFuture(ev);
    const effectiveStatus = isFuture ? EVENT_STATUS.PENDING : ev.status;

    const statusLabels = {
      [EVENT_STATUS.PENDING]: 'Pendente',
      [EVENT_STATUS.DONE]: 'Realizado',
      [EVENT_STATUS.FAILED]: 'Não Realizado'
    };

    const cleanTitle = ev.title.replace(/\s*\(Compensação\)/gi, '').trim();
    const isCompensated = Boolean(ev.is_compensated || ev.compensation_log_id);
    const newBadgeHtml = isCompensated ? `<span class="badge-new">New</span>` : '';

    const card = document.createElement('div');
    card.className = `event-card ${isFuture ? 'is-future' : ''}`;
    card.dataset.status = effectiveStatus;
    card.style.setProperty('--cat-color', color);
    if (!isFuture) {
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
    }

    const timeTag =
      settings.time_mode === '24h' && ev.start_time ? ` (${ev.start_time})` : '';

    card.innerHTML = `
      <div class="event-main">
        <div class="event-title-row">
          <span class="event-title">${this._escape(cleanTitle)}</span>
        </div>
        <div class="event-meta">
          <span class="cat-badge"><span class="cat-swatch"></span>${this._escape(catName)}${timeTag}</span>
          <span class="status-pill ${effectiveStatus}">${statusLabels[effectiveStatus]}</span>
        </div>
      </div>
      <div class="event-icon-actions">
        ${newBadgeHtml}
        <button type="button" class="icon-action-btn btn-edit" aria-label="Editar">
          ${ICONS.edit}
        </button>
        <button type="button" class="icon-action-btn btn-delete" aria-label="Excluir">
          ${ICONS.trash}
        </button>
      </div>
    `;

    card.addEventListener('click', async (e) => {
      if (e.target.closest('.event-icon-actions')) return;
      if (isFuture) return;

      await this.engine.toggleEventCompletionState(ev.id);
      await this.onStateChange();
    });

    card.querySelector('.btn-edit').addEventListener('click', async (e) => {
      e.stopPropagation();
      const cats = await this.repo.getCategories();
      this._openQuickEventModal(ev, cats, settings);
    });

    card.querySelector('.btn-delete').addEventListener('click', (e) => {
      e.stopPropagation();
      this._confirmDeleteEvent(ev);
    });

    return card;
  }

  _confirmDeleteEvent(ev) {
    const isRecurrent = Boolean(ev.recurrence_id);
    const cleanTitle = ev.title.replace(/\s*\(Compensação\)/gi, '').trim();
    const wrap = document.createElement('div');
    wrap.className = 'form-grid';

    if (isRecurrent) {
      wrap.innerHTML = `
        <p style="font-size:0.9rem; color:var(--text-secondary); line-height:1.5;">
          Deseja realmente excluir o compromisso recorrente <strong>${this._escape(cleanTitle)}</strong>?
        </p>
        <div class="modal-footer-actions" style="flex-direction:column;">
          <button type="button" class="btn btn-danger" id="del-rec-one">Excluir apenas este</button>
          <button type="button" class="btn btn-danger" id="del-rec-all">Excluir todos</button>
          <button type="button" class="btn btn-secondary" id="del-rec-cancel">Cancelar</button>
        </div>
      `;

      wrap.querySelector('#del-rec-cancel').addEventListener('click', () => this.modal.close());

      wrap.querySelector('#del-rec-one').addEventListener('click', async () => {
        const snapshotEvent = { ...ev };
        const supKey = `${ev.date}::${ev.shift}::${ev.recurrence_id}`;
        await this.repo.addSuppressedRecurrence(supKey);
        await this.repo.deleteEvent(ev.id);
        this.modal.close();

        this.showToast('Ocorrência excluída.', 'Desfazer', async () => {
          await this.repo.removeSuppressedRecurrence(supKey);
          await this.repo.saveEvent(snapshotEvent);
          await this.onStateChange();
        });

        await this.onStateChange();
      });

      wrap.querySelector('#del-rec-all').addEventListener('click', async () => {
        const allEvents = await this.repo.getEvents();
        const allRecurrences = await this.repo.getRecurrences();
        const snapshotEvents = allEvents.filter((e) => e.recurrence_id === ev.recurrence_id);
        const snapshotRec = allRecurrences.find((r) => r.id === ev.recurrence_id);

        await this.repo.deleteEventsByRecurrenceId(ev.recurrence_id);
        await this.repo.deleteRecurrence(ev.recurrence_id);
        this.modal.close();

        this.showToast('Recorrência excluída.', 'Desfazer', async () => {
          if (snapshotRec) await this.repo.saveRecurrence(snapshotRec);
          if (snapshotEvents.length > 0) await this.repo.saveEventsBulk(snapshotEvents);
          await this.onStateChange();
        });

        await this.onStateChange();
      });

      this.modal.open('Excluir compromisso recorrente', wrap);
    } else {
      wrap.innerHTML = `
        <p style="font-size:0.9rem; color:var(--text-secondary); line-height:1.5;">
          Deseja realmente excluir <strong>${this._escape(cleanTitle)}</strong>? Esta ação deixará o turno livre.
        </p>
        <div class="modal-footer-actions">
          <button type="button" class="btn btn-secondary" style="flex:1;" id="del-cancel">Cancelar</button>
          <button type="button" class="btn btn-danger" style="flex:1;" id="del-confirm">Excluir</button>
        </div>
      `;

      wrap.querySelector('#del-cancel').addEventListener('click', () => this.modal.close());

      wrap.querySelector('#del-confirm').addEventListener('click', async () => {
        const snapshotEvent = { ...ev };
        await this.repo.deleteEvent(ev.id);
        this.modal.close();

        this.showToast('Compromisso excluído.', 'Desfazer', async () => {
          await this.repo.saveEvent(snapshotEvent);
          await this.onStateChange();
        });

        await this.onStateChange();
      });

      this.modal.open('Confirmar exclusão', wrap);
    }
  }

  _openDayQuickSheet(dateStr, dayEvents, categories, settings) {
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';

    for (const shiftId of SHIFT_ORDER) {
      const shiftMeta = SHIFTS[shiftId.toUpperCase()];
      const ev = dayEvents.find((e) => e.shift === shiftId);
      const row = document.createElement('div');
      row.className = 'panel-card';
      row.style.marginBottom = '0';

      if (ev) {
        const cat = catMap.get(ev.category_id);
        const cleanTitle = ev.title.replace(/\s*\(Compensação\)/gi, '').trim();
        const isCompensated = Boolean(ev.is_compensated || ev.compensation_log_id);
        const newBadgeHtml = isCompensated ? `<span class="badge-new">New</span>` : '';

        row.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <div>
              <div style="font-size:0.72rem; color:var(--text-secondary);">${shiftMeta.label}</div>
              <div style="font-weight:700;">${this._escape(cleanTitle)}</div>
              <div style="font-size:0.75rem; color:${cat ? cat.color : '#888'};">${cat ? cat.name : ''}</div>
            </div>
            <div class="event-icon-actions">
              ${newBadgeHtml}
              <button type="button" class="icon-action-btn btn-edit-quick" aria-label="Editar">${ICONS.edit}</button>
              <button type="button" class="icon-action-btn btn-delete btn-del-quick" aria-label="Excluir">${ICONS.trash}</button>
            </div>
          </div>
        `;
        row.querySelector('.btn-edit-quick').addEventListener('click', () => {
          this._openQuickEventModal(ev, categories, settings);
        });
        row.querySelector('.btn-del-quick').addEventListener('click', () => {
          this._confirmDeleteEvent(ev);
        });
      } else {
        row.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span style="font-size:0.875rem; color:var(--text-secondary);">${shiftMeta.label}</span>
            <button type="button" class="btn btn-primary btn-add-quick">+ Alocar</button>
          </div>
        `;
        row.querySelector('.btn-add-quick').addEventListener('click', () => {
          this._openQuickEventModal({ date: dateStr, shift: shiftId }, categories, settings);
        });
      }

      wrap.appendChild(row);
    }

    this.modal.open(formatDayShort(dateStr), wrap);
  }

  _openQuickEventModal(eventDraft, categories, settings) {
    if (categories.length === 0) {
      this.showToast('Crie uma categoria em Ajustes primeiro.');
      return;
    }

    const isEdit = Boolean(eventDraft.id);
    const is24h = settings.time_mode === '24h';
    let selectedCatId = eventDraft.category_id || categories[0].id;
    let lastAutoTitle = categories.find((c) => c.id === selectedCatId)?.name || '';

    const cleanDraftTitle = eventDraft.title
      ? eventDraft.title.replace(/\s*\(Compensação\)/gi, '').trim()
      : '';
    const initialTitle = isEdit ? cleanDraftTitle : lastAutoTitle;
    const shiftLabel = SHIFTS[(eventDraft.shift || 'morning').toUpperCase()].label;

    const form = document.createElement('form');
    form.className = 'form-grid';
    form.innerHTML = `
      <div class="field-group">
        <span class="field-label">Categoria</span>
        <div class="quick-cat-grid" id="quick-cat-list">
          ${categories
            .map(
              (c) => `
              <button type="button" class="quick-cat-btn ${c.id === selectedCatId ? 'selected' : ''}" data-cat-id="${c.id}" style="--cat-color:${c.color};">
                <span class="cat-dot"></span>
                <span>${this._escape(c.name)}</span>
              </button>
            `
            )
            .join('')}
        </div>
      </div>

      <div class="field-group">
        <label class="field-label" for="ev-title">Nome</label>
        <input class="input-control" id="ev-title" type="text" required value="${this._escape(initialTitle)}" />
      </div>

      ${
        isEdit
          ? `
      <div class="field-group">
        <label class="field-label" for="ev-shift">Turno</label>
        <select class="input-control" id="ev-shift">
          ${SHIFT_ORDER.map((sId) => {
            const s = SHIFTS[sId.toUpperCase()];
            return `<option value="${sId}" ${sId === eventDraft.shift ? 'selected' : ''}>${s.label}</option>`;
          }).join('')}
        </select>
      </div>`
          : ''
      }

      ${
        is24h
          ? `
      <div class="form-grid form-grid-2">
        <div class="field-group">
          <label class="field-label" for="ev-start">Início</label>
          <input class="input-control" id="ev-start" type="time" value="${eventDraft.start_time || '08:00'}" />
        </div>
        <div class="field-group">
          <label class="field-label" for="ev-end">Fim</label>
          <input class="input-control" id="ev-end" type="time" value="${eventDraft.end_time || '10:00'}" />
        </div>
      </div>`
          : ''
      }

      <label class="event-lock-toggle" for="ev-untouchable">
        <input type="checkbox" id="ev-untouchable" ${eventDraft.is_untouchable ? 'checked' : ''} />
        <span class="event-lock-checkbox" aria-hidden="true"></span>
        <span class="field-label">Bloquear trocas</span>
      </label>

      <div class="modal-footer-actions">
        <button type="submit" class="btn btn-primary" style="width:100%;">Salvar</button>
      </div>
    `;

    const titleInput = form.querySelector('#ev-title');

    form.querySelectorAll('.quick-cat-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedCatId = btn.dataset.catId;
        form.querySelectorAll('.quick-cat-btn').forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');

        const chosenCat = categories.find((c) => c.id === selectedCatId);
        if (chosenCat) {
          const currentVal = titleInput.value.trim();
          if (!currentVal || currentVal === lastAutoTitle) {
            titleInput.value = chosenCat.name;
          }
          lastAutoTitle = chosenCat.name;
        }
      });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const chosenCat = categories.find((c) => c.id === selectedCatId);
      const title = titleInput.value.trim() || (chosenCat ? chosenCat.name : 'Compromisso');
      const date = eventDraft.date || this.anchorDate;
      let shift = isEdit ? form.querySelector('#ev-shift').value : eventDraft.shift || 'morning';
      const start_time = is24h ? form.querySelector('#ev-start').value : null;
      const end_time = is24h ? form.querySelector('#ev-end').value : null;

      if (is24h && start_time) {
        shift = inferShiftFromTime(start_time);
      }

      const allEvents = await this.repo.getEvents();
      const displacedEvent = allEvents.find(
        (existing) =>
          existing.id !== eventDraft.id &&
          existing.date === date &&
          existing.shift === shift &&
          existing.status !== EVENT_STATUS.FAILED
      );

      const candidate = createEvent({
        ...eventDraft,
        title,
        category_id: selectedCatId,
        date,
        shift,
        start_time,
        end_time,
        status: isEdit ? eventDraft.status : EVENT_STATUS.PENDING,
        manual_status_override: isEdit ? eventDraft.manual_status_override : false,
        is_untouchable: form.querySelector('#ev-untouchable').checked
      });

      if (isEventInFuture(candidate)) {
        candidate.status = EVENT_STATUS.PENDING;
        candidate.manual_status_override = false;
      }

      if (displacedEvent?.is_untouchable) {
        this.showToast('Esse compromisso é intocável e não pode ser substituído.');
        return;
      }

      await this.repo.saveEvent(candidate);

      if (displacedEvent) {
        await this.engine.handleManualDisplacement(displacedEvent, candidate);
      }

      this.modal.close();
      await this.onStateChange();
    });

    this.modal.open(`${formatDayShort(eventDraft.date || this.anchorDate)} (${shiftLabel})`, form);
  }

  _bindMonthCellLongPress(cellEl, dateStr, currentHighlight, settings) {
    let pressTimer = null;
    let feedbackTimer = null;
    let startX = 0;
    let startY = 0;

    const clearTimers = () => {
      if (pressTimer) {
        clearTimeout(pressTimer);
        pressTimer = null;
      }
      if (feedbackTimer) {
        clearTimeout(feedbackTimer);
        feedbackTimer = null;
      }
      cellEl.classList.remove('is-longpressing');
    };

    cellEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });

    cellEl.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      clearTimers();
      startX = e.clientX;
      startY = e.clientY;

      feedbackTimer = setTimeout(() => {
        cellEl.classList.add('is-longpressing');
      }, 130);

      pressTimer = setTimeout(() => {
        clearTimers();
        this._suppressNextCellClick = true;
        if (navigator.vibrate) {
          try { navigator.vibrate(12); } catch (_) {}
        }
        this._openHighlightBar(cellEl, dateStr, currentHighlight, settings);
      }, 420);
    });

    cellEl.addEventListener('pointermove', (e) => {
      if (!pressTimer && !feedbackTimer) return;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 8) {
        clearTimers();
      }
    });

    cellEl.addEventListener('pointerup', clearTimers);
    cellEl.addEventListener('pointercancel', clearTimers);
    cellEl.addEventListener('pointerleave', clearTimers);
  }

  _closeHighlightBar() {
    if (this._highlightBarCleanup) {
      this._highlightBarCleanup();
      this._highlightBarCleanup = null;
    }
    if (this._highlightBarEl) {
      this._highlightBarEl.remove();
      this._highlightBarEl = null;
    }
  }

  _openHighlightBar(cellEl, dateStr, currentHighlight, settings) {
    this._closeHighlightBar();

    const activeSlots = (settings.day_highlight_slots || []).filter((s) => Boolean(s.emoji));
    const hasCurrent = Boolean(currentHighlight && currentHighlight.emoji);
    const matchesActiveSlot = hasCurrent && activeSlots.some((s) => s.emoji === currentHighlight.emoji);

    if (activeSlots.length === 0 && !hasCurrent) {
      if (this.showToast) {
        this.showToast('Adicione emojis de destaque em Ajustes.');
      }
      return;
    }

    const bar = document.createElement('div');
    bar.className = 'day-highlight-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Destacar dia');

    for (const slot of activeSlots) {
      const isSelected = hasCurrent && currentHighlight.emoji === slot.emoji;
      const optBtn = document.createElement('button');
      optBtn.type = 'button';
      optBtn.className = `day-highlight-bar-btn ${isSelected ? 'is-active' : ''}`;
      optBtn.innerHTML = renderNormalizedEmoji(slot.emoji);
      optBtn.setAttribute('aria-label', isSelected ? `Remover destaque ${slot.emoji}` : `Destacar com ${slot.emoji}`);
      optBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const nextHighlight = isSelected ? null : { emoji: slot.emoji, tone: slot.id };
        await this.repo.setDayHighlight(dateStr, nextHighlight);
        this._closeHighlightBar();
        await this.render();
      });
      bar.appendChild(optBtn);
    }

    if (hasCurrent && !matchesActiveSlot) {
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'day-highlight-bar-btn is-clear';
      clearBtn.textContent = '×';
      clearBtn.setAttribute('aria-label', 'Remover destaque do dia');
      clearBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await this.repo.setDayHighlight(dateStr, null);
        this._closeHighlightBar();
        await this.render();
      });
      bar.appendChild(clearBtn);
    }

    document.body.appendChild(bar);
    this._highlightBarEl = bar;

    const cellRect = cellEl.getBoundingClientRect();
    const barRect = bar.getBoundingClientRect();
    const margin = 8;
    const desiredLeft = cellRect.left + cellRect.width / 2 - barRect.width / 2;
    const clampedLeft = Math.max(margin, Math.min(window.innerWidth - barRect.width - margin, desiredLeft));
    const clampedTop = Math.max(margin, cellRect.top - barRect.height - 6);

    bar.style.left = `${Math.round(clampedLeft)}px`;
    bar.style.top = `${Math.round(clampedTop)}px`;

    requestAnimationFrame(() => {
      bar.classList.add('is-open');
    });

    const openedAt = Date.now();
    const onOutsidePointerDown = (e) => {
      if (Date.now() - openedAt < 120) return;
      if (bar.contains(e.target)) return;
      this._closeHighlightBar();
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') this._closeHighlightBar();
    };
    const onScroll = () => {
      this._closeHighlightBar();
    };

    document.addEventListener('pointerdown', onOutsidePointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });

    this._highlightBarCleanup = () => {
      document.removeEventListener('pointerdown', onOutsidePointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, { capture: true });
    };
  }

  _escape(str) {
    return escapeHtml(str);
  }
}
