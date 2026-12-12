import { useEffect } from 'react';

interface ShortcutConfig {
  key: string; // e.g. 'k', 'n', 'l', '/'
  meta?: boolean; // CMD/Windows key
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  callback: (e: KeyboardEvent) => void;
}

export const useKeyboardShortcuts = (shortcuts: ShortcutConfig[]) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if typing inside input, textarea, or select fields unless it's the search toggle (which we might want to capture)
      const target = e.target as HTMLElement;
      const isInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;

      for (const sc of shortcuts) {
        // Match base key case-insensitively
        const keyMatch = e.key.toLowerCase() === sc.key.toLowerCase();
        
        // Command / Ctrl key mapping (cross-platform meta vs ctrl)
        const isMetaPressed = e.metaKey || e.ctrlKey;
        const metaMatch = sc.meta ? isMetaPressed : true;
        const ctrlMatch = sc.ctrl ? e.ctrlKey : true;
        const altMatch = sc.alt ? e.altKey : true;
        const shiftMatch = sc.shift ? e.shiftKey : true;

        // Special exceptions: we can allow search toggle (meta+k) inside input fields
        if (isInput && sc.key.toLowerCase() !== 'k' && sc.key !== '/') {
          continue;
        }

        if (keyMatch && metaMatch && ctrlMatch && altMatch && shiftMatch) {
          e.preventDefault();
          sc.callback(e);
          break;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [shortcuts]);
};
