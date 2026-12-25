self.addEventListener("push", (event) => {
  const { device, event: id, topic, targetId } = event.data.json();
  if (!/^[a-f0-9-]{36}$/.test(targetId)) return;
  event.waitUntil(
    fetch("/api/v1/customer/notifications", {
      cache: "no-store",
      credentials: "same-origin",
    })
      .then(async (response) => {
        if (
          !device ||
          !response.ok ||
          (await response.json()).deviceId !== device
        )
          return;
        return self.registration.showNotification("ChronoStrata", {
          body: "Откройте приложение, чтобы посмотреть обновление.",
          icon: "/logo.png",
          tag: "notice-" + id,
          data: {
            id,
            path: (topic === "offer" ? "/quotes/" : "/orders/") + targetId,
          },
        });
      })
      .catch(() => {}),
  );
});

self.addEventListener("notificationclick", (event) => {
  const { id, path } = event.notification.data;
  event.notification.close();
  event.waitUntil(
    Promise.all([
      self.clients.openWindow(path),
      fetch("/api/v1/customer/notifications/read/" + encodeURIComponent(id), {
        method: "PUT",
        credentials: "same-origin",
      }).catch(() => {}),
    ]),
  );
});
