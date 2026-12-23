import React, { useEffect, useRef, useState } from 'react';

/**
 * Reusable pop-up container providing an iPhone Control Center-inspired
 * glossy frosted glass backdrop and smooth scale/fade enter & exit transitions.
 */
export default function GlassModal({
  isOpen,
  onClose,
  children,
  align = 'center', // 'center' | 'sheet'
  containerClassName = 'w-full max-w-sm',
}) {
  const [prevOpen, setPrevOpen] = useState(isOpen);
  const [isAnimatingOut, setIsAnimatingOut] = useState(false);
  const [isEntered, setIsEntered] = useState(false);
  const backdropPressStartedRef = useRef(false);

  if (isOpen !== prevOpen) {
    setPrevOpen(isOpen);
    if (isOpen) {
      setIsAnimatingOut(false);
      setIsEntered(false);
    } else {
      setIsAnimatingOut(true);
      setIsEntered(false);
    }
  }

  useEffect(() => {
    let raf1;
    let raf2;
    let closeTimer;

    if (isOpen) {
      backdropPressStartedRef.current = false;
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setIsEntered(true);
        });
      });
    } else if (isAnimatingOut) {
      closeTimer = setTimeout(() => {
        setIsAnimatingOut(false);
      }, 240);
    }

    return () => {
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      if (closeTimer) clearTimeout(closeTimer);
    };
  }, [isOpen, isAnimatingOut]);

  if (!isOpen && !isAnimatingOut) return null;

  const isSheet = align === 'sheet';

  return (
    <div
      onPointerDown={(e) => {
        backdropPressStartedRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && backdropPressStartedRef.current) {
          backdropPressStartedRef.current = false;
          onClose?.();
        }
      }}
      className={`fixed inset-0 z-50 flex justify-center aura-cc-backdrop ${
        isSheet ? 'items-end sm:items-center p-0 sm:p-4' : 'items-center p-4'
      } ${isEntered ? 'opacity-100' : 'opacity-0'}`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`${containerClassName} aura-cc-glass-frame p-1.5 ${
          isSheet ? 'rounded-t-[30px] sm:rounded-[30px]' : 'rounded-[30px]'
        } ${isEntered ? 'aura-cc-sheet-enter' : 'aura-cc-sheet-exit'}`}
      >
        {children}
      </div>
    </div>
  );
}
