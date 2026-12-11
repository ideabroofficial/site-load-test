import http from 'k6/http';
import { sleep, check } from 'k6';
import { Counter } from 'k6/metrics';

const okResponses = new Counter('status_200_ok');
const blockedResponses = new Counter('status_429_or_403_blocked');
const serverErrors = new Counter('status_5xx_server_crash');

const targetUrl = __ENV.TARGET_URL || 'https://example.com';
const httpMethod = (__ENV.HTTP_METHOD || 'GET').toUpperCase();
const postPayload = __ENV.POST_PAYLOAD || '';
const testMode = __ENV.TEST_MODE || 'normal_load';
const vus = parseInt(__ENV.VUS || '10', 10);
const duration = parseInt(__ENV.DURATION || '30', 10);
const requestDelay = parseFloat(__ENV.DELAY || '1');

function getStages() {
  if (testMode === 'spike_rate_limit') {
    return [
      { duration: '3s', target: vus },
      { duration: `${duration}s`, target: vus },
      { duration: '2s', target: 0 },
    ];
  } else if (testMode === 'connection_hold') {
    return [
      { duration: '5s', target: vus },
      { duration: `${duration}s`, target: vus },
      { duration: '5s', target: 0 },
    ];
  } else {
    const halfTime = Math.max(Math.floor(duration / 2), 2);
    return [
      { duration: `${halfTime}s`, target: Math.max(Math.floor(vus / 2), 1) },
      { duration: `${halfTime}s`, target: vus },
      { duration: '3s', target: 0 },
    ];
  }
}

export const options = {
  stages: getStages(),
  noConnectionReuse: testMode === 'connection_hold',
};

export default function () {
  const separator = targetUrl.includes('?') ? '&' : '?';
  const finalUrl = `${targetUrl}${separator}_lt=${Date.now()}_${Math.random().toString(36).substring(7)}`;

  let res;

  if (httpMethod === 'POST') {
    const isJson = postPayload.trim().startsWith('{');
    const params = {
      headers: {
        'User-Agent': 'OwnSite-LoadTester/1.0',
        'Content-Type': isJson ? 'application/json' : 'application/x-www-form-urlencoded',
        'Cache-Control': 'no-cache',
      },
      timeout: testMode === 'connection_hold' ? '30s' : '10s',
    };
    res = http.post(finalUrl, postPayload, params);
  } else {
    const params = {
      headers: {
        'User-Agent': 'OwnSite-LoadTester/1.0',
        'Cache-Control': 'no-cache',
      },
      timeout: testMode === 'connection_hold' ? '30s' : '10s',
    };
    res = http.get(finalUrl, params);
  }

  if (res.status >= 200 && res.status < 400) {
    okResponses.add(1);
  } else if (res.status === 429 || res.status === 403) {
    blockedResponses.add(1);
  } else if (res.status >= 500) {
    serverErrors.add(1);
  }

  check(res, {
    'Site Alive (2xx/3xx) or Protected (429/403)': (r) =>
      (r.status >= 200 && r.status < 400) || r.status === 429 || r.status === 403,
  });

  if (requestDelay > 0) {
    sleep(requestDelay);
  }
}
