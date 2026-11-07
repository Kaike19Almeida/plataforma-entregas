const crypto = require("node:crypto");
const webpush = require("web-push");
const conexao = require("../database");

function configuracaoVapid() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;

  if (!publicKey || !privateKey || !subject) {
    return null;
  }

  return { publicKey, privateKey, subject };
}

function configurarWebPush() {
  const configuracao = configuracaoVapid();
  if (!configuracao) {
    return null;
  }
  webpush.setVapidDetails(
    configuracao.subject,
    configuracao.publicKey,
    configuracao.privateKey
  );
  return configuracao;
}

function hashEndpoint(endpoint) {
  return crypto.createHash("sha256").update(endpoint).digest("hex");
}

function validarEndpointPush(endpoint) {
  if (typeof endpoint !== "string" || endpoint.length > 2048) {
    return false;
  }
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") {
    return false;
  }

  const host = url.hostname.toLowerCase();
  return host === "fcm.googleapis.com" ||
    host === "push.services.mozilla.com" ||
    host.endsWith(".push.services.mozilla.com") ||
    host === "web.push.apple.com" ||
    host.endsWith(".notify.windows.com") ||
    host.endsWith(".wns.windows.com");
}

async function salvarInscricao(usuarioId, inscricao) {
  if (!inscricao || typeof inscricao !== "object") {
    throw new Error("Inscrição de notificações inválida.");
  }
  const endpoint = inscricao.endpoint;
  const chaves = inscricao.keys;
  if (
    typeof endpoint !== "string" ||
    endpoint.length > 2048 ||
    typeof chaves?.p256dh !== "string" ||
    typeof chaves?.auth !== "string" ||
    chaves.p256dh.length > 255 ||
    chaves.auth.length > 255
  ) {
    throw new Error("Inscrição de notificações inválida.");
  }
  if (!validarEndpointPush(endpoint)) {
    throw new Error("Endereço do serviço de notificações inválido ou não suportado.");
  }

  await conexao.query(
    `INSERT INTO notificacoes_push
      (usuario_id, endpoint_hash, endpoint, chave_publica, chave_autenticacao)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE usuario_id = VALUES(usuario_id),
       endpoint = VALUES(endpoint), chave_publica = VALUES(chave_publica),
       chave_autenticacao = VALUES(chave_autenticacao)`,
    [
      usuarioId,
      hashEndpoint(endpoint),
      endpoint,
      chaves.p256dh,
      chaves.auth,
    ]
  );
}

async function removerInscricao(usuarioId, endpoint) {
  if (typeof endpoint !== "string" || endpoint.length > 2048) {
    throw new Error("Endereço do serviço de notificações inválido.");
  }
  await conexao.query(
    "DELETE FROM notificacoes_push WHERE usuario_id = ? AND endpoint_hash = ?",
    [usuarioId, hashEndpoint(endpoint)]
  );
}

async function notificarEntregador(entregadorId, entregaId) {
  const configuracao = configurarWebPush();
  if (!configuracao) {
    console.warn("Notificação push não enviada: configure as variáveis VAPID.");
    return;
  }

  const [inscricoes] = await conexao.query(
    `SELECT p.id, p.endpoint, p.chave_publica, p.chave_autenticacao
     FROM notificacoes_push p
     INNER JOIN entregadores e ON e.usuario_id = p.usuario_id
     WHERE e.id = ?`,
    [entregadorId]
  );
  const payload = JSON.stringify({
    title: "Nova corrida disponível",
    body: "Uma nova oferta de entrega foi enviada para você.",
    url: "/",
    entregaId,
  });

  await Promise.all(inscricoes.map(async (inscricao) => {
    try {
      await webpush.sendNotification(
        {
          endpoint: inscricao.endpoint,
          keys: {
            p256dh: inscricao.chave_publica,
            auth: inscricao.chave_autenticacao,
          },
        },
        payload,
        { timeout: 8000 }
      );
    } catch (erro) {
      if (erro.statusCode === 404 || erro.statusCode === 410) {
        await conexao.query(
          "DELETE FROM notificacoes_push WHERE id = ?",
          [inscricao.id]
        );
        return;
      }
      console.error("Erro ao enviar notificação push:", erro);
    }
  }));
}

module.exports = {
  configuracaoVapid,
  notificarEntregador,
  removerInscricao,
  salvarInscricao,
  validarEndpointPush,
};
