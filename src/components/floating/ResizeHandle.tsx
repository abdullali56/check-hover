/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';

export type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

interface ResizeHandleProps {
  direction: ResizeDirection;
  onResizeStart: (direction: ResizeDirection, e: React.MouseEvent | React.TouchEvent) => void;
}

export const ResizeHandle: React.FC<ResizeHandleProps> = ({ direction, onResizeStart }) => {
  const getCursorClass = () => {
    switch (direction) {
      case 'n':
      case 's':
        return 'cursor-ns-resize';
      case 'e':
      case 'w':
        return 'cursor-ew-resize';
      case 'ne':
      case 'sw':
        return 'cursor-nesw-resize';
      case 'nw':
      case 'se':
        return 'cursor-nwse-resize';
    }
  };

  const getPositionClasses = () => {
    switch (direction) {
      case 'n':
        return 'top-0 left-3 right-3 h-2 -translate-y-1';
      case 's':
        return 'bottom-0 left-3 right-3 h-2 translate-y-1';
      case 'w':
        return 'left-0 top-3 bottom-3 w-2 -translate-x-1';
      case 'e':
        return 'right-0 top-3 bottom-3 w-2 translate-x-1';
      case 'nw':
        return 'top-0 left-0 w-3.5 h-3.5 -translate-x-1 -translate-y-1';
      case 'ne':
        return 'top-0 right-0 w-3.5 h-3.5 translate-x-1 -translate-y-1';
      case 'sw':
        return 'bottom-0 left-0 w-3.5 h-3.5 -translate-x-1 translate-y-1';
      case 'se':
        return 'bottom-0 right-0 w-3.5 h-3.5 translate-x-1 translate-y-1';
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onResizeStart(direction, e);
      }}
      onTouchStart={(e) => {
        e.stopPropagation();
        onResizeStart(direction, e);
      }}
      className={`absolute z-30 select-none ${getPositionClasses()} ${getCursorClass()}`}
      role="separator"
      aria-orientation={direction === 'n' || direction === 's' ? 'horizontal' : 'vertical'}
      aria-label={`Resize window ${direction}`}
    />
  );
};
