import { useEffect } from 'react';

/**
 * Safari's keyboard can shrink the visual viewport without shrinking CSS vh.
 * Expose its visible bounds for guest sheets and hide fixed navigation while
 * an editable field is obscured by an open keyboard. Never disable pinch zoom.
 */
export function useGuestViewport(isPortal: boolean) {
  useEffect(() => {
    if (!isPortal) return;
    const root = document.documentElement;
    const viewport = window.visualViewport;
    if (!viewport) return;
    let frame = 0;
    let baselineHeight = viewport.height;
    let baselineWidth = viewport.width;
    let keyboardOpen = false;
    const update = () => {
      if (Math.abs(viewport.scale - 1) > 0.05) {
        keyboardOpen = false;
        root.removeAttribute('data-guest-keyboard');
        root.style.removeProperty('--guest-visible-height');
        root.style.removeProperty('--guest-visible-top');
        return;
      }
      const active = document.activeElement;
      const editing = active instanceof HTMLElement &&
        (active.matches('textarea:not([readonly]), input:not([readonly]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="button"]):not([type="submit"])') || active.isContentEditable);
      if (Math.abs(viewport.width - baselineWidth) > 40) {
        baselineWidth = viewport.width;
        baselineHeight = viewport.height;
        keyboardOpen = false;
      } else if (!editing && !keyboardOpen) {
        baselineHeight = viewport.height;
      } else {
        baselineHeight = Math.max(baselineHeight, viewport.height, window.innerHeight);
      }
      // A button tap can blur the input before iOS finishes dismissing its
      // keyboard. Do not move the sheet/composer mid-tap; wait for recovery.
      keyboardOpen = (editing || keyboardOpen) && baselineHeight - viewport.height > 120;
      root.toggleAttribute('data-guest-keyboard', keyboardOpen);
      root.style.setProperty('--guest-visible-height', `${Math.round(viewport.height)}px`);
      root.style.setProperty('--guest-visible-top', `${Math.max(0, Math.round(viewport.offsetTop))}px`);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    viewport.addEventListener('resize', schedule);
    viewport.addEventListener('scroll', schedule);
    window.addEventListener('resize', schedule);
    document.addEventListener('focusin', schedule);
    document.addEventListener('focusout', schedule);
    update();
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', schedule);
      viewport.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      document.removeEventListener('focusin', schedule);
      document.removeEventListener('focusout', schedule);
      root.removeAttribute('data-guest-keyboard');
      root.style.removeProperty('--guest-visible-height');
      root.style.removeProperty('--guest-visible-top');
    };
  }, [isPortal]);
}
