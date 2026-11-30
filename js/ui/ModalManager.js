export class ModalManager {
  constructor() {
    this.backdrop = document.getElementById('modal-backdrop');
    this.titleEl = document.getElementById('modal-title');
    this.bodyEl = document.getElementById('modal-body');
    this.closeBtn = document.getElementById('modal-close');
    this.appMain = document.getElementById('app-main');
    this._previousFocus = null;
    this._onDismiss = null;

    const handleDismiss = () => {
      if (typeof this._onDismiss === 'function') {
        const cb = this._onDismiss;
        this._onDismiss = null;
        cb();
        return;
      }
      this.close();
    };

    this.closeBtn.addEventListener('click', handleDismiss);
    this._bindDragToDismiss(handleDismiss);
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) handleDismiss();
    });
    this.backdrop.addEventListener(
      'touchmove',
      (e) => {
        if (!e.target.closest('.modal-sheet')) {
          e.preventDefault();
        }
      },
      { passive: false }
    );
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.backdrop.classList.contains('hidden')) {
        handleDismiss();
      }
    });
  }

  _bindDragToDismiss(handleDismiss) {
    const handle = this.backdrop.querySelector('.modal-handle');
    const sheet = this.backdrop.querySelector('.modal-sheet');
    if (!handle || !sheet) return;

    const dismissDistance = 105;
    let activePointerId = null;
    let startY = 0;
    let deltaY = 0;

    const reset = (animate = true) => {
      sheet.classList.remove('is-dragging');
      if (animate) sheet.style.transform = '';
      else sheet.style.removeProperty('transform');
      activePointerId = null;
      deltaY = 0;
    };

    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      if (this.backdrop.classList.contains('hidden')) return;
      activePointerId = event.pointerId;
      startY = event.clientY;
      deltaY = 0;
      sheet.classList.add('is-dragging');
      handle.setPointerCapture?.(event.pointerId);
    });

    handle.addEventListener('pointermove', (event) => {
      if (event.pointerId !== activePointerId) return;
      deltaY = Math.max(0, event.clientY - startY);
      sheet.style.transform = `translate3d(0, ${deltaY}px, 0)`;
    });

    const finish = (event) => {
      if (event.pointerId !== activePointerId) return;
      const shouldDismiss = deltaY >= dismissDistance;
      reset(true);
      if (shouldDismiss) handleDismiss();
    };

    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
  }


  open(title, contentNodeOrHTML, { onDismiss = null } = {}) {
    this._onDismiss = onDismiss;
    this._previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.titleEl.textContent = title;
    this.bodyEl.innerHTML = '';
    if (typeof contentNodeOrHTML === 'string') {
      this.bodyEl.innerHTML = contentNodeOrHTML;
    } else {
      this.bodyEl.appendChild(contentNodeOrHTML);
    }
    document.documentElement.classList.add('modal-open');
    document.body.classList.add('modal-open');
    if (this.appMain) this.appMain.classList.add('modal-open');

    this.backdrop.classList.remove('hidden');
    this.backdrop.setAttribute('aria-hidden', 'false');

    const focusable = this.bodyEl.querySelector('input, select, textarea, button');
    if (focusable && typeof focusable.focus === 'function') {
      focusable.focus();
    } else if (this.closeBtn && typeof this.closeBtn.focus === 'function') {
      this.closeBtn.focus();
    }
  }

  close() {
    this._onDismiss = null;
    this.backdrop.classList.add('hidden');
    this.backdrop.setAttribute('aria-hidden', 'true');
    this.bodyEl.innerHTML = '';

    document.documentElement.classList.remove('modal-open');
    document.body.classList.remove('modal-open');
    if (this.appMain) this.appMain.classList.remove('modal-open');

    if (this._previousFocus && typeof this._previousFocus.focus === 'function') {
      this._previousFocus.focus();
      this._previousFocus = null;
    }
  }
}
