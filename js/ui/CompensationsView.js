import { formatDayShort } from '../domain/DateUtils.js';
import { SHIFTS } from '../domain/entities.js';
import { escapeHtml } from './domUtils.js';

export class CompensationsView {
  constructor({ container, repo, compensationEngine, modal, onStateChange, showToast }) {
    this.container = container;
    this.repo = repo;
    this.engine = compensationEngine;
    this.modal = modal;
    this.onStateChange = onStateChange;
    this.showToast = showToast;
  }

  async render(anchorDate) {
    const logs = await this.repo.getCompensationLogs();

    const activeLogs = logs.filter((l) => l.status !== 'reverted');
    const hasPendingLogs = activeLogs.some((l) => l.status === 'pending_review');

    this.container.innerHTML = `
      <header class="view-header">
        <div>
          <h1 class="view-title">Compensações e Ajustes</h1>
        </div>
      </header>

      <h2 class="field-label section-heading">Fila de Revisão e Histórico (${activeLogs.length})</h2>
      <div class="log-list" id="comp-log-list"></div>

      ${
        activeLogs.length > 0
          ? `
        <div class="panel-card bulk-actions-card">
          ${
            hasPendingLogs
              ? `<button type="button" class="btn btn-success" id="btn-confirm-all">Confirmar todos</button>`
              : ''
          }
          <button type="button" class="btn btn-danger" id="btn-undo-all">Desfazer todos</button>
        </div>
      `
          : ''
      }
    `;

    const listEl = this.container.querySelector('#comp-log-list');
    if (activeLogs.length === 0) {
      listEl.innerHTML = `
        <div class="panel-card empty-state-card">
          <p class="empty-state-title">Nenhuma compensação ativa</p>
          <p class="empty-state-desc">Quando um turno for realocado automaticamente, ele aparecerá aqui para revisão.</p>
        </div>
      `;
      return;
    }

    const confirmAllBtn = this.container.querySelector('#btn-confirm-all');
    if (confirmAllBtn) {
      confirmAllBtn.addEventListener('click', async () => {
        const count = await this.engine.confirmAllPending();
        this.showToast(`${count} compensação(ões) confirmada(s).`);
        await this.onStateChange();
      });
    }

    const undoAllBtn = this.container.querySelector('#btn-undo-all');
    if (undoAllBtn) {
      undoAllBtn.addEventListener('click', () => {
        this._confirmUndoAllModal(activeLogs.length);
      });
    }

    for (const log of activeLogs) {
      const card = document.createElement('article');
      card.className = `log-card ${log.status === 'confirmed' ? 'confirmed' : 'pending-review'}`;

      const chainHtml =
        log.chain_steps && log.chain_steps.length > 0
          ? `<div class="log-chain"><strong>Efeito Dominó Executado:</strong>${log.chain_steps
              .map((s) => `<span>${escapeHtml(s)}</span>`)
              .join('')}</div>`
          : '';

      card.innerHTML = `
        <div class="log-card-header">
          <span class="status-pill ${log.status === 'confirmed' ? 'realizado' : 'pendente'}">
            ${log.status === 'confirmed' ? 'Confirmado' : 'Aguardando Revisão'}
          </span>
          <span class="log-card-date">${new Date(log.created_at).toLocaleString('pt-BR')}</span>
        </div>
        <p class="log-reason">${escapeHtml(log.reason_human)}</p>
        ${chainHtml}
        <div class="log-actions">
          ${
            log.status === 'pending_review'
              ? `<button type="button" class="btn btn-success btn-confirm">Confirmar</button>`
              : ''
          }
          <button type="button" class="btn btn-danger btn-undo">Desfazer</button>
          <button type="button" class="btn btn-secondary btn-reallocate">Realocar Manualmente</button>
        </div>
      `;

      const confirmBtn = card.querySelector('.btn-confirm');
      if (confirmBtn) {
        confirmBtn.addEventListener('click', async () => {
          await this.engine.confirmCompensation(log.id);
          this.showToast('Realocação confirmada.');
          await this.onStateChange();
        });
      }

      card.querySelector('.btn-undo').addEventListener('click', async () => {
        await this.engine.rollbackCompensation(log.id);
        this.showToast('Estado anterior restaurado.');
        await this.onStateChange();
      });

      card.querySelector('.btn-reallocate').addEventListener('click', async () => {
        const alternatives = await this.engine.getAlternativeSlotsForLog(log.id);
        this._openManualReallocateModal(log, alternatives);
      });

      listEl.appendChild(card);
    }
  }

  _confirmUndoAllModal(totalCount) {
    const wrap = document.createElement('div');
    wrap.className = 'form-grid';
    wrap.innerHTML = `
      <p class="modal-text-body">
        Deseja desfazer todas as <strong>${totalCount}</strong> compensação(ões) ativa(s) e restaurar os turnos originais?
      </p>
      <div class="modal-footer-actions">
        <button type="button" class="btn btn-secondary flex-1" id="undo-all-cancel">Cancelar</button>
        <button type="button" class="btn btn-danger flex-1" id="undo-all-confirm">Desfazer todos</button>
      </div>
    `;

    wrap.querySelector('#undo-all-cancel').addEventListener('click', () => this.modal.close());
    wrap.querySelector('#undo-all-confirm').addEventListener('click', async () => {
      const revertedCount = await this.engine.rollbackAllActive();
      this.modal.close();
      this.showToast(`${revertedCount} compensação(ões) desfeita(s).`);
      await this.onStateChange();
    });

    this.modal.open('Desfazer todas as compensações', wrap);
  }

  _openManualReallocateModal(log, alternatives) {
    const wrap = document.createElement('div');
    wrap.className = 'modal-option-list';

    if (alternatives.length === 0) {
      wrap.innerHTML = `<p class="modal-text-body">Não há outros turnos compatíveis disponíveis para esta categoria.</p>`;
    } else {
      for (const plan of alternatives.slice(0, 6)) {
        const item = document.createElement('div');
        item.className = 'panel-card modal-option-card';
        const shiftLabel = SHIFTS[plan.targetSlot.shift.toUpperCase()].label;

        item.innerHTML = `
          <div class="modal-option-title">
            ${formatDayShort(plan.targetSlot.date)} (${shiftLabel})
          </div>
          <div class="modal-option-desc">
            ${escapeHtml(plan.summary)}
          </div>
          <button type="button" class="btn btn-primary w-full">Escolher este turno</button>
        `;

        item.querySelector('button').addEventListener('click', async () => {
          await this.engine.reallocateLogToPlan(log.id, plan);
          this.modal.close();
          this.showToast('Turno atualizado manualmente.');
          await this.onStateChange();
        });

        wrap.appendChild(item);
      }
    }

    this.modal.open('Próximos Turnos Disponíveis', wrap);
  }
}
