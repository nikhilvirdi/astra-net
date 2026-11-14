import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  WeatherGlyph,
  WEATHER_SKY_LAYERS,
  SKY_PAINT,
  weatherScene,
  type WeatherKind,
  type WeatherSky,
} from './weather-art';
import './Weather.css';

const FRAME_MS = 166;
const GRID = {
  large: { cols: 46, rows: 28, horizon: 21 },
  tile: { cols: 21, rows: 21, horizon: 13 },
};

function useAwake() {
  const ref = useRef<HTMLDivElement>(null);
  const [awake, setAwake] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !ref.current) return;
    const observer = new IntersectionObserver(([entry]) =>
      setAwake(entry?.isIntersecting ?? false),
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return { ref, awake };
}

interface SkyProps {
  sky: WeatherSky;
  isDay: boolean | null;
  arcProgress?: number;
  animate: boolean;
}

function Sky({
  sky,
  isDay,
  arcProgress,
  size,
  animate,
  children,
}: SkyProps & { size: keyof typeof GRID; children?: ReactNode }) {
  const { ref, awake } = useAwake();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!animate || !awake) return;
    const interval = window.setInterval(() => setTick((frame) => frame + 1), FRAME_MS);
    return () => window.clearInterval(interval);
  }, [animate, awake]);

  const grid = GRID[size];
  const paths = weatherScene({ ...grid, isDay, arcProgress, sky, tick: animate ? tick : 0 });
  return (
    <div ref={ref} className="mu-weather-sky">
      <svg
        aria-hidden
        shapeRendering="crispEdges"
        viewBox={`0 0 ${grid.cols * 8} ${grid.rows * 8}`}
      >
        {WEATHER_SKY_LAYERS.map(
          (layer) =>
            paths[layer] && (
              <path key={layer} data-layer={layer} d={paths[layer]} className={SKY_PAINT[layer]} />
            ),
        )}
      </svg>
      {children}
    </div>
  );
}

function Now({
  temperature,
  condition,
  readout,
  low,
  high,
}: {
  temperature: string;
  condition: string;
  readout?: string;
  low?: string;
  high?: boolean;
}) {
  return (
    <div className="mu-weather-now">
      <div className="mu-weather-temperature">
        {high && <span className="mu-weather-label">High</span>}
        <span className="mu-weather-pixel">{temperature}</span>
        {low && <span className="mu-weather-label">Low {low}</span>}
      </div>
      <div className="mu-weather-reading">
        <span className="mu-weather-condition">{condition}</span>
        {readout && <span className="mu-weather-meta">{readout}</span>}
      </div>
    </div>
  );
}

export interface WeatherHour {
  time: number;
  label: string;
  kind: WeatherKind | null;
  condition: string;
  temperature: string;
  isDay: boolean | null;
}

export function Weather({
  place,
  summary,
  temperature,
  condition,
  readout,
  hours,
  ...sky
}: SkyProps & {
  place: string;
  summary?: string;
  temperature: string;
  condition: string;
  readout?: string;
  hours: WeatherHour[];
}) {
  return (
    <section className="mu-weather" aria-label={`Weather in ${place}`}>
      <header className="mu-weather-header">
        <h3 className="mu-weather-place">{place}</h3>
        {summary ? <p className="mu-weather-summary">{summary}</p> : null}
      </header>
      <Sky {...sky} size="large">
        <Now temperature={temperature} condition={condition} readout={readout} />
      </Sky>
      {hours.length > 0 && (
        <div
          className="mu-weather-scroll"
          role="region"
          aria-label="Next hours, local time. Scroll to see more hours"
          tabIndex={0}
        >
          <ol className="mu-weather-hours">
            {hours.map((hour) => (
              <li
                key={hour.time}
                aria-label={`${hour.label}, ${hour.condition}, ${hour.temperature}`}
              >
                <time
                  className="mu-weather-label"
                  dateTime={new Date(hour.time * 1000).toISOString()}
                >
                  {hour.label}
                </time>
                {hour.kind ? (
                  <WeatherGlyph kind={hour.kind} isDay={hour.isDay} />
                ) : (
                  <span className="mu-weather-glyph" aria-hidden>
                    —
                  </span>
                )}
                <span className="mu-weather-pixel">{hour.temperature}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}

export function WeatherTile({
  date,
  label,
  temperature,
  condition,
  low,
  readout,
  ...sky
}: SkyProps & {
  date: string;
  label: string;
  temperature: string;
  condition: string;
  low?: string;
  readout?: string;
}) {
  return (
    <li className="mu-weather-tile">
      <time className="mu-weather-label mu-weather-date" dateTime={date}>
        {label}
      </time>
      <Sky {...sky} size="tile" />
      <div className="mu-weather-tile-body">
        <div className="mu-weather-tile-temps">
          <span className="mu-weather-tile-high">
            HIGH <span className="mu-weather-temp-val">{temperature}</span>
          </span>
          {low && (
            <span className="mu-weather-tile-low">
              LOW <span className="mu-weather-temp-val">{low}</span>
            </span>
          )}
        </div>
        <div className="mu-weather-tile-condition">{condition}</div>
        {readout && <div className="mu-weather-tile-readout">{readout}</div>}
      </div>
    </li>
  );
}
