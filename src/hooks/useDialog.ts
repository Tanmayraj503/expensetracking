import { useEffect, useRef } from 'react';

interface DialogEntry {
  id: number;
  onClose: () => void;
}

const dialogStack: DialogEntry[] = [];
let nextDialogId = 1;
let savedBodyOverflow = '';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/** Returns true when any dialog registered with useDialog is currently open. */
export function hasOpenDialog(): boolean {
  return dialogStack.length > 0;
}

/**
 * Registers a modal dialog with the shared LIFO Escape stack, traps Tab focus
 * inside the returned ref, restores focus to the trigger on close, and locks
 * body scrolling while at least one dialog is open.
 */
export function useDialog<T extends HTMLElement = HTMLDivElement>(
  isOpen: boolean,
  onClose: () => void
) {
  const dialogRef = useRef<T | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;

    const id = nextDialogId++;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    if (dialogStack.length === 0) {
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    dialogStack.push({ id, onClose: () => onCloseRef.current() });

    // Move focus inside the dialog if focus isn't already there (e.g. autoFocus)
    const rafId = window.requestAnimationFrame(() => {
      const container = dialogRef.current;
      if (!container) return;
      if (!container.contains(document.activeElement)) {
        const firstFocusable = container.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        if (firstFocusable) {
          firstFocusable.focus();
        } else {
          container.focus();
        }
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      // Only the topmost dialog responds to Escape or Tab trapping
      const top = dialogStack[dialogStack.length - 1];
      if (!top || top.id !== id) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key === 'Tab') {
        const container = dialogRef.current;
        if (!container) return;
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);

        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (e.shiftKey) {
          if (active === first || !container.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last || !container.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    // Capture phase so nested dialogs handle Escape before global window listeners
    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', handleKeyDown, true);

      const idx = dialogStack.findIndex((entry) => entry.id === id);
      if (idx !== -1) {
        dialogStack.splice(idx, 1);
      }
      if (dialogStack.length === 0) {
        document.body.style.overflow = savedBodyOverflow;
      }
      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, [isOpen]);

  return dialogRef;
}
