import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { GO_TO } from '../utils/shortcuts';
import { shortcutsAllowed } from '../utils/keyboard';

const GlobalShortcuts = () => {
  const navigate = useNavigate();
  const pendingTimer = useRef(null);

  useEffect(() => {
    let waitingForDestination = false;

    const clearPending = () => {
      waitingForDestination = false;
      window.clearTimeout(pendingTimer.current);
    };

    const handleKeyDown = event => {
      if (
        event.defaultPrevented
        || event.repeat
        || event.altKey
        || event.ctrlKey
        || event.metaKey
        || event.shiftKey
        || !shortcutsAllowed(event)
      ) {
        clearPending();
        return;
      }
      if (event.repeat) return;

      const key = event.key.toLowerCase();
      if (waitingForDestination) {
        clearPending();
        const destination = GO_TO.find(item => item.key === key);
        if (destination) {
          event.preventDefault();
          event.stopPropagation();
          navigate(destination.path);
          return;
        }
        if (/^[a-z]$/.test(key) && key !== 'g') {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      }

      if (key === 'g') {
        waitingForDestination = true;
        pendingTimer.current = window.setTimeout(clearPending, 1000);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      clearPending();
    };
  }, [navigate]);

  return null;
};

export default GlobalShortcuts;
