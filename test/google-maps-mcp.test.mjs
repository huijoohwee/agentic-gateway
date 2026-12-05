import test from 'node:test';
import assert from 'node:assert/strict';
import {
  admitGoogleMapsMcpTool, buildGoogleMapsMcpRequest, classifyGoogleMapsMcpSku, describeGoogleMapsMcpTool,
  GOOGLE_MAPS_ATTRIBUTION_TEXT, GOOGLE_MAPS_MCP_ENDPOINT, GOOGLE_MAPS_MCP_OAUTH_SCOPE, GOOGLE_MAPS_WALK_BETA_WARNING,
  googleMapsMcp, googleMapsMcpCatalog, googleMapsMcpClientConfig, googleMapsMcpDocs, googleMapsMcpSkus,
  googleMapsMcpTools, parseGoogleMapsPlaceResource, projectGoogleMapsAttribution, projectGoogleMapsMcpResponse,
  validateGoogleMapsLatLng,
} from 'agentic-gateway/connectors/google-maps-mcp';

const SAMPLE_E5 = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';
const FIXED_NOW = Date.parse('2026-12-05T10:00:00Z');

test('catalog, SKU descriptors and offline MCP client config stay frozen and secret-free', () => {
  assert.equal(googleMapsMcp.endpoint, 'https://mapstools.googleapis.com/mcp');
  assert.equal(googleMapsMcp.oauthScope, 'https://www.googleapis.com/auth/maps-platform.mapstools');
  assert.deepEqual(googleMapsMcpTools, [
    'search_places', 'search_along_route', 'compute_routes', 'lookup_weather', 'resolve_names', 'resolve_maps_urls',
  ]);
  for (const name of googleMapsMcpTools) {
    const entry = describeGoogleMapsMcpTool(name);
    assert.equal(Object.isFrozen(entry), true);
    assert.equal(entry.annotations.readOnlyHint, true);
    assert.equal(entry.annotations.openWorldHint, false);
  }
  assert.equal(googleMapsMcpSkus.free_ids_only.unlimitedFree, true);
  assert.equal(googleMapsMcpSkus.essentials.freeMonthlyCap, 10_000);
  assert.equal(googleMapsMcpSkus.pro.freeMonthlyCap, 5_000);
  assert.match(googleMapsMcpDocs.mcp, /maps-experience-agent-tools\/reference\/mcp$/);

  assert.deepEqual(googleMapsMcpClientConfig(), {
    mcpServers: {
      'google-maps': {
        url: GOOGLE_MAPS_MCP_ENDPOINT,
        headers: { 'X-Goog-Api-Key': '${GOOGLE_MAPS_API_KEY}' },
      },
    },
  });
  assert.deepEqual(googleMapsMcpClientConfig({
    auth: 'oauth-bearer', serverName: 'maps-oauth', bearerTokenEnv: 'MAPS_OAUTH_TOKEN', userProject: 'maps-quota-proj',
  }), {
    mcpServers: {
      'maps-oauth': {
        url: GOOGLE_MAPS_MCP_ENDPOINT,
        headers: { Authorization: 'Bearer ${MAPS_OAUTH_TOKEN}', 'X-Goog-User-Project': 'maps-quota-proj' },
        oauthScope: GOOGLE_MAPS_MCP_OAUTH_SCOPE,
      },
    },
  });
  assert.throws(() => googleMapsMcpClientConfig({ apiKey: 'AIzaSecret' }), { code: 'INVALID_CLIENT_CONFIG' });
  assert.throws(() => googleMapsMcpClientConfig({ auth: 'api-key', bearerTokenEnv: 'TOK' }), { code: 'INVALID_CLIENT_CONFIG' });
});

test('SKU classification and admission distinguish $0 IDs-only, Essentials and Pro triggers across all 6 tools', () => {
  assert.equal(classifyGoogleMapsMcpSku('resolve_names', {
    queries: [{ text: 'Marina Bay Sands' }],
    location_bias: { viewport: { low: { latitude: -18, longitude: 175 }, high: { latitude: -16, longitude: -178 } } },
    region_code: 'FJ',
  }).skuTier, 'free_ids_only');
  assert.equal(classifyGoogleMapsMcpSku('resolve_maps_urls', {
    urls: ['https://maps.app.goo.gl/abc123', 'https://www.google.com/maps/place/Merlion'],
  }).skuTier, 'free_ids_only');

  assert.equal(classifyGoogleMapsMcpSku('search_places', {
    text_query: 'ramen in Tokyo', page_size: 5, language_code: 'ja', region_code: 'JP',
    location_bias: { circle: { center: { latitude: 35.6812, longitude: 139.7671 }, radius_meters: 2500 } },
  }).skuTier, 'essentials');
  assert.deepEqual(classifyGoogleMapsMcpSku('search_places', {
    text_query: 'ramen in Tokyo', page_size: 6, include_extended_details: true,
  }).proReasons, ['page_size>=6', 'include_extended_details']);

  assert.equal(classifyGoogleMapsMcpSku('compute_routes', {
    origin: { place_id: 'ChIJOrigin1' },
    destination: { lat_lng: { latitude: 1.2834, longitude: 103.8607 } },
    intermediate_waypoints: Array.from({ length: 10 }, (_, i) => ({ address: 'Stop ' + i })),
    travel_mode: 'DRIVE', include_polyline: true, compute_alternative_routes: true,
    departure_time: '2026-12-06T08:00:00+08:00',
  }).skuTier, 'essentials');
  assert.equal(classifyGoogleMapsMcpSku('compute_routes', {
    origin: { address: 'A' }, destination: { address: 'B' },
    intermediate_waypoints: Array.from({ length: 11 }, (_, i) => ({ address: 'Stop ' + i })),
  }).skuTier, 'pro');

  assert.equal(classifyGoogleMapsMcpSku('lookup_weather', {
    location: { address: 'Singapore' }, capabilities: ['WEATHER', 'AIR_QUALITY'],
    date: { year: 2026, month: 12, day: 6 }, hour: 14, units_system: 'METRIC',
    air_quality_options: { include_pollutant_concentration: true, index_region_code: 'SG' },
  }, { now: FIXED_NOW }).skuTier, 'essentials');
  assert.equal(classifyGoogleMapsMcpSku('lookup_weather', {
    location: { address: 'Singapore' }, capabilities: ['AIR_QUALITY'],
    date: { year: 2026, month: 12, day: 4 },
  }, { now: FIXED_NOW }).skuTier, 'pro');

  assert.throws(() => admitGoogleMapsMcpTool('search_along_route', {
    text_query: 'chargers', encoded_polyline: SAMPLE_E5,
  }), { code: 'MCP_PRO_SKU_UNAPPROVED' });
  assert.equal(admitGoogleMapsMcpTool('search_along_route', {
    text_query: 'chargers', encoded_polyline: SAMPLE_E5,
  }, { allowProSku: true }).skuTier, 'pro');
});

test('request builder emits exact snake_case MCP wire format and rejects invalid geometry, dates and modes', () => {
  const req = buildGoogleMapsMcpRequest({
    id: 'req-42', credential: 'oauth-bearer', userProject: 'maps-client-01',
    tool: 'compute_routes',
    arguments: {
      origin: { lat_lng: { latitude: -0, longitude: 103.85 } },
      destination: { address: 'Changi Airport' },
      travel_mode: 'TRANSIT',
      arrival_time: '2026-12-06T09:30:00Z',
    },
  });
  assert.equal(req.url, GOOGLE_MAPS_MCP_ENDPOINT);
  assert.deepEqual(req.headers.Authorization, {
    env: 'GOOGLE_MAPS_ACCESS_TOKEN', scheme: 'Bearer', scope: GOOGLE_MAPS_MCP_OAUTH_SCOPE,
  });
  assert.equal(req.headers['X-Goog-User-Project'], 'maps-client-01');
  const wire = JSON.parse(req.body);
  assert.equal(wire.id, 'req-42');
  assert.equal(wire.params.name, 'compute_routes');
  assert.equal(Object.is(wire.params.arguments.origin.lat_lng.latitude, 0), true);

  assert.throws(() => validateGoogleMapsLatLng({ latitude: 91, longitude: 0 }), { code: 'MCP_INVALID_LAT_LNG' });
  assert.throws(() => validateGoogleMapsLatLng({ latitude: 0, longitude: -181 }), { code: 'MCP_INVALID_LAT_LNG' });
  assert.throws(() => validateGoogleMapsLatLng({ latitude: NaN, longitude: 0 }), { code: 'MCP_INVALID_LAT_LNG' });

  for (const [tool, badArgs, code] of [
    ['search_places', { text_query: '  ' }, 'MCP_INVALID_QUERY'],
    ['search_places', { text_query: 'cafe', location_bias: { circle: { center: { latitude: 1, longitude: 1 }, radius_meters: 50_001 } } }, 'MCP_INVALID_LOCATION_BIAS'],
    ['search_along_route', { text_query: 'coffee' }, 'MCP_INVALID_ROUTE_SPEC'],
    ['search_along_route', { text_query: 'coffee', retrieval_token: 't', encoded_polyline: SAMPLE_E5 }, 'MCP_INVALID_ROUTE_SPEC'],
    ['search_along_route', { text_query: 'coffee', retrieval_token: 't', travel_mode: 'WALK' }, 'MCP_INVALID_ROUTE_SPEC'],
    ['search_along_route', { text_query: 'coffee', route_endpoints: { origin: { address: 'A' }, destination: { address: 'B' } }, travel_mode: 'TRANSIT' }, 'MCP_INVALID_TRAVEL_MODE'],
    ['compute_routes', { origin: { address: 'A', place_id: 'ChIJ1' }, destination: { address: 'B' } }, 'MCP_INVALID_WAYPOINT'],
    ['compute_routes', { origin: { address: 'A' }, destination: { address: 'B' }, travel_mode: 'TRANSIT', intermediate_waypoints: [{ address: 'C' }] }, 'MCP_INVALID_WAYPOINT'],
    ['compute_routes', { origin: { address: 'A' }, destination: { address: 'B' }, travel_mode: 'WALK', routing_preference: 'ROUTING_PREFERENCE_TRAFFIC_AWARE_OPTIMAL' }, 'MCP_INVALID_ROUTING_PREFERENCE'],
    ['compute_routes', { origin: { address: 'A' }, destination: { address: 'B' }, departure_time: '2026-12-06T08:00:00Z', arrival_time: '2026-12-06T09:00:00Z' }, 'MCP_INVALID_TIMESTAMP'],
    ['lookup_weather', { location: { address: 'SG' }, capabilities: ['WEATHER'], date: { year: 2025, month: 2, day: 29 } }, 'MCP_INVALID_DATE'],
    ['lookup_weather', { location: { address: 'SG' }, capabilities: ['WEATHER'], units_system: 'METRIC', weather_options: { units_system: 'IMPERIAL' } }, 'MCP_INVALID_UNITS_SYSTEM'],
    ['resolve_names', { queries: [], region_code: 'SG' }, 'MCP_INVALID_QUERIES'],
    ['resolve_maps_urls', { urls: ['https://example.com/maps/place/x'] }, 'MCP_INVALID_MAPS_URL'],
  ]) {
    assert.throws(() => classifyGoogleMapsMcpSku(tool, badArgs, { now: FIXED_NOW }), { code });
  }
});

test('response projections preserve Google Maps attribution, place IDs, pointLngLat, WALK warnings and shortlist URLs', () => {
  assert.deepEqual(parseGoogleMapsPlaceResource('places/ChIJ_test-1'), {
    id: 'ChIJ_test-1', place: 'places/ChIJ_test-1', resourceName: 'places/ChIJ_test-1',
  });
  const paddedAddressId = 'EixBayBGcm9udCBBLXYsIFNpbmcxMjM0NTY3ODkw' + 'A'.repeat(280) + '==';
  assert.deepEqual(parseGoogleMapsPlaceResource('places/' + paddedAddressId), {
    id: paddedAddressId, place: 'places/' + paddedAddressId, resourceName: 'places/' + paddedAddressId,
  });
  assert.equal(classifyGoogleMapsMcpSku('compute_routes', {
    origin: { place_id: paddedAddressId }, destination: { address: 'Changi Airport' },
  }).skuTier, 'essentials');
  assert.deepEqual(projectGoogleMapsAttribution({ title: 'Google Maps', url: 'https://maps.google.com/?cid=1' }), {
    title: 'Google Maps', url: 'https://maps.google.com/?cid=1',
  });

  const placesProjected = projectGoogleMapsMcpResponse('search_places', {
    content: [{
      type: 'text',
      text: JSON.stringify({
        summary: 'Top match [0].',
        places: [{
          place: 'places/ChIJ4zGFAZpYwokRGUGph3Mf37k',
          id: 'ChIJ4zGFAZpYwokRGUGph3Mf37k',
          location: { latitude: 40.7829, longitude: -73.9654 },
          googleMapsLinks: {
            placeUrl: 'https://maps.google.com/?cid=101',
            reviewsUrl: 'https://maps.google.com/?cid=101&reviews=1',
          },
          attribution: { title: 'Central Park Conservancy', url: 'https://www.centralparknyc.org/' },
        }],
        contentToken: 'opaque-preview-token',
      }),
    }],
  });
  assert.equal(placesProjected.attribution.text, GOOGLE_MAPS_ATTRIBUTION_TEXT);
  assert.equal(placesProjected.attribution.translate, 'no');
  assert.equal(placesProjected.attribution.noWrap, true);
  assert.equal(placesProjected.attribution.sources.length, 1);
  assert.deepEqual(placesProjected.places[0].pointLngLat, [-73.9654, 40.7829]);
  assert.equal(placesProjected.places[0].googleMapsLinks.placeUrl, 'https://maps.google.com/?cid=101');
  assert.equal(placesProjected.contentTokenEphemeral, true);
  assert.equal(placesProjected.policies.modelTrainingAllowed, false);
  assert.equal(placesProjected.policies.nonGoogleBaseMapAllowed, false);

  const walkRoutes = projectGoogleMapsMcpResponse('compute_routes', {
    routes: [{
      distanceMeters: 1250, duration: '900s', encodedPolyline: SAMPLE_E5,
      attribution: { title: 'Google Maps' },
    }],
  }, { travel_mode: 'WALK' });
  assert.equal(walkRoutes.walkingBetaWarning, GOOGLE_MAPS_WALK_BETA_WARNING);
  assert.equal(walkRoutes.routes[0].distanceMeters, 1250);

  const batchNames = projectGoogleMapsMcpResponse('resolve_names', {
    results: [{ entity: { place: 'places/ChIJResolved1' }, confidence: 'HIGH' }, {}],
    failedRequests: { '1': { code: 5, message: 'Place not found.' } },
    saveToMapsUrl: 'https://www.google.com/maps/placelists/list/abc',
  }, { queries: [{ text: 'Found' }, { text: 'Missing' }] });
  assert.equal(batchNames.results[0].id, 'ChIJResolved1');
  assert.equal(batchNames.results[1].resolved, false);
  assert.deepEqual(batchNames.results[1].error, { code: 5, message: 'Place not found.' });
  assert.equal(batchNames.saveToMapsUrl, 'https://www.google.com/maps/placelists/list/abc');

  const batchUrls = projectGoogleMapsMcpResponse('resolve_maps_urls', {
    entities: [{ place: 'places/ChIJUrl1' }],
    saveToMapsUrl: 'https://maps.app.goo.gl/shortlist1',
  }, { urls: ['https://maps.app.goo.gl/item1'] });
  assert.equal(batchUrls.entities[0].id, 'ChIJUrl1');
  assert.equal(batchUrls.saveToMapsUrl, 'https://maps.app.goo.gl/shortlist1');

  const weatherProjected = projectGoogleMapsMcpResponse('lookup_weather', {
    returnedLocation: { latLng: { latitude: 35.6895, longitude: 139.6917 }, placeId: 'ChIJTokyo' },
    timeZone: 'Asia/Tokyo',
    weather: { temperature: { degrees: 18, unit: 'CELSIUS' }, attribution: { title: 'Google Weather' } },
    airQuality: { hourlyResults: [], attribution: { title: 'Google Air Quality', url: 'https://maps.google.com/' } },
    pollen: { dailyForecast: { categories: [] }, attribution: { title: 'Google Pollen' } },
  });
  assert.deepEqual(weatherProjected.returnedLocation.pointLngLat, [139.6917, 35.6895]);
  assert.equal(weatherProjected.attribution.sources.length, 3);

  const alongProjected = projectGoogleMapsMcpResponse('search_along_route', {
    structuredContent: {
      summary: 'Stop [0]',
      results: [{
        place: {
          place: 'places/ChIJStop1', id: 'ChIJStop1',
          location: { latitude: 37.422, longitude: -122.084 },
          attribution: { title: 'Google Maps', url: 'https://maps.google.com/?cid=99' },
        },
        detourSummary: { detourDuration: '180s', localizedDetourDistance: '1.2 mi' },
      }],
    },
  });
  assert.equal(alongProjected.results[0].place.id, 'ChIJStop1');
  assert.deepEqual(alongProjected.results[0].detourSummary, {
    detourDuration: '180s', localizedDetourDistance: '1.2 mi',
  });

  assert.throws(() => projectGoogleMapsMcpResponse('search_places', { isError: true, content: [] }), { code: 'PROVIDER_ERROR' });
  assert.throws(() => projectGoogleMapsMcpResponse('search_places', {
    summary: 'x', places: [], contentToken: 'x'.repeat(2049),
  }), { code: 'INVALID_CONTENT_TOKEN' });
});
