import { createRecurrence, EVENT_STATUS, SHIFT_ORDER, SHIFTS } from '../domain/entities.js';
import { toDateStr } from '../domain/DateUtils.js';
import { escapeHtml } from './domUtils.js';

const DAYS_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export class RecurrencesView {
  constructor({ container, repo, modal, onStateChange, showToast, onBackToSettings = null }) {
    this.container = container;
    this.repo = repo;
    this.modal = modal;
    this.onStateChange = onStateChange;
    this.showToast = showToast;
    this.onBackToSettings = onBackToSettings;
  }

  async render() {
    const [categories, recurrences] = await Promise.all([
      this.repo.getCategories(),
      this.repo.getRecurrences()
    ]);
    const catMap = new Map(categories.map((c) => [c.id, c]));

    const backBtnHtml = typeof this.onBackToSettings === 'function'
      ? `
        <button type="button" class="subpage-back-btn" id="btn-back-to-settings" aria-label="Voltar para Ajustes">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="15 18 9 12 15 6"></polyline>
          </svg>
          <span>Ajustes</span>
        </button>
      `
      : '';

    this.container.innerHTML = `
      ${backBtnHtml}
      <header class="view-header">
        <div>
          <h1 class="view-title">Recorrências</h1>
          <p class="view-subtitle">Padrões semanais ou mensais aplicados automaticamente na agenda</p>
        </div>
        <button type="button" class="btn btn-primary" id="btn-new-rec">+ Nova Recorrência</button>
      </header>

      <h2 class="field-label section-heading">Regras Ativas (${recurrences.length})</h2>
      <div id="rec-list" class="log-list"></div>
    `;

    const backBtn = this.container.querySelector('#btn-back-to-settings');
    if (backBtn && typeof this.onBackToSettings === 'function') {
      backBtn.addEventListener('click', () => this.onBackToSettings());
    }

    this.container.querySelector('#btn-new-rec').addEventListener('click', () => {
      this._openRecurrenceModal(null, categories);
    });

    const listEl = this.container.querySelector('#rec-list');
    if (recurrences.length === 0) {
      listEl.innerHTML = `
        <div class="panel-card empty-state-card">
          <p class="empty-state-title">Nenhuma regra recorrente ainda</p>
          <p class="empty-state-desc">Crie rotinas semanais ou mensais para preencher automaticamente seus turnos.</p>
          <button type="button" class="btn btn-primary" id="btn-empty-new-rec">+ Criar primeira recorrência</button>
        </div>
      `;
      listEl.querySelector('#btn-empty-new-rec').addEventListener('click', () => {
        this._openRecurrenceModal(null, categories);
      });
      return;
    }

    for (const rec of recurrences) {
      const cat = catMap.get(rec.category_id);
      const whenLabel =
        rec.frequency === 'weekly'
          ? rec.days_of_week.map((d) => DAYS_PT[d]).join(', ')
          : `Todo dia ${rec.day_of_month}`;
      const shiftsLabel = rec.shifts.map((s) => SHIFTS[s.toUpperCase()].label).join(', ');

      const item = document.createElement('div');
      item.className = 'cat-struct-card';
      item.style.setProperty('--cat-color', cat ? cat.color : '#64748B');
      item.innerHTML = `
        <div class="cat-struct-top">
          <span class="cat-struct-title">${escapeHtml(rec.title)}</span>
          <div class="row-actions">
            <button type="button" class="btn btn-secondary btn-edit-rec">Editar</button>
            <button type="button" class="icon-action-btn btn-delete btn-del-rec" aria-label="Remover recorrência" title="Remover">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
            </button>
          </div>
        </div>
        <div class="cat-struct-rows">
          <div class="cat-struct-row">
            <span class="cat-struct-key">Categoria</span>
            <span class="cat-struct-val">${cat ? escapeHtml(cat.name) : ''}</span>
          </div>
          <div class="cat-struct-row">
            <span class="cat-struct-key">Frequência</span>
            <span class="cat-struct-val">${whenLabel}</span>
          </div>
          <div class="cat-struct-row">
            <span class="cat-struct-key">Turnos</span>
            <span class="cat-struct-val">${shiftsLabel}</span>
          </div>
        </div>
      `;

      item.querySelector('.btn-edit-rec').addEventListener('click', () => {
        this._openRecurrenceModal(rec, categories);
      });

      item.querySelector('.btn-del-rec').addEventListener('click', () => {
        this._confirmDeleteRecurrence(rec);
      });

      listEl.appendChild(item);
    }
  }

  _openRecurrenceModal(rec, categories) {
    const isEdit = Boolean(rec);
    const draft = isEdit
      ? rec
      : {
          title: '',
          category_id: categories[0]?.id || '',
          frequency: 'weekly',
          days_of_week: [0],
          day_of_month: 1,
          shifts: ['morning']
        };

    const isWeekly = draft.frequency === 'weekly';
    const form = document.createElement('form');
    form.className = 'form-grid';

    form.innerHTML = `
      <div class="form-grid form-grid-2">
        <div class="field-group">
          <label class="field-label" for="modal-rec-title">Nome do Bloco</label>
          <input class="input-control" id="modal-rec-title" type="text" required placeholder="Ex: Culto Dominical" value="${escapeHtml(draft.title)}" />
        </div>
        <div class="field-group">
          <label class="field-label" for="modal-rec-cat">Categoria</label>
          <select class="input-control" id="modal-rec-cat">
            ${categories
              .map(
                (c) =>
                  `<option value="${c.id}" ${c.id === draft.category_id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
              )
              .join('')}
          </select>
        </div>
      </div>

      <div class="form-grid form-grid-2">
        <div class="field-group">
          <label class="field-label" for="modal-rec-freq">Frequência</label>
          <select class="input-control" id="modal-rec-freq">
            <option value="weekly" ${isWeekly ? 'selected' : ''}>Semanal (Dias da semana)</option>
            <option value="monthly" ${!isWeekly ? 'selected' : ''}>Mensal (Dia fixo do mês)</option>
          </select>
        </div>
        <div class="field-group" id="modal-rec-dom-group" style="display:${isWeekly ? 'none' : 'flex'};">
          <label class="field-label" for="modal-rec-dom">Dia do Mês (1 a 31)</label>
          <input class="input-control" id="modal-rec-dom" type="number" min="1" max="31" value="${draft.day_of_month || 1}" />
        </div>
      </div>

      <div class="field-group" id="modal-rec-dow-group" style="display:${isWeekly ? 'flex' : 'none'};">
        <span class="field-label">Dias da Semana</span>
        <div class="checkbox-pills" id="modal-rec-dow-pills">
          ${DAYS_PT.map((name, idx) => {
            const selected = (draft.days_of_week || []).includes(idx);
            return `<button type="button" class="pill-toggle ${selected ? 'selected' : ''}" data-dow="${idx}" aria-pressed="${selected}">${name}</button>`;
          }).join('')}
        </div>
      </div>

      <div class="field-group">
        <span class="field-label">Turnos Aplicados</span>
        <div class="checkbox-pills" id="modal-rec-shift-pills">
          ${SHIFT_ORDER.map((sId) => {
            const s = SHIFTS[sId.toUpperCase()];
            const selected = (draft.shifts || []).includes(sId);
            return `<button type="button" class="pill-toggle ${selected ? 'selected' : ''}" data-shift="${sId}" aria-pressed="${selected}">${s.label}</button>`;
          }).join('')}
        </div>
      </div>

      <div class="modal-footer-actions">
        <button type="button" class="btn btn-secondary flex-1" id="modal-rec-cancel">Cancelar</button>
        <button type="submit" class="btn btn-primary flex-1">Salvar</button>
      </div>
    `;

    const freqSelect = form.querySelector('#modal-rec-freq');
    const dowGroup = form.querySelector('#modal-rec-dow-group');
    const domGroup = form.querySelector('#modal-rec-dom-group');

    freqSelect.addEventListener('change', () => {
      const weekly = freqSelect.value === 'weekly';
      dowGroup.style.display = weekly ? 'flex' : 'none';
      domGroup.style.display = weekly ? 'none' : 'flex';
    });

    form.querySelectorAll('.pill-toggle').forEach((pill) => {
      pill.addEventListener('click', () => {
        pill.classList.toggle('selected');
        pill.setAttribute('aria-pressed', String(pill.classList.contains('selected')));
      });
    });

    form.querySelector('#modal-rec-cancel').addEventListener('click', () => this.modal.close());

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const title = form.querySelector('#modal-rec-title').value.trim();
      const category_id = form.querySelector('#modal-rec-cat').value;
      const frequency = freqSelect.value;
      const days_of_week = Array.from(form.querySelectorAll('#modal-rec-dow-pills .selected')).map(
        (el) => Number(el.dataset.dow)
      );
      const day_of_month = Number(form.querySelector('#modal-rec-dom').value);
      const shifts = Array.from(form.querySelectorAll('#modal-rec-shift-pills .selected')).map(
        (el) => el.dataset.shift
      );

      if (shifts.length === 0) {
        this.showToast('Selecione ao menos um turno.');
        return;
      }

      if (frequency === 'weekly' && days_of_week.length === 0) {
        this.showToast('Selecione ao menos um dia da semana.');
        return;
      }

      const nextRec = createRecurrence({
        ...(isEdit ? rec : {}),
        title,
        category_id,
        frequency,
        days_of_week,
        day_of_month,
        shifts
      });

      await this.repo.saveRecurrence(nextRec);

      if (isEdit) {
        const todayStr = toDateStr(new Date());
        const allEvents = await this.repo.getEvents();
        const idsToDelete = allEvents
          .filter(
            (ev) =>
              ev.recurrence_id === rec.id &&
              ev.date >= todayStr &&
              ev.status === EVENT_STATUS.PENDING &&
              !ev.manual_status_override
          )
          .map((ev) => ev.id);

        if (idsToDelete.length > 0) {
          await this.repo.deleteEventsByIds(idsToDelete);
        }
      }

      this.modal.close();
      this.showToast(isEdit ? 'Recorrência atualizada.' : 'Regra recorrente criada.');
      await this.onStateChange();
    });

    this.modal.open(isEdit ? 'Editar Recorrência' : 'Nova Recorrência', form);
  }

  _confirmDeleteRecurrence(rec) {
    const wrap = document.createElement('div');
    wrap.className = 'form-grid';
    wrap.innerHTML = `
      <p class="modal-text-body">
        Deseja realmente remover a regra recorrente <strong>${escapeHtml(rec.title)}</strong> e todas as suas ocorrências futuras na agenda?
      </p>
      <div class="modal-footer-actions">
        <button type="button" class="btn btn-secondary flex-1" id="rec-del-cancel">Cancelar</button>
        <button type="button" class="btn btn-danger flex-1" id="rec-del-confirm">Remover</button>
      </div>
    `;

    wrap.querySelector('#rec-del-cancel').addEventListener('click', () => this.modal.close());
    wrap.querySelector('#rec-del-confirm').addEventListener('click', async () => {
      const snapshotRec = { ...rec };
      const allEvents = await this.repo.getEvents();
      const snapshotEvents = allEvents.filter((e) => e.recurrence_id === rec.id);

      await this.repo.deleteEventsByRecurrenceId(rec.id);
      await this.repo.deleteRecurrence(rec.id);
      this.modal.close();

      this.showToast('Recorrência removida.', 'Desfazer', async () => {
        await this.repo.saveRecurrence(snapshotRec);
        if (snapshotEvents.length > 0) await this.repo.saveEventsBulk(snapshotEvents);
        await this.onStateChange();
      });

      await this.onStateChange();
    });

    this.modal.open('Confirmar remoção de recorrência', wrap);
  }
}
