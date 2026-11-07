const { distanciaEmKm } = require("../utils/localizacao");
const { notificarEntregador } = require("./notificacoesPush");

function configuracaoPositiva(nome, padrao, maximo) {
  const valor = process.env[nome] === undefined ? padrao : Number(process.env[nome]);

  if (!Number.isFinite(valor) || valor <= 0 || valor > maximo) {
    throw new Error(`A variável ${nome} possui um valor inválido.`);
  }

  return valor;
}

const RAIO_OFERTAS_KM = configuracaoPositiva("DELIVERY_OFFER_RADIUS_KM", 10, 500);
const PRAZO_OFERTA_MINUTOS = configuracaoPositiva(
  "DELIVERY_OFFER_TIMEOUT_MINUTES",
  2,
  1440
);

async function criarProximaOferta(conexao, entrega) {
  if (entrega.status !== "procurando_entregador" || entrega.entregador_id) {
    return null;
  }

  await conexao.query(
    `UPDATE ofertas_entrega
     SET status = 'expirada'
     WHERE entrega_id = ? AND status = 'enviada' AND expira_em <= NOW()`,
    [entrega.id]
  );

  const [ofertasAtivas] = await conexao.query(
    `SELECT id, entregador_id, expira_em
     FROM ofertas_entrega
     WHERE entrega_id = ? AND status = 'enviada' AND expira_em > NOW()
     LIMIT 1`,
    [entrega.id]
  );

  if (ofertasAtivas.length) {
    return ofertasAtivas[0];
  }

  const margemLatitude = RAIO_OFERTAS_KM / 110.574;
  const menorLatitude = Math.max(-90, Number(entrega.coleta_latitude) - margemLatitude);
  const maiorLatitude = Math.min(90, Number(entrega.coleta_latitude) + margemLatitude);
  const cossenoLatitude = Math.cos((Number(entrega.coleta_latitude) * Math.PI) / 180);
  const margemLongitude =
    cossenoLatitude < 0.000001 ? 180 : RAIO_OFERTAS_KM / (111.32 * cossenoLatitude);
  const menorLongitude =
    margemLongitude >= 180
      ? -180
      : Math.max(-180, Number(entrega.coleta_longitude) - margemLongitude);
  const maiorLongitude =
    margemLongitude >= 180
      ? 180
      : Math.min(180, Number(entrega.coleta_longitude) + margemLongitude);

  const [entregadores] = await conexao.query(
    `SELECT e.id, e.latitude, e.longitude
     FROM entregadores e
     INNER JOIN usuarios u ON u.id = e.usuario_id
     WHERE e.disponivel = 1
       AND u.ativo = 1
       AND e.latitude IS NOT NULL
       AND e.longitude IS NOT NULL
       AND e.latitude BETWEEN ? AND ?
       AND e.longitude BETWEEN ? AND ?
       AND NOT EXISTS (
         SELECT 1
         FROM ofertas_entrega o
         WHERE o.entrega_id = ? AND o.entregador_id = e.id
       )`,
    [
      menorLatitude,
      maiorLatitude,
      menorLongitude,
      maiorLongitude,
      entrega.id,
    ]
  );

  const maisProximo = entregadores
    .map((entregador) => ({
      ...entregador,
      distancia: distanciaEmKm(
        Number(entrega.coleta_latitude),
        Number(entrega.coleta_longitude),
        Number(entregador.latitude),
        Number(entregador.longitude)
      ),
    }))
    .filter((entregador) => entregador.distancia <= RAIO_OFERTAS_KM)
    .sort(
      (a, b) => a.distancia - b.distancia || a.id - b.id
    )[0];

  if (!maisProximo) {
    return null;
  }

  const expiraEm = new Date(Date.now() + PRAZO_OFERTA_MINUTOS * 60 * 1000);
  const [resultado] = await conexao.query(
    `INSERT INTO ofertas_entrega
      (entrega_id, entregador_id, status, enviada_em, expira_em)
     VALUES (?, ?, 'enviada', NOW(), ?)`,
    [entrega.id, maisProximo.id, expiraEm]
  );

  return {
    id: resultado.insertId,
    entregador_id: maisProximo.id,
    expira_em: expiraEm,
  };
}

async function garantirProximaOferta(conexao, entregaId) {
  const [entregas] = await conexao.query(
    `SELECT id, entregador_id, status, coleta_latitude, coleta_longitude
     FROM entregas WHERE id = ? FOR UPDATE`,
    [entregaId]
  );

  if (!entregas.length) {
    return null;
  }

  return criarProximaOferta(conexao, entregas[0]);
}

async function comTransacao(callback) {
  const conexao = require("../database");
  const transacao = await conexao.getConnection();

  try {
    await transacao.beginTransaction();
    const resultado = await callback(transacao);
    await transacao.commit();
    return resultado;
  } catch (erro) {
    await transacao.rollback();
    throw erro;
  } finally {
    transacao.release();
  }
}

async function processarOfertasExpiradasDoEntregador(entregadorId) {
  const conexao = require("../database");
  const [expiradas] = await conexao.query(
    `SELECT DISTINCT entrega_id
     FROM ofertas_entrega
     WHERE entregador_id = ? AND status = 'enviada' AND expira_em <= NOW()`,
    [entregadorId]
  );

  for (const oferta of expiradas) {
    const proximaOferta = await comTransacao((transacao) =>
      garantirProximaOferta(transacao, oferta.entrega_id)
    );
    if (proximaOferta) {
      try {
        await notificarEntregador(proximaOferta.entregador_id, oferta.entrega_id);
      } catch (erro) {
        console.error("Erro ao notificar sobre oferta após expiração:", erro);
      }
    }
  }
}

module.exports = {
  criarProximaOferta,
  garantirProximaOferta,
  comTransacao,
  processarOfertasExpiradasDoEntregador,
};
