export class ModalManager {
  constructor() {
    this.backdrop = document.getElementById('modal-backdrop');
    this.sheet = this.backdrop.querySelector('.modal-sheet');
    this.handleZone = document.getElementById('modal-handle-zone');
    this.titleEl = document.getElementById('modal-title');
    this.bodyEl = document.getElementById('modal-body');
    this.closeBtn = document.getElementById('modal-close');
    this._previousFocus = null;
    this._onDismiss = null;
    this._isClosing = false;

    const handleDismiss = () => {
      if (typeof this._onDismiss === 'function') {
        const cb = this._onDismiss;
        this._onDismiss = null;
        cb();
        return;
      }
      this.close();
    };

    this._handleDismiss = handleDismiss;

    this.closeBtn.addEventListener('click', handleDismiss);
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) handleDismiss();
    });
    this.backdrop.addEventListener(
      'touchmove',
      (e) => {
        if (!e.target.closest('.modal-body')) {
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

    this._bindDragToClose();
  }

  _bindDragToClose() {
    if (!this.sheet || !this.handleZone) return;

    let startY = 0;
    let deltaY = 0;
    let dragging = false;

    const onStart = (clientY) => {
      if (this._isClosing) return;
      dragging = true;
      startY = clientY;
      deltaY = 0;
      this.sheet.classList.add('is-dragging');
    };

    const onMove = (clientY) => {
      if (!dragging) return;
      const raw = clientY - startY;
      deltaY = raw > 0 ? raw : raw * 0.18;
      this.sheet.style.transform = `translate3d(0, ${Math.max(0, deltaY)}px, 0)`;
    };

    const onEnd = () => {
      if (!dragging) return;
      dragging = false;
      this.sheet.classList.remove('is-dragging');

      const sheetHeight = this.sheet.offsetHeight || 400;
      const threshold = Math.min(130, sheetHeight * 0.24);

      if (deltaY > threshold) {
        this._animateCloseDown();
      } else {
        this.sheet.style.transform = 'translate3d(0, 0, 0)';
      }
    };

    this.handleZone.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      this.handleZone.setPointerCapture(e.pointerId);
      onStart(e.clientY);
    });

    this.handleZone.addEventListener('pointermove', (e) => {
      onMove(e.clientY);
    });

    this.handleZone.addEventListener('pointerup', onEnd);
    this.handleZone.addEventListener('pointercancel', onEnd);
  }

  _animateCloseDown() {
    if (this._isClosing) return;
    this._isClosing = true;
    this.sheet.style.transform = 'translate3d(0, 105%, 0)';
    setTimeout(() => {
      this._isClosing = false;
      this.sheet.style.transform = '';
      this._handleDismiss();
    }, 210);
  }

  open(title, contentNodeOrHTML, { onDismiss = null } = {}) {
    this._onDismiss = onDismiss;
    this._isClosing = false;
    this._previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.titleEl.textContent = title;
    this.bodyEl.innerHTML = '';
    this.bodyEl.scrollTop = 0;
    if (this.sheet) {
      this.sheet.classList.remove('is-dragging');
      this.sheet.style.transform = 'translate3d(0, 0, 0)';
    }
    if (typeof contentNodeOrHTML === 'string') {
      this.bodyEl.innerHTML = contentNodeOrHTML;
    } else {
      this.bodyEl.appendChild(contentNodeOrHTML);
    }
    document.documentElement.classList.add('modal-open');
    document.body.classList.add('modal-open');

    this.backdrop.classList.remove('hidden');
    this.backdrop.setAttribute('aria-hidden', 'false');

    const focusable = this.bodyEl.querySelector('input, select, textarea, button');
    if (focusable && typeof focusable.focus === 'function') {
      focusable.focus({ preventScroll: true });
    } else if (this.closeBtn && typeof this.closeBtn.focus === 'function') {
      this.closeBtn.focus({ preventScroll: true });
    }
  }

  close() {
    this._onDismiss = null;
    this._isClosing = false;
    if (this.sheet) {
      this.sheet.classList.remove('is-dragging');
      this.sheet.style.transform = '';
    }
    this.backdrop.classList.add('hidden');
    this.backdrop.setAttribute('aria-hidden', 'true');
    this.bodyEl.innerHTML = '';

    document.documentElement.classList.remove('modal-open');
    document.body.classList.remove('modal-open');

    if (this._previousFocus && typeof this._previousFocus.focus === 'function') {
      this._previousFocus.focus({ preventScroll: true });
      this._previousFocus = null;
    }
  }
}
