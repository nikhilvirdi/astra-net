import React, { lazy, Suspense } from 'react';
import { SkyNavigationLink } from '@/components/common/SkyNavigationLink';

const Hero = lazy(() => import('@/components/brief/Hero'));

export function LandingPage(): React.ReactElement {
  return (
    <main id="main-content">
      <Suspense fallback={<div className="w-full h-dvh bg-[#000000]" />}>
        <Hero>
          <SkyNavigationLink
            to="/brief"
            className="pointer-events-auto absolute right-6 bottom-36 min-h-11 min-[34rem]:bottom-4 sm:right-10 sm:bottom-8"
          >
            Discover your sky
          </SkyNavigationLink>
        </Hero>
      </Suspense>
    </main>
  );
}
