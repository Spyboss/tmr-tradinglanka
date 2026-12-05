import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Tour } from 'antd';
import { TOURS } from '../tours/tours';
import { useAuth } from './AuthContext';

const TourContext = createContext(null);

export const useTour = () => {
  const context = useContext(TourContext);
  if (!context) {
    throw new Error('useTour must be used within a TourProvider');
  }
  return context;
};

// Version the key so a rebuilt tour can be shown again to everyone.
const STORAGE_PREFIX = 'tmr.tour.v1';

const userKey = (user) => user?._id || user?.id || user?.email || 'anonymous';

const readSeen = (key) => {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    // Storage can be blocked in private mode. Treat it as not seen so the
    // tour still runs; it will simply open again on the next visit.
    return false;
  }
};

// antd Tour takes a DOM element or a function that returns one, never a CSS
// selector string. The selector is resolved on every step change so a step
// still finds its target after the page has re-rendered. One marker can exist
// twice (the desktop nav and its mobile equivalent), so the first copy that is
// actually on screen wins.
const resolveTarget = (selector) => {
  const matches = document.querySelectorAll(selector);
  for (const el of matches) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return el;
  }
  return null;
};

// Steps that name a selector which is not on screen are dropped: a step whose
// target is missing shows centred with nothing highlighted, which reads as a
// broken tour. On a narrow screen the desktop tabs do not exist, so that tour
// is simply shorter. A step that is centred on purpose (target: null) is kept.
const visibleSteps = (steps) =>
  steps.filter((step) => {
    if (step.target == null) return true;
    return typeof step.target === 'string' && !!resolveTarget(step.target);
  });

export const TourProvider = ({ children }) => {
  const { user } = useAuth();
  const [tourId, setTourId] = useState(null);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(0);

  const steps = useMemo(() => {
    if (!tourId) return [];
    const declared = TOURS[tourId]?.steps ?? [];
    return visibleSteps(declared).map((step) =>
      typeof step.target === 'string' ? { ...step, target: () => resolveTarget(step.target) } : step
    );
  }, [tourId]);

  const seenKey = useCallback(
    (id) => `${STORAGE_PREFIX}.${userKey(user)}.${id}`,
    [user]
  );

  const hasSeen = useCallback((id) => readSeen(seenKey(id)), [seenKey]);

  const markSeen = useCallback(
    (id) => {
      if (!id) return;
      try {
        localStorage.setItem(seenKey(id), '1');
      } catch {
        // Ignored: the tour still works, it just will not remember.
      }
    },
    [seenKey]
  );

  const startTour = useCallback((id) => {
    if (!TOURS[id]) return;
    setTourId(id);
    setCurrent(0);
    setOpen(true);
  }, []);

  const stopTour = useCallback(() => {
    setOpen(false);
    markSeen(tourId);
  }, [markSeen, tourId]);

  const value = useMemo(
    () => ({
      startTour,
      stopTour,
      hasSeen,
      open,
      current,
      setCurrent,
      steps,
    }),
    [startTour, stopTour, hasSeen, open, current, steps]
  );

  return <TourContext.Provider value={value}>{children}</TourContext.Provider>;
};

/**
 * Renders the tour panel. Kept separate from the provider so it sits inside
 * ConfigProvider and follows the app theme (including dark mode).
 */
export const TourHost = () => {
  const { open, current, setCurrent, steps, stopTour } = useTour();

  return (
    <Tour
      open={open}
      current={current}
      onChange={setCurrent}
      onClose={stopTour}
      onFinish={stopTour}
      steps={steps}
      zIndex={1200}
      disabledInteraction
    />
  );
};
