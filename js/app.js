import { StorageRepository } from './StorageRepository.js';
import { CompensationEngine } from './CompensationEngine.js';
import {
  SHIFTS,
  getTodayKey,
  addDays,
  getMonthKey,
  formatMonthYear,
  formatDayShort,
  formatDayFull,
  getWeekDates,
  getMonthCalendarCells,
  getWeekdaysShort
} from './dateUtils.js';
import { computeEffectiveStatus, computeDaySummaryStatus } from './statusEngine.js';
import { attachDragToDismiss } from './draggableModal.js';

const repo = new StorageRepository();

const uiState = {
  view: 'day', // 'day' | 'week' | 'month'
  anchorDateKey: getTodayKey(),
  state: null,
  lastDeletedEvent: null
};

const els = {
  headerMonthYear: document.getElementById('headerMonthYear'),
  headerContextBadge: document.getElementById('headerContextBadge'),
  capsule: document.getElementById('viewSwitcherCapsule'),
  indicator: document.getElementById('capsuleIndicator'),
  capsuleBtns: Array.from(document.querySelectorAll('.capsule-btn')),
  prevPeriodBtn: document.getElementById('prevPeriodBtn'),
  nextPeriodBtn: document.getElementById('nextPeriodBtn'),
  todayBtn: document.getElementById('todayBtn'),
  viewContainer: document.getElementById('viewContainer'),

  slotModalBackdrop: document.getElementById('slotModalBackdrop'),
  slotModalSheet: document.getElementById('slotModalSheet'),
  slotModalDragZone: document.getElementById('slotModalDragZone'),
  slotModalTitle: document.getElementById('slotModalTitle'),
  slotModalSubtitle: document.getElementById('slotModalSubtitle'),
  slotModalBody: document.getElementById('slotModalBody'),
  closeSlotModalBtn: document.getElementById('closeSlotModalBtn'),

  toolModalBackdrop: document.getElementById('toolModalBackdrop'),
  toolModalSheet: document.getElementById('toolModalSheet'),
  toolModalDragZone: document.getElementById('toolModalDragZone'),
  toolModalTitle: document.getElementById('toolModalTitle'),
  toolModalSubtitle: document.getElementById('toolModalSubtitle'),
  toolModalBody: document.getElementById('toolModalBody'),
  closeToolModalBtn: document.getElementById('closeToolModalBtn'),

  navNewEventBtn: document.getElementById('navNewEventBtn'),
  navCategoriesBtn: document.getElementById('navCategoriesBtn'),
  navCompensationsBtn: document.getElementById('navCompensationsBtn'),
  toastContainer: document.getElementById('toastContainer')
};

function showToast(message, actionLabel = null, onAction = null) {
  const toast = document.createElement('div');
  toast.className = 'toast-item';

  const span = document.createElement('span');
  span.textContent = message;
  toast.appendChild(span);

  if (actionLabel && typeof onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action-btn';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => {
      onAction();
      toast.remove();
    });
    toast.appendChild(btn);
  }

  els.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 4200);
}

function triggerArrowRingAnimation(btnEl) {
  btnEl.classList.remove('is-tapped');
  void btnEl.offsetWidth;
  btnEl.classList.add('is-tapped');
  setTimeout(() => {
    btnEl.classList.remove('is-tapped');
  }, 240);
}

function syncCapsuleIndicator() {
  const indexMap = { day: 0, week: 1, month: 2 };
  const idx = indexMap[uiState.view] ?? 0;
  els.indicator.style.transform = `translateX(${idx * 100}%)`;

  els.capsuleBtns.forEach((btn) => {
    const active = btn.dataset.view === uiState.view;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
}

function getCategory(categoryId) {
  return (
    uiState.state.categories.find((c) => c.id === categoryId) || {
      id: 'default',
      name: 'Geral',
      color: '#94a3b8',
      fixed: false
    }
  );
}

function getEventsForDate(dateKey) {
  return uiState.state.events.filter((ev) => ev.dateKey === dateKey);
}

function getEventForShift(dateKey, shiftId) {
  return uiState.state.events.find((ev) => ev.dateKey === dateKey && ev.shiftId === shiftId) || null;
}

function renderHeader() {
  const todayKey = getTodayKey();
  els.headerMonthYear.textContent = formatMonthYear(uiState.anchorDateKey);

  if (uiState.view === 'day') {
    els.headerContextBadge.textContent =
      uiState.anchorDateKey === todayKey ? 'Hoje' : formatDayShort(uiState.anchorDateKey);
  } else if (uiState.view === 'week') {
    const week = getWeekDates(uiState.anchorDateKey);
    els.headerContextBadge.textContent = `${formatDayShort(week[0])} – ${formatDayShort(week[6])}`;
  } else {
    els.headerContextBadge.textContent = getMonthKey(uiState.anchorDateKey);
  }
}

function createDeleteButton(event) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn-delete-filled';
  btn.textContent = 'Excluir';
  btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    uiState.lastDeletedEvent = structuredClone(event);
    uiState.state.events = uiState.state.events.filter((item) => item.id !== event.id);
    await repo.save(uiState.state);
    renderAll();
    showToast('Evento removido.', 'Desfazer', async () => {
      if (uiState.lastDeletedEvent) {
        uiState.state.events.push(uiState.lastDeletedEvent);
        uiState.lastDeletedEvent = null;
        await repo.save(uiState.state);
        renderAll();
      }
    });
  });
  return btn;
}

function renderDayView() {
  const container = document.createElement('div');
  container.style.display = 'flex';
  container.style.flexDirection = 'column';
  container.style.gap = '10px';

  const dayTitle = document.createElement('div');
  dayTitle.style.fontSize = '0.9rem';
  dayTitle.style.fontWeight = '700';
  dayTitle.style.color = 'var(--text-secondary)';
  dayTitle.textContent = formatDayFull(uiState.anchorDateKey);
  container.appendChild(dayTitle);

  for (const shift of SHIFTS) {
    const card = document.createElement('section');
    card.className = 'shift-card';

    const header = document.createElement('div');
    header.className = 'shift-card-header';

    const titleGroup = document.createElement('div');
    titleGroup.className = 'shift-title-group';

    const sName = document.createElement('span');
    sName.className = 'shift-name';
    sName.textContent = shift.label;

    const sWin = document.createElement('span');
    sWin.className = 'shift-window';
    sWin.textContent = shift.windowText;

    titleGroup.append(sName, sWin);
    header.appendChild(titleGroup);

    const ev = getEventForShift(uiState.anchorDateKey, shift.id);
    if (!ev) {
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'btn-secondary';
      addBtn.textContent = '+ Turno';
      addBtn.addEventListener('click', () => openCreateEventModal(uiState.anchorDateKey, shift.id));
      header.appendChild(addBtn);
    }

    card.appendChild(header);

    if (ev) {
      const cat = getCategory(ev.categoryId);
      const effectiveStatus = computeEffectiveStatus(ev);

      const evCard = document.createElement('div');
      evCard.className = 'event-card';
      evCard.addEventListener('click', () => openEventDetailsModal(ev.id));

      const mainInfo = document.createElement('div');
      mainInfo.className = 'event-main-info';

      const dot = document.createElement('span');
      dot.className = 'category-dot';
      dot.style.backgroundColor = cat.color;

      const texts = document.createElement('div');
      texts.className = 'event-texts';

      const tRow = document.createElement('div');
      tRow.className = 'event-title-row';

      const tSpan = document.createElement('span');
      tSpan.className = 'event-title';
      tSpan.textContent = ev.title;
      tRow.appendChild(tSpan);

      if (ev.isNew) {
        const newBadge = document.createElement('span');
        newBadge.className = 'badge-tag';
        newBadge.textContent = 'New';
        tRow.appendChild(newBadge);
      }

      if (ev.unalterable || cat.fixed) {
        const lockBadge = document.createElement('span');
        lockBadge.className = 'badge-tag badge-locked';
        lockBadge.textContent = 'Fixo';
        tRow.appendChild(lockBadge);
      }

      const meta = document.createElement('div');
      meta.className = 'event-meta';
      meta.textContent = cat.name;

      texts.append(tRow, meta);
      mainInfo.append(dot, texts);

      const actions = document.createElement('div');
      actions.className = 'event-actions';

      const statusPill = document.createElement('span');
      statusPill.className = `status-pill status-${effectiveStatus}`;
      statusPill.textContent = effectiveStatus.replace('_', ' ');

      actions.append(statusPill, createDeleteButton(ev));
      evCard.append(mainInfo, actions);
      card.appendChild(evCard);
    } else {
      const emptyHint = document.createElement('div');
      emptyHint.className = 'empty-slot-hint';
      emptyHint.textContent = 'Sem evento neste turno.';
      card.appendChild(emptyHint);
    }

    container.appendChild(card);
  }

  return container;
}

function renderWeekView() {
  const grid = document.createElement('div');
  grid.className = 'week-grid';

  const days = getWeekDates(uiState.anchorDateKey);
  const todayKey = getTodayKey();

  for (const dateKey of days) {
    const dayCard = document.createElement('article');
    dayCard.className = 'week-day-card';

    const header = document.createElement('div');
    header.className = 'week-day-header';

    const title = document.createElement('span');
    title.className = 'week-day-title';
    title.textContent = formatDayShort(dateKey) + (dateKey === todayKey ? ' · Hoje' : '');

    const dayEvents = getEventsForDate(dateKey);
    const daySummary = computeDaySummaryStatus(dayEvents);

    const statusBadge = document.createElement('span');
    statusBadge.className = `status-pill status-${daySummary}`;
    statusBadge.textContent = daySummary.replace('_', ' ');

    header.append(title, statusBadge);
    dayCard.appendChild(header);

    const shiftsRow = document.createElement('div');
    shiftsRow.className = 'week-shifts-row';

    for (const shift of SHIFTS) {
      const cell = document.createElement('div');
      cell.className = 'week-shift-cell';
      cell.addEventListener('click', () => openShiftSlotModal(dateKey, shift.id));

      const sLabel = document.createElement('span');
      sLabel.className = 'week-shift-label';
      sLabel.textContent = shift.label;

      const sVal = document.createElement('span');
      sVal.className = 'week-shift-value';
      const ev = getEventForShift(dateKey, shift.id);
      sVal.textContent = ev ? ev.title : 'Livre';

      cell.append(sLabel, sVal);
      shiftsRow.appendChild(cell);
    }

    dayCard.appendChild(shiftsRow);
    grid.appendChild(dayCard);
  }

  return grid;
}

function renderMonthView() {
  const wrapper = document.createElement('div');
  wrapper.style.display = 'flex';
  wrapper.style.flexDirection = 'column';
  wrapper.style.gap = '6px';

  const weekdaysRow = document.createElement('div');
  weekdaysRow.className = 'month-weekdays';
  for (const wd of getWeekdaysShort()) {
    const el = document.createElement('div');
    el.textContent = wd;
    weekdaysRow.appendChild(el);
  }
  wrapper.appendChild(weekdaysRow);

  const grid = document.createElement('div');
  grid.className = 'month-grid';

  const todayKey = getTodayKey();
  const cells = getMonthCalendarCells(uiState.anchorDateKey);

  for (const cell of cells) {
    const dayCell = document.createElement('div');
    dayCell.className = 'month-day-cell' + (cell.inMonth ? '' : ' is-outside');
    dayCell.addEventListener('click', () => openDaySummaryModal(cell.dateKey));

    const dayEvents = getEventsForDate(cell.dateKey);
    const dayStatus = computeDaySummaryStatus(dayEvents);

    const top = document.createElement('div');
    top.className = 'month-day-top';

    const dayNum = document.createElement('span');
    dayNum.className = 'month-day-num' + (cell.dateKey === todayKey ? ' is-today' : '');
    dayNum.textContent = String(Number(cell.dateKey.slice(8, 10)));

    top.appendChild(dayNum);

    if (dayEvents.length > 0) {
      const dot = document.createElement('span');
      dot.className = 'day-status-dot';
      dot.style.backgroundColor =
        dayStatus === 'realizado'
          ? 'var(--status-done)'
          : dayStatus === 'nao_realizado'
            ? 'var(--status-missed)'
            : 'var(--status-pending)';
      top.appendChild(dot);
    }

    dayCell.appendChild(top);

    const slotsBox = document.createElement('div');
    slotsBox.className = 'month-shift-slots';

    for (const shift of SHIFTS) {
      const ev = getEventForShift(cell.dateKey, shift.id);
      const slot = document.createElement('div');
      slot.className = 'month-shift-slot';
      slot.textContent = `${shift.label[0]}: ${ev ? ev.title : '—'}`;
      slotsBox.appendChild(slot);
    }

    dayCell.appendChild(slotsBox);
    grid.appendChild(dayCell);
  }

  wrapper.appendChild(grid);
  return wrapper;
}

function renderView() {
  els.viewContainer.innerHTML = '';
  if (uiState.view === 'day') {
    els.viewContainer.appendChild(renderDayView());
  } else if (uiState.view === 'week') {
    els.viewContainer.appendChild(renderWeekView());
  } else {
    els.viewContainer.appendChild(renderMonthView());
  }
}

function renderAll() {
  syncCapsuleIndicator();
  renderHeader();
  renderView();
}

/* Modais móveis */
function openSlotModal(title, subtitle, bodyNode) {
  els.slotModalTitle.textContent = title;
  els.slotModalSubtitle.textContent = subtitle;
  els.slotModalBody.innerHTML = '';
  els.slotModalBody.appendChild(bodyNode);
  els.slotModalSheet.style.transform = '';
  els.slotModalBackdrop.classList.add('is-open');
}

function closeSlotModal() {
  els.slotModalBackdrop.classList.remove('is-open');
  els.slotModalSheet.style.transform = '';
}

function openToolModal(title, subtitle, bodyNode) {
  els.toolModalTitle.textContent = title;
  els.toolModalSubtitle.textContent = subtitle;
  els.toolModalBody.innerHTML = '';
  els.toolModalBody.appendChild(bodyNode);
  els.toolModalSheet.style.transform = '';
  els.toolModalBackdrop.classList.add('is-open');
}

function closeToolModal() {
  els.toolModalBackdrop.classList.remove('is-open');
  els.toolModalSheet.style.transform = '';
}

attachDragToDismiss(els.slotModalBackdrop, els.slotModalSheet, els.slotModalDragZone, closeSlotModal);
attachDragToDismiss(els.toolModalBackdrop, els.toolModalSheet, els.toolModalDragZone, closeToolModal);

els.closeSlotModalBtn.addEventListener('click', closeSlotModal);
els.closeToolModalBtn.addEventListener('click', closeToolModal);

function openDaySummaryModal(dateKey) {
  const wrap = document.createElement('div');
  wrap.style.display = 'flex';
  wrap.style.flexDirection = 'column';
  wrap.style.gap = '10px';

  for (const shift of SHIFTS) {
    const row = document.createElement('div');
    row.className = 'event-card';
    const ev = getEventForShift(dateKey, shift.id);

    const left = document.createElement('div');
    left.innerHTML = `<div class="event-title">${shift.label} (${shift.windowText})</div>
      <div class="event-meta">${ev ? ev.title : 'Disponível'}</div>`;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-secondary';
    btn.textContent = ev ? 'Gerenciar' : 'Adicionar';
    btn.addEventListener('click', () => {
      closeSlotModal();
      if (ev) {
        openEventDetailsModal(ev.id);
      } else {
        openCreateEventModal(dateKey, shift.id);
      }
    });

    row.append(left, btn);
    wrap.appendChild(row);
  }

  openSlotModal(formatDayFull(dateKey), 'Turnos do dia', wrap);
}

function openShiftSlotModal(dateKey, shiftId) {
  const shift = SHIFTS.find((s) => s.id === shiftId) || SHIFTS[0];
  const ev = getEventForShift(dateKey, shift.id);

  if (ev) {
    openEventDetailsModal(ev.id);
    return;
  }

  const wrap = document.createElement('div');
  wrap.style.display = 'flex';
  wrap.style.flexDirection = 'column';
  wrap.style.gap = '10px';

  const msg = document.createElement('p');
  msg.className = 'event-meta';
  msg.textContent = `Nenhum evento agendado em ${shift.label} (${shift.windowText}).`;

  const createBtn = document.createElement('button');
  createBtn.type = 'button';
  createBtn.className = 'btn-primary';
  createBtn.textContent = 'Agendar neste turno';
  createBtn.addEventListener('click', () => {
    closeSlotModal();
    openCreateEventModal(dateKey, shift.id);
  });

  wrap.append(msg, createBtn);
  openSlotModal(`${shift.label} · ${formatDayShort(dateKey)}`, shift.windowText, wrap);
}

function openEventDetailsModal(eventId) {
  const ev = uiState.state.events.find((e) => e.id === eventId);
  if (!ev) return;

  const cat = getCategory(ev.categoryId);
  const effectiveStatus = computeEffectiveStatus(ev);

  const wrap = document.createElement('div');
  wrap.style.display = 'flex';
  wrap.style.flexDirection = 'column';
  wrap.style.gap = '12px';

  const info = document.createElement('div');
  info.innerHTML = `
    <div style="font-size:0.95rem;font-weight:700;">${ev.title}</div>
    <div class="event-meta">Categoria: ${cat.name} · Turno: ${ev.shiftId} · Data: ${formatDayShort(ev.dateKey)}</div>
    <div class="event-meta" style="margin-top:4px;">Status atual: <strong>${effectiveStatus.replace('_', ' ')}</strong></div>
  `;
  wrap.appendChild(info);

  const statusBtns = document.createElement('div');
  statusBtns.style.display = 'flex';
  statusBtns.style.flexWrap = 'wrap';
  statusBtns.style.gap = '8px';

  const markDoneBtn = document.createElement('button');
  markDoneBtn.type = 'button';
  markDoneBtn.className = 'btn-secondary';
  markDoneBtn.textContent = 'Marcar realizado';
  markDoneBtn.addEventListener('click', async () => {
    ev.status = 'realizado';
    await repo.save(uiState.state);
    closeSlotModal();
    renderAll();
  });

  const markMissedBtn = document.createElement('button');
  markMissedBtn.type = 'button';
  markMissedBtn.className = 'btn-secondary';
  markMissedBtn.textContent = 'Marcar não realizado';
  markMissedBtn.addEventListener('click', async () => {
    ev.status = 'nao_realizado';
    await repo.save(uiState.state);
    closeSlotModal();
    renderAll();
  });

  const unalterableToggle = document.createElement('label');
  unalterableToggle.className = 'checkbox-row';
  const unaltInput = document.createElement('input');
  unaltInput.type = 'checkbox';
  unaltInput.checked = Boolean(ev.unalterable);
  unaltInput.addEventListener('change', async () => {
    ev.unalterable = unaltInput.checked;
    await repo.save(uiState.state);
    renderAll();
  });
  const unaltText = document.createElement('span');
  unaltText.textContent = 'Evento inalterável (bloquear compensação)';
  unalterableToggle.append(unaltInput, unaltText);

  const delBtn = createDeleteButton(ev);
  delBtn.addEventListener('click', () => closeSlotModal(), { once: true });

  statusBtns.append(markDoneBtn, markMissedBtn, delBtn);
  wrap.append(statusBtns, unalterableToggle);

  openSlotModal(ev.title, formatDayFull(ev.dateKey), wrap);
}

function openCreateEventModal(defaultDateKey = uiState.anchorDateKey, defaultShiftId = 'manha') {
  const form = document.createElement('form');
  form.style.display = 'flex';
  form.style.flexDirection = 'column';
  form.style.gap = '10px';

  form.innerHTML = `
    <div class="form-field">
      <label class="form-label" for="evTitleInput">Título</label>
      <input id="evTitleInput" class="form-input" type="text" required placeholder="Ex.: Ensaio / Estudo" />
    </div>
    <div class="form-field">
      <label class="form-label" for="evDateInput">Data</label>
      <input id="evDateInput" class="form-input" type="date" value="${defaultDateKey}" required />
    </div>
    <div class="form-field">
      <label class="form-label" for="evShiftSelect">Turno</label>
      <select id="evShiftSelect" class="form-select">
        ${SHIFTS.map((s) => `<option value="${s.id}" ${s.id === defaultShiftId ? 'selected' : ''}>${s.label} (${s.windowText})</option>`).join('')}
      </select>
    </div>
    <div class="form-field">
      <label class="form-label" for="evCatSelect">Categoria</label>
      <select id="evCatSelect" class="form-select">
        ${uiState.state.categories.map((c) => `<option value="${c.id}">${c.name}</option>`).join('')}
      </select>
    </div>
    <label class="checkbox-row">
      <input id="evUnalterableInput" type="checkbox" />
      <span>Evento inalterável</span>
    </label>
    <div class="modal-actions-row">
      <button type="submit" class="btn-primary">Salvar evento</button>
    </div>
  `;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = form.querySelector('#evTitleInput').value.trim();
    const dateKey = form.querySelector('#evDateInput').value;
    const shiftId = form.querySelector('#evShiftSelect').value;
    const categoryId = form.querySelector('#evCatSelect').value;
    const unalterable = form.querySelector('#evUnalterableInput').checked;

    if (!title || !dateKey) return;

    const alreadyHasShiftEvent = uiState.state.events.some(
      (item) => item.dateKey === dateKey && item.shiftId === shiftId
    );
    if (alreadyHasShiftEvent) {
      showToast('Já existe 1 evento neste turno.');
      return;
    }

    uiState.state.events.push({
      id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title,
      dateKey,
      shiftId,
      categoryId,
      status: 'pendente',
      unalterable
    });

    await repo.save(uiState.state);
    closeToolModal();
    uiState.anchorDateKey = dateKey;
    renderAll();
    showToast('Evento criado.');
  });

  openToolModal('Novo evento', '1 evento por turno', form);
}

function openCategoriesModal() {
  const wrap = document.createElement('div');
  wrap.style.display = 'flex';
  wrap.style.flexDirection = 'column';
  wrap.style.gap = '8px';

  for (const cat of uiState.state.categories) {
    const row = document.createElement('div');
    row.className = 'event-card';
    row.innerHTML = `
      <div class="event-main-info">
        <span class="category-dot" style="background:${cat.color}"></span>
        <div>
          <div class="event-title">${cat.name}</div>
          <div class="event-meta">Prioridade ${cat.priority}${cat.fixed ? ' · Categoria fixa' : ''}</div>
        </div>
      </div>
    `;
    wrap.appendChild(row);
  }

  openToolModal('Categorias', 'Hierarquia e fixação', wrap);
}

function openCompensationsModal() {
  const engine = new CompensationEngine(uiState.state);
  const monthKey = getMonthKey(uiState.anchorDateKey);
  const wrap = document.createElement('div');
  wrap.style.display = 'flex';
  wrap.style.flexDirection = 'column';
  wrap.style.gap = '10px';

  const candidates = uiState.state.events.filter((ev) => {
    const cat = getCategory(ev.categoryId);
    const st = computeEffectiveStatus(ev);
    return (
      getMonthKey(ev.dateKey) === monthKey &&
      !ev.unalterable &&
      !cat.fixed &&
      (st === 'nao_realizado' || ev.status === 'nao_realizado')
    );
  });

  if (candidates.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'event-meta';
    empty.textContent = `Sem eventos elegíveis para compensação em ${monthKey}.`;
    wrap.appendChild(empty);
  } else {
    for (const ev of candidates) {
      const targets = engine.getAllowedReallocationTargets(ev.categoryId, monthKey);
      const card = document.createElement('div');
      card.className = 'event-card';

      const info = document.createElement('div');
      info.innerHTML = `<div class="event-title">${ev.title}</div>
        <div class="event-meta">Origem: ${formatDayShort(ev.dateKey)} (${ev.shiftId})</div>`;

      const compBtn = document.createElement('button');
      compBtn.type = 'button';
      compBtn.className = 'btn-primary';
      compBtn.textContent = targets.length ? 'Compensar' : 'Sem vaga';
      compBtn.disabled = targets.length === 0;
      compBtn.addEventListener('click', async () => {
        const nextSlot = targets[0];
        const res = engine.reallocateWithinMonth(ev.id, nextSlot.dateKey, nextSlot.shiftId);
        if (res.ok) {
          await repo.save(uiState.state);
          closeToolModal();
          renderAll();
          showToast(`Compensado para ${formatDayShort(nextSlot.dateKey)}.`);
        } else {
          showToast(res.reason);
        }
      });

      card.append(info, compBtn);
      wrap.appendChild(card);
    }
  }

  openToolModal('Compensação mensal', `Escopo: ${monthKey} (sem cruzar mês)`, wrap);
}

/* Eventos de navegação */
els.capsuleBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    uiState.view = btn.dataset.view;
    renderAll();
  });
});

els.prevPeriodBtn.addEventListener('click', () => {
  triggerArrowRingAnimation(els.prevPeriodBtn);
  const delta = uiState.view === 'day' ? -1 : uiState.view === 'week' ? -7 : -30;
  uiState.anchorDateKey = addDays(uiState.anchorDateKey, delta);
  renderAll();
});

els.nextPeriodBtn.addEventListener('click', () => {
  triggerArrowRingAnimation(els.nextPeriodBtn);
  const delta = uiState.view === 'day' ? 1 : uiState.view === 'week' ? 7 : 30;
  uiState.anchorDateKey = addDays(uiState.anchorDateKey, delta);
  renderAll();
});

els.todayBtn.addEventListener('click', () => {
  uiState.anchorDateKey = getTodayKey();
  renderAll();
});

els.navNewEventBtn.addEventListener('click', () => openCreateEventModal(uiState.anchorDateKey, 'manha'));
els.navCategoriesBtn.addEventListener('click', openCategoriesModal);
els.navCompensationsBtn.addEventListener('click', openCompensationsModal);

(async function init() {
  uiState.state = await repo.load();
  renderAll();
})();
