import http from 'k6/http';
import { sleep, check } from 'k6';
import { Counter } from 'k6/metrics';

const okResponses = new Counter('status_200_ok');
const blockedResponses = new Counter('status_429_or_403_blocked');
const serverErrors = new Counter('status_5xx_server_crash');

// फॉर्म से आने वाली वैल्यूज़ बिना किसी कोड लिमिट के सीधे लागू होंगी
const targetUrl = __ENV.TARGET_URL || 'https://example.com';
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
  const params = {
    headers: {
      'User-Agent': 'OwnSite-LoadTester/1.0',
      'Cache-Control': 'no-cache',
    },
    timeout: testMode === 'connection_hold' ? '30s' : '10s',
  };

  const separator = targetUrl.includes('?') ? '&' : '?';
  const finalUrl = `${targetUrl}${separator}_lt=${Date.now()}_${Math.random().toString(36).substring(7)}`;

  const res = http.get(finalUrl, params);

  if (res.status === 200) {
    okResponses.add(1);
  } else if (res.status === 429 || res.status === 403) {
    blockedResponses.add(1);
  } else if (res.status >= 500) {
    serverErrors.add(1);
  }

  check(res, {
    'Site Alive (200) or Protected (429/403)': (r) => r.status === 200 || r.status === 429 || r.status === 403,
  });

  // फॉर्म में डाला गया Delay लागू होगा (0 डालने पर बिना रुके लगातार रिक्वेस्ट जाएगी)
  if (requestDelay > 0) {
    sleep(requestDelay);
  }
}
