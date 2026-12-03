export class ModalManager {
  constructor() {
    this.backdrop = document.getElementById('modal-backdrop');
    this.titleEl = document.getElementById('modal-title');
    this.bodyEl = document.getElementById('modal-body');
    this.closeBtn = document.getElementById('modal-close');
    this.sheetEl = this.backdrop.querySelector('.modal-sheet');
    this.appShell = document.querySelector('.app-shell');
    this.appMain = document.getElementById('app-main');
    this._previousFocus = null;
    this._onDismiss = null;
    this._handleFocusTrap = this._handleFocusTrap.bind(this);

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


  _getFocusableElements() {
    if (!this.sheetEl) return [];
    const selector = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.from(this.sheetEl.querySelectorAll(selector)).filter((el) => {
      const style = window.getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden';
    });
  }

  _handleFocusTrap(e) {
    if (e.key !== 'Tab' || this.backdrop.classList.contains('hidden')) return;
    const focusables = this._getFocusableElements();
    if (focusables.length === 0) {
      e.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey) {
      if (document.activeElement === first || !this.sheetEl.contains(document.activeElement)) {
        e.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !this.sheetEl.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
    }
  }

  open(title, contentNodeOrText, { onDismiss = null } = {}) {
    this._onDismiss = onDismiss;
    this._previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.titleEl.textContent = title;
    this.bodyEl.innerHTML = '';
    if (contentNodeOrText instanceof Node) {
      this.bodyEl.appendChild(contentNodeOrText);
    } else if (typeof contentNodeOrText === 'string') {
      const p = document.createElement('p');
      p.className = 'modal-text-body';
      p.textContent = contentNodeOrText;
      this.bodyEl.appendChild(p);
    }
    document.documentElement.classList.add('modal-open');
    document.body.classList.add('modal-open');
    if (this.appMain) this.appMain.classList.add('modal-open');
    if (this.appShell) this.appShell.inert = true;

    this.backdrop.classList.remove('hidden');
    this.backdrop.setAttribute('aria-hidden', 'false');
    document.addEventListener('keydown', this._handleFocusTrap);

    const focusable = this.bodyEl.querySelector('input:not([type="hidden"]), select, textarea, button');
    if (focusable && typeof focusable.focus === 'function') {
      focusable.focus();
    } else if (this.closeBtn && typeof this.closeBtn.focus === 'function') {
      this.closeBtn.focus();
    }
  }

  close() {
    this._onDismiss = null;
    document.removeEventListener('keydown', this._handleFocusTrap);
    this.backdrop.classList.add('hidden');
    this.backdrop.setAttribute('aria-hidden', 'true');
    this.bodyEl.innerHTML = '';

    document.documentElement.classList.remove('modal-open');
    document.body.classList.remove('modal-open');
    if (this.appMain) this.appMain.classList.remove('modal-open');
    if (this.appShell) this.appShell.inert = false;

    if (this._previousFocus && typeof this._previousFocus.focus === 'function') {
      this._previousFocus.focus();
      this._previousFocus = null;
    }
  }
}
