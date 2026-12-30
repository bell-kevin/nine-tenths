import { useEffect, useRef } from 'react';

/**
 * While something is open over the page, the phone's Back button closes that
 * instead of leaving the site. "onBack" says whether anything is still open.
 */
export function useBack(open: boolean, onBack: () => boolean) {
  const back = useRef(onBack);
  useEffect(() => {
    back.current = onBack;
  });
  useEffect(() => {
    if (!open) return;
    history.pushState({ sheet: true }, '');
    const went = () => {
      if (back.current()) history.pushState({ sheet: true }, '');
    };
    addEventListener('popstate', went);
    return () => {
      removeEventListener('popstate', went);
      if ((history.state as { sheet?: boolean } | null)?.sheet) history.back();
    };
  }, [open]);
}
