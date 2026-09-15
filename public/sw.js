// Wingi Connect Background Push Notification Service Worker
self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Listen for incoming Web Push events from server (even when browser / web app is closed)
self.addEventListener('push', (event) => {
  let data = {
    title: 'Wingi Connect Alert',
    body: 'New urgent update regarding grease trap maintenance & operations.',
    data: { url: '/' },
    tag: 'wingi-general'
  };
  
  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      data = {
        title: 'Wingi Connect Notification',
        body: event.data.text(),
        data: { url: '/' },
        tag: 'wingi-general'
      };
    }
  }

  const title = data.title || 'Wingi Connect Alert';
  const options = {
    body: data.body || 'You have a new urgent operational update.',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    vibrate: [300, 100, 300, 100, 400],
    data: data.data || { url: '/' },
    tag: data.tag || `wingi-${Date.now()}`,
    renotify: true,
    requireInteraction: true,
    silent: false,
    actions: [
      { action: 'open', title: 'Open Wingi' },
      { action: 'dismiss', title: 'Dismiss' }
    ]
  };

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

// Handle clicking on the background notification
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  if (event.action === 'dismiss') {
    return;
  }

  const targetUrl = (event.notification.data && event.notification.data.url) ? event.notification.data.url : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      // Check if an existing tab is already open
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i];
        if (client.url && 'focus' in client) {
          if ('navigate' in client && targetUrl && targetUrl !== '/') {
            client.navigate(targetUrl);
          }
          return client.focus();
        }
      }
      // If no tab is open (app is closed), open a new window with the target URL
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
