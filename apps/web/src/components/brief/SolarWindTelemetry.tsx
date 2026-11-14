import React from 'react';
import { useAppStore } from '@/store';
import { KM_TO_MI } from '@/lib/format-preferences';
import { FreshnessIndicator } from '@/components/common/FreshnessIndicator';

interface SolarWindTelemetryProps {
  speedKmS: number | null;
  kp: number | null;
  forecastKp: number | null;
  fetchedAt: string | null;
  loading?: boolean;
}

export function SolarWindTelemetry({
  speedKmS,
  kp,
  forecastKp,
  fetchedAt,
  loading,
}: SolarWindTelemetryProps): React.ReactElement {
  const units = useAppStore((s) => s.units);
  const currentSpeed = speedKmS;
  const currentKp = kp ?? forecastKp;

  // Calculate position along 250 km/s to 800 km/s range
  const speedPct =
    currentSpeed !== null
      ? Math.max(0, Math.min(100, ((currentSpeed - 250) / (800 - 250)) * 100))
      : null;

  const speedCategory =
    currentSpeed !== null
      ? currentSpeed >= 600
        ? 'STORM SPEED STREAM'
        : currentSpeed >= 450
          ? 'ELEVATED STREAM'
          : 'NOMINAL SOLAR WIND'
      : null;

  const kpCategory =
    currentKp !== null
      ? currentKp >= 5
        ? 'GEOMAGNETIC STORM'
        : currentKp >= 4
          ? 'ACTIVE / UNSETTLED'
          : 'QUIET / STABLE'
      : null;

  return (
    <div className="flex flex-col gap-3 p-4 bg-sky-950/40 border border-sky-800/50 rounded-sm">
      <div className="flex flex-wrap justify-between items-baseline">
        <span className="font-jost text-xs uppercase tracking-wider text-brass-400 font-medium">
          SOLAR WIND TELEMETRY
        </span>
        <FreshnessIndicator fetchedAt={fetchedAt} ttlSeconds={120}>
          <span className="font-jost text-[10px] text-sky-400 uppercase">NOAA SWPC RTSW</span>
        </FreshnessIndicator>
      </div>

      {loading ? (
        <div className="py-2">
          <span className="font-jost text-sm text-sky-400 motion-safe:animate-pulse">
            Loading solar wind parameters...
          </span>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-4 items-start">
            {/* Speed Readout */}
            <div className="flex flex-col">
              <span className="font-jost text-xs uppercase tracking-wider text-sky-400 block mb-0.5 font-medium">
                PROTON SPEED
              </span>
              <span className="font-sans text-3xl sm:text-4xl text-sky-100 font-semibold tracking-tight">
                {currentSpeed !== null ? (
                  <>
                    {units === 'imperial'
                      ? `${Math.round(currentSpeed * KM_TO_MI)}`
                      : `${Math.round(currentSpeed)}`}
                    <span className="text-sm font-sans font-normal text-sky-300 ml-1">
                      {units === 'imperial' ? 'mi/s' : 'km/s'}
                    </span>
                  </>
                ) : (
                  '—'
                )}
              </span>
              {speedCategory && (
                <span className="font-jost text-[10px] text-brass-400 font-medium tracking-tight mt-0.5 uppercase">
                  {speedCategory}
                </span>
              )}
            </div>

            {/* Kp Readout */}
            <div className="flex flex-col">
              <span className="font-jost text-xs uppercase tracking-wider text-sky-400 block mb-0.5 font-medium">
                GEOMAGNETIC KP
              </span>
              <span className="font-sans text-3xl sm:text-4xl text-brass-300 font-semibold tracking-tight">
                {currentKp !== null ? currentKp.toFixed(1) : '—'}
              </span>
              {kpCategory && (
                <span className="font-jost text-[10px] text-sky-300 font-medium tracking-tight mt-0.5 uppercase">
                  {kpCategory}
                </span>
              )}
            </div>
          </div>

          {/* Speed Scale Visual Meter */}
          <div className="flex flex-col gap-1.5 pt-1 border-t border-sky-800/40">
            <div className="flex justify-between text-[9px] font-sans text-sky-400 font-medium">
              <span>{units === 'imperial' ? '155 mi/s (SLOW)' : '250 km/s (SLOW)'}</span>
              <span>{units === 'imperial' ? '280 (ELEVATED)' : '450 (ELEVATED)'}</span>
              <span>{units === 'imperial' ? '500+ (STORM)' : '800+ (STORM)'}</span>
            </div>
            <div className="relative w-full h-2 bg-sky-950 rounded-full border border-sky-800/50 overflow-visible">
              {/* Zones */}
              <div className="absolute inset-0 rounded-full flex overflow-hidden">
                <div className="w-[36%] h-full bg-sky-700/40" />
                <div className="w-[36%] h-full bg-brass-500/40" />
                <div className="w-[28%] h-full bg-ember-600/50" />
              </div>

              {/* Needle Indicator */}
              {speedPct !== null && (
                <div
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 z-10"
                  style={{ left: `${speedPct}%` }}
                >
                  <div className="w-3 h-3 rounded-full bg-brass-300 ring-2 ring-black" />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
