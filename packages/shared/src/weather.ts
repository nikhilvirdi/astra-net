export interface CurrentWeather {
  time: number;
  temperatureC: number | null;
  feelsLikeC: number | null;
  humidityPercent: number | null;
  weatherCode: number | null;
  cloudCoverPercent: number | null;
  precipitationMm: number | null;
  windSpeedKmh: number | null;
  windDirectionDeg: number | null;
  isDay: boolean | null;
}

export interface HourlyWeather {
  time: number;
  temperatureC: number | null;
  weatherCode: number | null;
  precipitationProbabilityPercent: number | null;
  cloudCoverPercent: number | null;
  lowCloudCoverPercent: number | null;
  midCloudCoverPercent: number | null;
  highCloudCoverPercent: number | null;
  visibilityMeters: number | null;
  humidityPercent: number | null;
  windSpeedKmh: number | null;
  isDay: boolean | null;
}

export interface DailyWeather {
  date: string;
  weatherCode: number | null;
  highC: number | null;
  lowC: number | null;
  precipitationProbabilityPercent: number | null;
  sunrise: number | null;
  sunset: number | null;
}

export interface WeatherForecast {
  /** IANA time zone for the selected coordinates. All instants are Unix seconds. */
  timeZone: string;
  /** When ASTRA-NET retrieved the forecast, separate from its model timestamps. */
  fetchedAt: string;
  current: CurrentWeather | null;
  hourly: HourlyWeather[];
  daily: DailyWeather[];
}

export interface WeatherResponse {
  source: 'Visual Crossing' | 'Open-Meteo';
  status: 'fresh' | 'stale' | 'unavailable';
  forecast: WeatherForecast | null;
}

export function weatherLocalDate(time: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(time * 1000);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
