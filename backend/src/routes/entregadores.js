const express = require("express");
const conexao = require("../database");
const authMiddleware = require("../middlewares/authMiddleware");
const autorizarTipo = require("../middlewares/autorizarTipo");
const { lerCoordenada } = require("../utils/localizacao");
const {
  processarOfertasExpiradasDoEntregador,
  comTransacao,
  garantirProximaOferta,
} = require("../services/ofertasEntrega");
const { notificarEntregador } = require("../services/notificacoesPush");

const router = express.Router();
const acessoEntregador = [authMiddleware, autorizarTipo("entregador")];

function texto(valor, limite, obrigatorio = false) {
  if (typeof valor !== "string") {
    return obrigatorio ? null : undefined;
  }
  const normalizado = valor.trim();
  if ((!normalizado && obrigatorio) || normalizado.length > limite) {
    return null;
  }
  return normalizado || null;
}

function lerLocalizacao(latitudeValor, longitudeValor) {
  const latitude = lerCoordenada(latitudeValor, -90, 90);
  const longitude = lerCoordenada(longitudeValor, -180, 180);

  if (latitude.erro || longitude.erro) {
    return { erro: "Latitude ou longitude inválida." };
  }
  if (latitude.vazia !== longitude.vazia) {
    return { erro: "Informe latitude e longitude juntas." };
  }

  return {
    latitude: latitude.vazia ? null : latitude.valor,
    longitude: longitude.vazia ? null : longitude.valor,
  };
}

router.post("/", ...acessoEntregador, async (req, res) => {
  try {
    const corpo = req.body || {};
    const tipoVeiculo = texto(corpo.tipo_veiculo, 40, true);
    const placa = texto(corpo.placa, 10);
    const localizacao = lerLocalizacao(corpo.latitude, corpo.longitude);

    if (!tipoVeiculo || localizacao.erro) {
      return res.status(400).json({
        mensagem: localizacao.erro || "Informe um tipo de veículo válido.",
      });
    }

    const [resultado] = await conexao.query(
      `INSERT INTO entregadores
        (usuario_id, tipo_veiculo, placa, latitude, longitude)
       VALUES (?, ?, ?, ?, ?)`,
      [
        Number(req.usuario.id),
        tipoVeiculo,
        placa,
        localizacao.latitude,
        localizacao.longitude,
      ]
    );

    return res.status(201).json({
      mensagem: "Perfil do entregador cadastrado com sucesso.",
      entregador: {
        id: resultado.insertId,
        usuario_id: Number(req.usuario.id),
        tipo_veiculo: tipoVeiculo,
        placa,
        disponivel: 0,
        latitude: localizacao.latitude,
        longitude: localizacao.longitude,
      },
    });
  } catch (erro) {
    if (erro && erro.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        mensagem: "Este usuário já possui um perfil de entregador.",
      });
    }
    console.error("Erro ao cadastrar entregador:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao cadastrar entregador.",
    });
  }
});

router.get("/me", ...acessoEntregador, async (req, res) => {
  try {
    const [entregadores] = await conexao.query(
      `SELECT e.id, e.usuario_id, e.tipo_veiculo, e.placa, e.disponivel,
              e.latitude, e.longitude, e.criado_em
       FROM entregadores e WHERE e.usuario_id = ?`,
      [Number(req.usuario.id)]
    );

    if (!entregadores.length) {
      return res.status(404).json({
        mensagem: "Perfil do entregador não encontrado.",
      });
    }
    return res.json({ entregador: entregadores[0] });
  } catch (erro) {
    console.error("Erro ao consultar entregador:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao consultar entregador.",
    });
  }
});

router.patch("/me", ...acessoEntregador, async (req, res) => {
  try {
    const corpo = req.body || {};
    const [entregadores] = await conexao.query(
      "SELECT id FROM entregadores WHERE usuario_id = ?",
      [Number(req.usuario.id)]
    );
    if (!entregadores.length) {
      return res.status(404).json({
        mensagem: "Cadastre seu perfil de entregador antes de atualizá-lo.",
      });
    }

    const atualizacoes = [];
    const valores = [];
    if (Object.hasOwn(corpo, "tipo_veiculo")) {
      const tipoVeiculo = texto(corpo.tipo_veiculo, 40, true);
      if (!tipoVeiculo) {
        return res.status(400).json({ mensagem: "Tipo de veículo inválido." });
      }
      atualizacoes.push("tipo_veiculo = ?");
      valores.push(tipoVeiculo);
    }
    if (Object.hasOwn(corpo, "placa")) {
      const placa = corpo.placa === null ? null : texto(corpo.placa, 10, true);
      if (placa === undefined) {
        return res.status(400).json({ mensagem: "Placa inválida." });
      }
      atualizacoes.push("placa = ?");
      valores.push(placa);
    }
    if (!atualizacoes.length) {
      return res.status(400).json({
        mensagem: "Informe tipo_veiculo ou placa para atualizar.",
      });
    }

    valores.push(entregadores[0].id);
    await conexao.query(
      `UPDATE entregadores SET ${atualizacoes.join(", ")} WHERE id = ?`,
      valores
    );
    const [atualizado] = await conexao.query(
      `SELECT id, usuario_id, tipo_veiculo, placa, disponivel, latitude,
              longitude, criado_em
       FROM entregadores WHERE id = ?`,
      [entregadores[0].id]
    );
    return res.json({
      mensagem: "Perfil do entregador atualizado.",
      entregador: atualizado[0],
    });
  } catch (erro) {
    console.error("Erro ao atualizar entregador:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao atualizar entregador.",
    });
  }
});

router.patch("/me/localizacao", ...acessoEntregador, async (req, res) => {
  try {
    const corpo = req.body || {};
    const localizacao = lerLocalizacao(corpo.latitude, corpo.longitude);
    if (
      localizacao.erro ||
      localizacao.latitude === null ||
      localizacao.longitude === null
    ) {
      return res.status(400).json({
        mensagem: localizacao.erro || "Informe latitude e longitude.",
      });
    }

    const [perfis] = await conexao.query(
      "SELECT id FROM entregadores WHERE usuario_id = ?",
      [Number(req.usuario.id)]
    );
    if (!perfis.length) {
      return res.status(404).json({
        mensagem: "Perfil do entregador não encontrado.",
      });
    }

    await conexao.query(
      `UPDATE entregadores SET latitude = ?, longitude = ?
       WHERE usuario_id = ?`,
      [localizacao.latitude, localizacao.longitude, Number(req.usuario.id)]
    );
    return res.json({
      mensagem: "Localização atualizada.",
      localizacao: {
        latitude: localizacao.latitude,
        longitude: localizacao.longitude,
      },
    });
  } catch (erro) {
    console.error("Erro ao atualizar localização do entregador:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao atualizar localização.",
    });
  }
});

router.patch("/me/disponibilidade", ...acessoEntregador, async (req, res) => {
  try {
    const disponivel = req.body && req.body.disponivel;
    if (typeof disponivel !== "boolean") {
      return res.status(400).json({
        mensagem: "disponivel deve ser true ou false.",
      });
    }

    const [entregadores] = await conexao.query(
      `SELECT id, latitude, longitude FROM entregadores WHERE usuario_id = ?`,
      [Number(req.usuario.id)]
    );
    if (!entregadores.length) {
      return res.status(404).json({
        mensagem: "Perfil do entregador não encontrado.",
      });
    }

    if (disponivel) {
      const entregador = entregadores[0];
      if (entregador.latitude === null || entregador.longitude === null) {
        return res.status(400).json({
          mensagem: "Atualize sua localização antes de ficar disponível.",
        });
      }

      const [entregasAtivas] = await conexao.query(
        `SELECT id FROM entregas
         WHERE entregador_id = ? AND status IN ('em_andamento', 'coletada')
         LIMIT 1`,
        [entregador.id]
      );
      if (entregasAtivas.length) {
        return res.status(409).json({
          mensagem: "Finalize a entrega atual antes de ficar disponível.",
        });
      }
    }

    await conexao.query(
      "UPDATE entregadores SET disponivel = ? WHERE id = ?",
      [disponivel ? 1 : 0, entregadores[0].id]
    );
    return res.json({
      mensagem: disponivel
        ? "Você está disponível para receber ofertas."
        : "Você não receberá novas ofertas.",
      disponivel,
    });
  } catch (erro) {
    console.error("Erro ao alterar disponibilidade:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao alterar disponibilidade.",
    });
  }
});

router.get("/ofertas", ...acessoEntregador, async (req, res) => {
  try {
    const [perfis] = await conexao.query(
      "SELECT id FROM entregadores WHERE usuario_id = ?",
      [Number(req.usuario.id)]
    );
    if (!perfis.length) {
      return res.status(404).json({
        mensagem: "Cadastre seu perfil de entregador para consultar ofertas.",
      });
    }

    const entregadorId = perfis[0].id;
    await processarOfertasExpiradasDoEntregador(entregadorId);

    const [ofertas] = await conexao.query(
      `SELECT o.id AS oferta_id, o.expira_em, d.id AS entrega_id,
              d.cliente_nome, d.endereco_coleta,
              d.coleta_latitude, d.coleta_longitude, d.endereco_entrega,
              d.entrega_latitude, d.entrega_longitude, d.distancia_km,
              d.valor_entregador
       FROM ofertas_entrega o
       INNER JOIN entregas d ON d.id = o.entrega_id
       WHERE o.entregador_id = ? AND o.status = 'enviada'
         AND o.expira_em > NOW()
       ORDER BY o.enviada_em ASC`,
      [entregadorId]
    );
    const idsEntregas = ofertas.map((oferta) => oferta.entrega_id);
    if (idsEntregas.length) {
      const [paradas] = await conexao.query(
        `SELECT id, entrega_id, ordem, cliente_nome, endereco,
                status, entregue_em
         FROM entregas_paradas WHERE entrega_id IN (?) ORDER BY entrega_id, ordem`,
        [idsEntregas]
      );
      const porEntrega = new Map();
      for (const parada of paradas) {
        if (!porEntrega.has(parada.entrega_id)) {
          porEntrega.set(parada.entrega_id, []);
        }
        porEntrega.get(parada.entrega_id).push(parada);
      }
      for (const oferta of ofertas) {
        oferta.paradas = porEntrega.get(oferta.entrega_id) || [];
      }
    }
    return res.json({ ofertas });
  } catch (erro) {
    console.error("Erro ao consultar ofertas:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao consultar ofertas.",
    });
  }
});

async function responderOferta(req, res, aceitar) {
  try {
    const ofertaId = Number(req.params.ofertaId);
    if (!Number.isSafeInteger(ofertaId) || ofertaId <= 0) {
      return res.status(400).json({ mensagem: "Identificador inválido." });
    }

    const [perfis] = await conexao.query(
      "SELECT id FROM entregadores WHERE usuario_id = ?",
      [Number(req.usuario.id)]
    );
    if (!perfis.length) {
      return res.status(404).json({ mensagem: "Perfil do entregador não encontrado." });
    }

    const resultado = await comTransacao(async (transacao) => {
      const [referencias] = await transacao.query(
        `SELECT entrega_id FROM ofertas_entrega
         WHERE id = ? AND entregador_id = ?`,
        [ofertaId, perfis[0].id]
      );
      if (!referencias.length) {
        return { erro: "nao_encontrada" };
      }

      const entregaId = referencias[0].entrega_id;
      const [entregas] = await transacao.query(
        "SELECT id, entregador_id, status FROM entregas WHERE id = ? FOR UPDATE",
        [entregaId]
      );
      const [ofertas] = await transacao.query(
        `SELECT id, status, expira_em, expira_em <= NOW() AS expirou
         FROM ofertas_entrega
         WHERE id = ? AND entregador_id = ? FOR UPDATE`,
        [ofertaId, perfis[0].id]
      );
      if (!entregas.length || !ofertas.length) {
        return { erro: "nao_encontrada" };
      }

      const oferta = ofertas[0];
      const entrega = entregas[0];
      if (oferta.status !== "enviada") {
        return { erro: "ja_respondida" };
      }

      if (
        !oferta.expira_em ||
        Number(oferta.expirou)
      ) {
        await transacao.query(
          "UPDATE ofertas_entrega SET status = 'expirada' WHERE id = ?",
          [ofertaId]
        );
        const proximaOferta = await garantirProximaOferta(transacao, entregaId);
        return { erro: "expirada", proximaOferta, entregaId };
      }

      if (
        entrega.status !== "procurando_entregador" ||
        entrega.entregador_id !== null
      ) {
        await transacao.query(
          "UPDATE ofertas_entrega SET status = 'expirada' WHERE id = ?",
          [ofertaId]
        );
        return { erro: "entrega_indisponivel" };
      }

      if (!aceitar) {
        await transacao.query(
          "UPDATE ofertas_entrega SET status = 'recusada' WHERE id = ?",
          [ofertaId]
        );
        const proximaOferta = await garantirProximaOferta(
          transacao,
          entregaId
        );
        return { resultado: "recusada", proximaOferta, entregaId };
      }

      const [entregadores] = await transacao.query(
        `SELECT disponivel FROM entregadores WHERE id = ? FOR UPDATE`,
        [perfis[0].id]
      );
      if (!entregadores.length || !Number(entregadores[0].disponivel)) {
        await transacao.query(
          "UPDATE ofertas_entrega SET status = 'expirada' WHERE id = ?",
          [ofertaId]
        );
        const proximaOferta = await garantirProximaOferta(
          transacao,
          entregaId
        );
        return { erro: "indisponivel", proximaOferta, entregaId };
      }

      await transacao.query(
        "UPDATE ofertas_entrega SET status = 'aceita' WHERE id = ?",
        [ofertaId]
      );
      await transacao.query(
        `UPDATE ofertas_entrega
         SET status = 'expirada'
         WHERE entrega_id = ? AND id <> ? AND status = 'enviada'`,
        [entregaId, ofertaId]
      );
      await transacao.query(
        `UPDATE entregas SET entregador_id = ?, status = 'em_andamento'
         WHERE id = ?`,
        [perfis[0].id, entregaId]
      );
      await transacao.query(
        "UPDATE entregadores SET disponivel = 0 WHERE id = ?",
        [perfis[0].id]
      );
      await transacao.query(
        `INSERT INTO historico_entregas
          (entrega_id, usuario_id, evento, descricao)
         VALUES (?, ?, 'entregador_aceitou', 'Entregador aceitou a corrida.')`,
        [entregaId, Number(req.usuario.id)]
      );
      return { resultado: "aceita", entregaId };
    });

    if (resultado.proximaOferta) {
      try {
        await notificarEntregador(
          resultado.proximaOferta.entregador_id,
          resultado.entregaId
        );
      } catch (erro) {
        console.error("Erro ao notificar entregador sobre nova oferta:", erro);
      }
    }
    if (resultado.erro === "nao_encontrada") {
      return res.status(404).json({ mensagem: "Oferta não encontrada." });
    }
    if (resultado.erro === "expirada") {
      return res.status(410).json({ mensagem: "Esta oferta expirou." });
    }
    if (resultado.erro === "ja_respondida") {
      return res.status(409).json({ mensagem: "Esta oferta já foi respondida." });
    }
    if (resultado.erro === "entrega_indisponivel") {
      return res.status(409).json({ mensagem: "Esta entrega não está mais disponível." });
    }
    if (resultado.erro === "indisponivel") {
      return res.status(409).json({
        mensagem: "Fique disponível antes de aceitar uma oferta.",
      });
    }

    return res.json({
      mensagem: aceitar
        ? "Oferta aceita. Atualize o status quando coletar e entregar o pedido."
        : "Oferta recusada.",
      status: resultado.resultado,
      proxima_oferta_enviada: Boolean(resultado.proximaOferta),
    });
  } catch (erro) {
    console.error("Erro ao responder oferta:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao responder oferta.",
    });
  }
}

router.post(
  "/ofertas/:ofertaId/aceitar",
  ...acessoEntregador,
  (req, res) => responderOferta(req, res, true)
);
router.post(
  "/ofertas/:ofertaId/recusar",
  ...acessoEntregador,
  (req, res) => responderOferta(req, res, false)
);

module.exports = router;
