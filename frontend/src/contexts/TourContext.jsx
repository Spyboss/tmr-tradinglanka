import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Tour } from 'antd';
import { TOURS } from '../tours/tours';
import { useAuth } from './AuthContext';

const TourContext = createContext(null);
const STORAGE_PREFIX = 'tmr.tour.v2';

export const useTour = () => {
  const context = useContext(TourContext);
  if (!context) throw new Error('useTour must be used within a TourProvider');
  return context;
};

const getUserKey = user => user?._id || user?.id || user?.email || 'anonymous';

const getVisibleTarget = selector => {
  const elements = document.querySelectorAll(selector);
  return [...elements].find(element => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }) || null;
};

export function TourProvider({ children }) {
  const { user } = useAuth();
  const [activeTour, setActiveTour] = useState(null);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(0);
  const storageKey = useCallback(
    id => `${STORAGE_PREFIX}.${getUserKey(user)}.${id}`,
    [user]
  );

  const hasSeen = useCallback(id => {
    try {
      return localStorage.getItem(storageKey(id)) === '1';
    } catch {
      return false;
    }
  }, [storageKey]);

  const markSeen = useCallback(id => {
    try {
      localStorage.setItem(storageKey(id), '1');
    } catch {
      // The tour remains usable if browser storage is unavailable.
    }
  }, [storageKey]);

  const startTour = useCallback(id => {
    if (!TOURS[id]) return;
    setActiveTour(id);
    setCurrent(0);
    setOpen(true);
  }, []);

  const stopTour = useCallback(() => {
    setOpen(false);
    if (activeTour) markSeen(activeTour);
  }, [activeTour, markSeen]);

  const steps = useMemo(() => {
    const declaredSteps = TOURS[activeTour]?.steps || [];
    return declaredSteps
      .filter(step => step.target === null || getVisibleTarget(step.target))
      .map(step => step.target
        ? { ...step, target: () => getVisibleTarget(step.target) }
        : step);
  }, [activeTour]);

  const value = useMemo(
    () => ({ startTour, hasSeen, open, current, setCurrent, steps, stopTour }),
    [startTour, hasSeen, open, current, steps, stopTour]
  );

  return <TourContext.Provider value={value}>{children}</TourContext.Provider>;
}

export function useAutoTour(id) {
  const { startTour, hasSeen } = useTour();
  const { loading } = useAuth();

  useEffect(() => {
    if (loading || hasSeen(id)) return undefined;

    let cancelled = false;
    let readyAt = null;
    const startedAt = Date.now();
    const requiredTarget = TOURS[id]?.steps.find(step => step.target)?.target;

    const checkReady = () => {
      if (cancelled) return;
      const blocked = document.querySelector('[data-tour-wait], [role="dialog"]');
      const targetReady = requiredTarget && getVisibleTarget(requiredTarget);
      if (Date.now() - startedAt >= 7000 && !blocked && targetReady) {
        readyAt ??= Date.now();
        if (Date.now() - readyAt >= 1200) {
          startTour(id);
          return;
        }
      } else {
        readyAt = null;
      }

      if (Date.now() - startedAt < 45000) timer = window.setTimeout(checkReady, 300);
    };

    let timer = window.setTimeout(checkReady, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [hasSeen, id, loading, startTour]);
}

export function TourHost() {
  const { open, current, setCurrent, steps, stopTour } = useTour();
  return (
    <Tour
      open={open && steps.length > 0}
      current={current}
      onChange={setCurrent}
      onClose={stopTour}
      onFinish={stopTour}
      steps={steps}
      zIndex={1200}
      disabledInteraction
    />
  );
}
