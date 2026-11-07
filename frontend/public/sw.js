self.addEventListener("push", (evento) => {
  let dados = {};
  try {
    dados = evento.data ? evento.data.json() : {};
  } catch {
    dados = {
      title: "Rota Conecta",
      body: "Você tem uma nova atualização.",
    };
  }

  evento.waitUntil(
    self.registration.showNotification(dados.title || "Rota Conecta", {
      body: dados.body || "Você tem uma nova oferta.",
      icon: "/icon.svg",
      badge: "/icon.svg",
      tag: dados.entregaId ? `entrega-${dados.entregaId}` : "rota-conecta",
      data: { url: dados.url || "/" },
      requireInteraction: true,
    })
  );
});

self.addEventListener("notificationclick", (evento) => {
  evento.notification.close();
  const destino = new URL(evento.notification.data.url || "/", self.location.origin).href;
  evento.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientes) => {
      const cliente = clientes.find((item) => "focus" in item);
      if (cliente) {
        return cliente.focus().then(() => cliente.navigate(destino));
      }
      return self.clients.openWindow(destino);
    })
  );
});
