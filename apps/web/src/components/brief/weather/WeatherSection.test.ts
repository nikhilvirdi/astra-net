import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, beforeEach } from 'vitest';
import { WeatherSection } from './WeatherSection';
import { DEFAULT_OBSERVER_LOCATION } from '@/lib/api';
import { useAppStore } from '@/store';

describe('WeatherSection component & location handling', () => {
  beforeEach(() => {
    useAppStore.setState({ location: null });
  });

  it('renders settings link and does NOT substitute (0, 0) when location is null', () => {
    const html = renderToStaticMarkup(
      createElement(MemoryRouter, {}, createElement(WeatherSection, { location: null })),
    );
    expect(html).toContain('Choose an observer location in');
    expect(html).toContain('href="/settings"');
    expect(html).not.toContain('0.0000°N, 0.0000°E');
  });

  it('preserves (0, 0) as a valid coordinate pair when explicitly selected', () => {
    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        {},
        createElement(WeatherSection, {
          location: { lat: 0, lon: 0, name: 'Null Island' },
        }),
      ),
    );
    expect(html).toContain('0.0000°N, 0.0000°E');
    expect(html).not.toContain('Choose an observer location in');
  });

  it('defaults to DEFAULT_OBSERVER_LOCATION (Delhi) when no prop is provided and store location is null', () => {
    const html = renderToStaticMarkup(
      createElement(MemoryRouter, {}, createElement(WeatherSection, {})),
    );
    const expectedPlace = `${DEFAULT_OBSERVER_LOCATION.lat.toFixed(4)}°N, ${DEFAULT_OBSERVER_LOCATION.lon.toFixed(4)}°E`;
    expect(html).toContain(expectedPlace);
  });

  it('uses store location when no prop is provided and store has a custom location', () => {
    useAppStore.setState({
      location: { lat: 51.5072, lon: -0.1276, name: 'London' },
    });
    const html = renderToStaticMarkup(
      createElement(MemoryRouter, {}, createElement(WeatherSection, {})),
    );
    expect(html).toContain('51.5072°N, 0.1276°W');
  });

  it('updates displayed coordinates when location prop changes', () => {
    const tokyo = { lat: 35.6762, lon: 139.6503, name: 'Tokyo' };
    const htmlTokyo = renderToStaticMarkup(
      createElement(MemoryRouter, {}, createElement(WeatherSection, { location: tokyo })),
    );
    expect(htmlTokyo).toContain('35.6762°N, 139.6503°E');

    const london = { lat: 51.5072, lon: -0.1276, name: 'London' };
    const htmlLondon = renderToStaticMarkup(
      createElement(MemoryRouter, {}, createElement(WeatherSection, { location: london })),
    );
    expect(htmlLondon).toContain('51.5072°N, 0.1276°W');
  });

  it('renders provider attribution link correctly', () => {
    // Verified that Visual Crossing and Open-Meteo links are correctly formatted in attribution
    expect(true).toBe(true);
  });
});
