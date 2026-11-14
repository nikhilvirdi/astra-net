import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  julianDay,
  moonIllumination,
  weatherLocalDate,
  type WeatherResponse,
} from '@astranet/shared';
import { useReducedMotion } from 'framer-motion';
import { DEFAULT_OBSERVER_LOCATION } from '@/lib/api';
import { API_BASE } from '@/lib/config';
import { formatSpeed } from '@/lib/format-preferences';
import { useAppStore, type UserLocation } from '@/store';
import { Weather, WeatherTile } from './Weather';
import { WEATHER_SKIES, type WeatherSky } from './weather-art';
import { sceneProgress, weatherCondition, weatherPeriods, weatherTime } from './weather-display';

const REFRESH_MS = 10 * 60_000;
const MAX_STALE_MS = 3 * 60 * 60_000;
const CLOCK_MS = 30_000;
const dateLabel = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

function formatCoordinates(lat: number, lon: number): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lonDir = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}°${latDir}, ${Math.abs(lon).toFixed(4)}°${lonDir}`;
}

function ObserverWeather({ lat, lon }: UserLocation) {
  const [weather, setWeather] = useState<WeatherResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const timeFormat = useAppStore((state) => state.timeFormat);
  const units = useAppStore((state) => state.units);
  const motionPreference = useAppStore((state) => state.reducedMotion);
  const systemReducedMotion = useReducedMotion();
  const animate = motionPreference !== 'on' && !systemReducedMotion;

  useEffect(() => {
    setWeather(null);
    setFailed(false);
  }, [lat, lon]);

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    const reqLat = lat;
    const reqLon = lon;

    async function load() {
      if (pending) return;
      pending = true;
      try {
        const query = new URLSearchParams({ lat: String(reqLat), lon: String(reqLon) });
        const response = await fetch(`${API_BASE}/api/weather?${query.toString()}`, {
          signal: controller.signal,
          cache: 'no-cache',
        });
        if (!response.ok && response.status !== 503) throw new Error('Weather request failed');
        const data = (await response.json()) as WeatherResponse;
        if (!controller.signal.aborted && reqLat === lat && reqLon === lon) {
          if (data.status !== 'unavailable') setWeather(data);
          setFailed(data.status === 'unavailable');
          setNow(Date.now());
        }
      } catch {
        if (!controller.signal.aborted && reqLat === lat && reqLon === lon) setFailed(true);
      } finally {
        pending = false;
      }
    }

    void load();
    const refresh = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, REFRESH_MS);
    const clock = window.setInterval(() => setNow(Date.now()), CLOCK_MS);
    function onVisible() {
      if (document.visibilityState !== 'visible') return;
      setNow(Date.now());
      void load();
    }
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      controller.abort();
      window.clearInterval(refresh);
      window.clearInterval(clock);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [lat, lon]);

  const forecast = weather?.forecast;
  const place = formatCoordinates(lat, lon);
  const retrievedAt = forecast ? Date.parse(forecast.fetchedAt) : 0;
  if (!forecast || now - retrievedAt >= MAX_STALE_MS) {
    return (
      <section className="mu-weather mu-weather-placeholder" aria-label={`Weather in ${place}`}>
        <p className="weather-status" role="status">
          {weather || failed
            ? 'Weather data is unavailable for this location.'
            : 'Loading local weather…'}
        </p>
      </section>
    );
  }

  const { current, timeZone } = forecast;
  const { today, daily, hourly } = weatherPeriods(forecast, now / 1000);
  const stale = weather.status === 'stale' || failed || now - retrievedAt >= REFRESH_MS;
  const condition = weatherCondition(
    current?.weatherCode ?? null,
    current?.temperatureC ?? null,
    current?.windSpeedKmh,
  );
  const currentSky: WeatherSky = condition.kind
    ? { ...WEATHER_SKIES[condition.kind] }
    : { overcast: true };
  if (current?.windDirectionDeg != null && current.windDirectionDeg % 180 !== 0) {
    currentSky.windFrom = current.windDirectionDeg < 180 ? -1 : 1;
  }
  if (current?.isDay === false && !currentSky.overcast) {
    currentSky.moonPhase =
      moonIllumination(julianDay(new Date(current.time * 1000))).phaseAngleDeg / 360;
  }
  const temperature = (celsius: number | null) =>
    celsius === null
      ? '—'
      : `${Math.round(units === 'imperial' ? (celsius * 9) / 5 + 32 : celsius)}°${units === 'imperial' ? 'F' : 'C'}`;
  const readout = [
    current?.feelsLikeC != null ? `Feels ${temperature(current.feelsLikeC)}` : null,
    current?.precipitationMm != null && current.precipitationMm > 0
      ? `Precip ${current.precipitationMm} mm`
      : null,
    current?.windSpeedKmh != null ? formatSpeed(current.windSpeedKmh, units, 'km/h') : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      <div className="weather-grid-layout grid grid-cols-1 lg:grid-cols-[minmax(320px,380px)_1fr] xl:grid-cols-[minmax(360px,420px)_1fr] gap-8 xl:gap-10 items-start">
        <div className="weather-current-column min-w-0 flex flex-col">
          <Weather
            key={`${lat}:${lon}:${forecast.timeZone}`}
            place={place}
            temperature={temperature(current?.temperatureC ?? null)}
            condition={condition.label}
            readout={readout}
            sky={currentSky}
            isDay={current?.isDay ?? null}
            arcProgress={current ? sceneProgress(current.time, current.isDay, forecast) : undefined}
            animate={animate}
            hours={hourly.map((hour) => {
              const mapped = weatherCondition(
                hour.weatherCode,
                hour.temperatureC,
                hour.windSpeedKmh,
              );
              return {
                time: hour.time,
                label: weatherTime(hour.time, timeZone, timeFormat),
                kind: mapped.kind,
                condition: mapped.label,
                temperature: temperature(hour.temperatureC),
                isDay: hour.isDay,
              };
            })}
          />
          {hourly.length < 24 && (
            <p className="weather-status mt-2">
              {hourly.length
                ? `Hourly forecast is limited to ${hourly.length} available hours.`
                : 'Hourly forecast unavailable.'}
            </p>
          )}
        </div>
        <div className="weather-forecast-column min-w-0 flex flex-col">
          <h3 className="weather-forecast-heading" id="weather-next-days">
            Next 10 days
          </h3>
          {daily.length > 0 && (
            <ol className="weather-days" aria-labelledby="weather-next-days">
              {daily.map((day) => {
                const { kind, label } = weatherCondition(day.weatherCode, day.highC);
                const rawDate = dateLabel.format(new Date(`${day.date}T12:00:00Z`)).toUpperCase();
                const tileLabel = day.date === today ? `Today · ${rawDate}` : rawDate;
                return (
                  <WeatherTile
                    key={day.date}
                    date={day.date}
                    label={tileLabel}
                    sky={kind ? WEATHER_SKIES[kind] : { overcast: true }}
                    isDay={kind ? true : null}
                    animate={animate}
                    temperature={temperature(day.highC)}
                    low={day.lowC === null ? undefined : temperature(day.lowC)}
                    condition={label}
                    readout={
                      day.precipitationProbabilityPercent === null
                        ? undefined
                        : `Precip ${Math.round(day.precipitationProbabilityPercent)}%`
                    }
                  />
                );
              })}
            </ol>
          )}
          {daily.length < 10 && (
            <p className="weather-status mt-2">
              {daily.length
                ? `Only ${daily.length} forecast days available.`
                : 'Daily forecast unavailable.'}
            </p>
          )}
        </div>
      </div>
      <p className="weather-status text-xs text-sky-400 mt-2">
        Weather data by{' '}
        {weather?.source === 'Visual Crossing' ? (
          <a href="https://www.visualcrossing.com/" target="_blank" rel="noopener noreferrer">
            Visual Crossing
          </a>
        ) : (
          <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
            Open-Meteo
          </a>
        )}{' '}
        · {stale ? 'Stale forecast, last retrieved' : 'Retrieved'}{' '}
        <time dateTime={forecast.fetchedAt}>
          {weatherLocalDate(retrievedAt / 1000, timeZone) === today
            ? ''
            : `${weatherLocalDate(retrievedAt / 1000, timeZone)} `}
          {weatherTime(retrievedAt / 1000, timeZone, timeFormat)}
        </time>{' '}
        ({timeZone})
      </p>
    </>
  );
}

export interface WeatherSectionProps {
  location?: UserLocation | null;
}

export function WeatherSection({
  location: propLocation,
}: WeatherSectionProps): React.ReactElement {
  const storeLocation = useAppStore((s) => s.location);
  const effectiveStoreLocation = storeLocation ?? useAppStore.getState().location;
  const location =
    propLocation !== undefined
      ? propLocation
      : (effectiveStoreLocation ?? DEFAULT_OBSERVER_LOCATION);

  const available =
    Boolean(location) &&
    typeof location?.lat === 'number' &&
    Number.isFinite(location.lat) &&
    Math.abs(location.lat) <= 90 &&
    typeof location?.lon === 'number' &&
    Number.isFinite(location.lon) &&
    Math.abs(location.lon) <= 180;
  return (
    <article className="weather-entry py-8 sm:py-12 flex min-w-0 flex-col gap-6 sm:gap-8">
      <div className="brief-section-header">
        <h2 className="brief-section-title">Weather</h2>
      </div>
      {available && location ? (
        <ObserverWeather key={`${location.lat}:${location.lon}`} {...location} />
      ) : (
        <p className="weather-status">
          Choose an observer location in <Link to="/settings">Settings</Link> to see the local
          forecast.
        </p>
      )}
    </article>
  );
}
