import http from 'k6/http';
import { sleep, check } from 'k6';
import { Counter } from 'k6/metrics';

// कस्टम काउंटर्स ताकि साफ़ दिखे कितनी रिक्वेस्ट पास हुईं और कितनी ब्लॉक हुईं
const okResponses = new Counter('status_200_ok');
const blockedResponses = new Counter('status_429_or_403_blocked');
const serverErrors = new Counter('status_5xx_server_crash');

const targetUrl = __ENV.TARGET_URL || 'https://example.com';
const testMode = __ENV.TEST_MODE || 'normal_load';
const vus = Math.min(parseInt(__ENV.VUS || '10', 10), 100); // सुरक्षा के लिए अधिकतम 100 यूज़र्स कैप
const duration = Math.min(parseInt(__ENV.DURATION || '20', 10), 120); // अधिकतम 120 सेकंड कैप

// चुने गए मोड के आधार पर लोड पैटर्न तय करना
function getStages() {
  if (testMode === 'spike_rate_limit') {
    // अचानक तेज़ ट्रैफ़िक भेजकर Rate Limiting चेक करने के लिए
    return [
      { duration: '3s', target: vus },
      { duration: `${duration}s`, target: vus },
      { duration: '2s', target: 0 },
    ];
  } else if (testMode === 'connection_hold') {
    // कनेक्शन को देर तक व्यस्त रखने (Slow/Hold) का असर चेक करने के लिए
    return [
      { duration: '5s', target: vus },
      { duration: `${duration}s`, target: vus },
      { duration: '5s', target: 0 },
    ];
  } else {
    // normal_load: धीरे-धीरे ट्रैफ़िक बढ़ाकर सर्वर की स्थिरता चेक करने के लिए
    const halfTime = Math.max(Math.floor(duration / 2), 5);
    return [
      { duration: `${halfTime}s`, target: Math.max(Math.floor(vus / 2), 1) },
      { duration: `${halfTime}s`, target: vus },
      { duration: '3s', target: 0 },
    ];
  }
}

export const options = {
  stages: getStages(),
  noConnectionReuse: testMode === 'connection_hold', // connection_hold में हर बार नया TCP/TLS कनेक्शन बनेगा
};

export default function () {
  const params = {
    headers: {
      'User-Agent': 'OwnSite-LoadTester/1.0',
      'Cache-Control': 'no-cache',
    },
    timeout: testMode === 'connection_hold' ? '30s' : '10s',
  };

  // कैश बाईपास करने के लिए रैंडम क्वेरी पैरामीटर जोड़ें ताकि असली सर्वर लोड टेस्ट हो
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

  // मोड के अनुसार अगली रिक्वेस्ट का इंतज़ार
  if (testMode === 'spike_rate_limit') {
    sleep(0.1); // बिना रुके तेज़ रिक्वेस्ट
  } else if (testMode === 'connection_hold') {
    sleep(3); // कनेक्शन खोलने के बाद सर्वर को होल्ड रखना
  } else {
    sleep(1); // सामान्य यूज़र जैसा व्यवहार
  }
}
