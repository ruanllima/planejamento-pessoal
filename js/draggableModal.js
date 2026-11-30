/**
 * Torna um modal sheet móvel ao arrastar pelo traço superior (handle) para baixo,
 * fechando-o ao ultrapassar o limiar sem alterar suas dimensões.
 */
export function attachDragToDismiss(backdropEl, sheetEl, dragZoneEl, onClose) {
  let startY = 0;
  let currentDeltaY = 0;
  let isDragging = false;
  const DISMISS_THRESHOLD = 110;

  const resetSheet = () => {
    sheetEl.classList.remove('is-dragging');
    sheetEl.style.transform = '';
    currentDeltaY = 0;
    isDragging = false;
  };

  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    isDragging = true;
    startY = e.clientY;
    currentDeltaY = 0;
    sheetEl.classList.add('is-dragging');
    dragZoneEl.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e) => {
    if (!isDragging) return;
    const delta = e.clientY - startY;
    currentDeltaY = delta > 0 ? delta : 0;
    sheetEl.style.transform = `translateY(${currentDeltaY}px)`;
  };

  const onPointerUp = () => {
    if (!isDragging) return;
    const shouldClose = currentDeltaY >= DISMISS_THRESHOLD;
    resetSheet();
    if (shouldClose) {
      onClose();
    }
  };

  dragZoneEl.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);

  backdropEl.addEventListener('click', (e) => {
    if (e.target === backdropEl) {
      resetSheet();
      onClose();
    }
  });

  return resetSheet;
}
