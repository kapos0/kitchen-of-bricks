import React, { Suspense, lazy } from 'react';
import { Loader2 } from 'lucide-react';
import type { BrickViewport3DProps } from './BrickViewport3D';
import { useI18n } from '../i18n/i18n';

export type { CameraPresetKey } from './BrickViewport3D';

const BrickViewport3DInner = lazy(() =>
  import('./BrickViewport3D').then((m) => ({ default: m.BrickViewport3D })),
);

export const LazyBrickViewport3D: React.FC<BrickViewport3DProps> = (props) => {
  const { tx } = useI18n();
  return (
    <Suspense
      fallback={
        <div
          className="w-full h-full min-h-[240px] lg:min-h-[340px] bg-[#EFEFEA] flex flex-col items-center justify-center gap-2 text-xs font-medium text-[#5C6166]"
          data-testid={props.testId ?? 'brick-viewport-3d'}
        >
          <Loader2 className="w-5 h-5 animate-spin text-[#D9381E]" />
          <span>{tx('3B sahne hazırlanıyor...', 'Preparing 3D scene...')}</span>
        </div>
      }
    >
      <BrickViewport3DInner {...props} />
    </Suspense>
  );
};
