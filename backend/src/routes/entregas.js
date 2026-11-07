const express = require("express");
const conexao = require("../database");
const authMiddleware = require("../middlewares/authMiddleware");
const autorizarTipo = require("../middlewares/autorizarTipo");
const { lerCoordenada } = require("../utils/localizacao");
const { normalizarParadas } = require("../utils/paradas");
const {
  calcularPrecoInformado,
  validarValorInformado,
} = require("../services/precos");
const { notificarEntregador } = require("../services/notificacoesPush");
const {
  comTransacao,
  criarProximaOferta,
  garantirProximaOferta,
} = require("../services/ofertasEntrega");

const router = express.Router();
const acesso = [authMiddleware, autorizarTipo("estabelecimento", "entregador", "admin")];
const estadosAtivos = ["em_andamento", "coletada"];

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

function localizarCoordenadasOpcionais(corpo) {
  const latitude = lerCoordenada(corpo.latitude, -90, 90);
  const longitude = lerCoordenada(corpo.longitude, -180, 180);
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

async function anexarParadas(entregas) {
  if (!entregas.length) {
    return entregas;
  }
  const ids = entregas.map((entrega) => entrega.id ?? entrega.entrega_id);
  const [paradas] = await conexao.query(
    `SELECT id, entrega_id, ordem, cliente_nome, cliente_telefone, endereco,
            status, entregue_em
     FROM entregas_paradas WHERE entrega_id IN (?) ORDER BY entrega_id, ordem`,
    [ids]
  );
  const porEntrega = new Map();
  for (const parada of paradas) {
    if (!porEntrega.has(parada.entrega_id)) {
      porEntrega.set(parada.entrega_id, []);
    }
    porEntrega.get(parada.entrega_id).push(parada);
  }
  return entregas.map((entrega) => ({
    ...entrega,
    paradas: porEntrega.get(entrega.id ?? entrega.entrega_id) || [],
  }));
}

async function notificarNovaOferta(oferta, entregaId) {
  if (!oferta || !oferta.entregador_id) {
    return;
  }
  try {
    await notificarEntregador(oferta.entregador_id, entregaId);
  } catch (erro) {
    console.error("Erro ao notificar entregador sobre nova oferta:", erro);
  }
}

async function obterEntregadorId(usuarioId) {
  const [entregadores] = await conexao.query(
    "SELECT id FROM entregadores WHERE usuario_id = ?",
    [usuarioId]
  );
  return entregadores.length ? entregadores[0].id : null;
}

router.post("/", ...acesso, async (req, res) => {
  if (req.usuario.tipo !== "estabelecimento") {
    return res.status(403).json({
      mensagem: "Somente estabelecimentos podem criar entregas.",
    });
  }

  const corpo = req.body || {};
  const destinos = normalizarParadas(
    Array.isArray(corpo.paradas)
      ? corpo.paradas
      : [{
        cliente_nome: corpo.cliente_nome,
        cliente_telefone: corpo.cliente_telefone,
        endereco: corpo.endereco_entrega,
      }]
  );
  const enderecoColeta =
    corpo.endereco_coleta === undefined
      ? undefined
      : texto(corpo.endereco_coleta, 255, true);
  const destino = localizarCoordenadasOpcionais({
    latitude: corpo.entrega_latitude,
    longitude: corpo.entrega_longitude,
  });
  const valorTotal = validarValorInformado(corpo.valor_total);

  if (destinos.erro || (corpo.endereco_coleta !== undefined && !enderecoColeta)) {
    return res.status(400).json({
      mensagem: destinos.erro || "Informe um endereço de coleta válido.",
    });
  }
  if (destino.erro) {
    return res.status(400).json({ mensagem: destino.erro });
  }
  if (valorTotal === null) {
    return res.status(400).json({
      mensagem: "Informe um valor total válido entre R$ 0,01 e R$ 10.000,00.",
    });
  }

  try {
    const [estabelecimentos] = await conexao.query(
      `SELECT id, endereco, latitude, longitude
       FROM estabelecimentos WHERE usuario_id = ?`,
      [Number(req.usuario.id)]
    );
    if (!estabelecimentos.length) {
      return res.status(409).json({
        mensagem: "Cadastre o perfil do estabelecimento antes de criar entregas.",
      });
    }

    const estabelecimento = estabelecimentos[0];
    const enderecoColetaFinal = enderecoColeta || estabelecimento.endereco;
    if (
      estabelecimento.latitude === null ||
      estabelecimento.longitude === null
    ) {
      return res.status(409).json({
        mensagem: "Cadastre a localização do estabelecimento antes de criar entregas.",
      });
    }

    const preco = calcularPrecoInformado(valorTotal);
    const primeiraParada = destinos.paradas[0];

    const resultado = await comTransacao(async (transacao) => {
      const [insercao] = await transacao.query(
        `INSERT INTO entregas
          (estabelecimento_id, cliente_nome, cliente_telefone,
           endereco_coleta, coleta_latitude, coleta_longitude,
           endereco_entrega, entrega_latitude, entrega_longitude,
           distancia_km, valor_total, valor_entregador, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'procurando_entregador')`,
        [
          estabelecimento.id,
          primeiraParada.cliente_nome,
          primeiraParada.cliente_telefone,
          enderecoColetaFinal,
          estabelecimento.latitude,
          estabelecimento.longitude,
          primeiraParada.endereco,
          destino.latitude,
          destino.longitude,
          null,
          preco.valor_total,
          preco.valor_entregador,
        ]
      );
      for (const [indice, parada] of destinos.paradas.entries()) {
        await transacao.query(
          `INSERT INTO entregas_paradas
            (entrega_id, ordem, cliente_nome, cliente_telefone, endereco)
           VALUES (?, ?, ?, ?, ?)`,
          [
            insercao.insertId,
            indice + 1,
            parada.cliente_nome,
            parada.cliente_telefone,
            parada.endereco,
          ]
        );
      }

      const oferta = await criarProximaOferta(transacao, {
        id: insercao.insertId,
        status: "procurando_entregador",
        entregador_id: null,
        coleta_latitude: estabelecimento.latitude,
        coleta_longitude: estabelecimento.longitude,
      });
      return { id: insercao.insertId, oferta };
    });

    await notificarNovaOferta(resultado.oferta, resultado.id);
    return res.status(201).json({
      mensagem: resultado.oferta
        ? "Entrega criada e enviada ao entregador disponível mais próximo."
        : "Entrega criada. Não há entregadores disponíveis no raio de busca.",
      entrega: {
        id: resultado.id,
        estabelecimento_id: estabelecimento.id,
        cliente_nome: primeiraParada.cliente_nome,
        cliente_telefone: primeiraParada.cliente_telefone,
        endereco_coleta: enderecoColetaFinal,
        coleta_latitude: estabelecimento.latitude,
        coleta_longitude: estabelecimento.longitude,
        endereco_entrega: primeiraParada.endereco,
        entrega_latitude: destino.latitude,
        entrega_longitude: destino.longitude,
        distancia_km: null,
        paradas: destinos.paradas.map((parada, indice) => ({
          ...parada,
          ordem: indice + 1,
          status: "pendente",
        })),
        ...preco,
        status: "procurando_entregador",
        oferta_enviada: Boolean(resultado.oferta),
      },
    });
  } catch (erro) {
    console.error("Erro ao criar entrega:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao criar entrega.",
    });
  }
});

router.get("/", ...acesso, async (req, res) => {
  try {
    let filtro = "";
    const valores = [];

    if (req.usuario.tipo === "estabelecimento") {
      filtro = "WHERE e.usuario_id = ?";
      valores.push(Number(req.usuario.id));
    } else if (req.usuario.tipo === "entregador") {
      const entregadorId = await obterEntregadorId(Number(req.usuario.id));
      if (!entregadorId) {
        return res.status(404).json({
          mensagem: "Cadastre seu perfil de entregador para consultar entregas.",
        });
      }
      filtro = "WHERE d.entregador_id = ?";
      valores.push(entregadorId);
    }

    const [entregas] = await conexao.query(
      `SELECT d.id, d.estabelecimento_id, d.entregador_id,
              d.cliente_nome, d.cliente_telefone, d.endereco_coleta,
              d.coleta_latitude, d.coleta_longitude, d.endereco_entrega,
              d.entrega_latitude, d.entrega_longitude, d.distancia_km,
              d.valor_total, d.valor_entregador, d.status, d.criado_em,
              d.atualizado_em, e.nome_fantasia, ur.nome AS entregador_nome
       FROM entregas d
       INNER JOIN estabelecimentos e ON e.id = d.estabelecimento_id
       LEFT JOIN entregadores r ON r.id = d.entregador_id
       LEFT JOIN usuarios ur ON ur.id = r.usuario_id
       ${filtro}
       ORDER BY d.criado_em DESC
       LIMIT 100`,
      valores
    );

    return res.json({ entregas: await anexarParadas(entregas) });
  } catch (erro) {
    console.error("Erro ao listar entregas:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao listar entregas.",
    });
  }
});

router.get("/:id", ...acesso, async (req, res) => {
  const entregaId = Number(req.params.id);
  if (!Number.isSafeInteger(entregaId) || entregaId <= 0) {
    return res.status(400).json({ mensagem: "Identificador de entrega inválido." });
  }

  try {
    const [entregas] = await conexao.query(
      `SELECT d.*, e.usuario_id AS usuario_estabelecimento_id,
              r.usuario_id AS usuario_entregador_id, e.nome_fantasia
       FROM entregas d
       INNER JOIN estabelecimentos e ON e.id = d.estabelecimento_id
       LEFT JOIN entregadores r ON r.id = d.entregador_id
       WHERE d.id = ?`,
      [entregaId]
    );
    if (!entregas.length) {
      return res.status(404).json({ mensagem: "Entrega não encontrada." });
    }

    const entrega = entregas[0];
    const permitido =
      req.usuario.tipo === "admin" ||
      (req.usuario.tipo === "estabelecimento" &&
        Number(entrega.usuario_estabelecimento_id) === Number(req.usuario.id)) ||
      (req.usuario.tipo === "entregador" &&
        Number(entrega.usuario_entregador_id) === Number(req.usuario.id));
    if (!permitido) {
      return res.status(403).json({
        mensagem: "Você não tem acesso a esta entrega.",
      });
    }

    const {
      usuario_estabelecimento_id: _usuarioEstabelecimentoId,
      usuario_entregador_id: _usuarioEntregadorId,
      ...entregaPublica
    } = entrega;
    const [entregaComParadas] = await anexarParadas([entregaPublica]);
    return res.json({
      entrega: {
        ...entregaComParadas,
        valor_plataforma: Number(
          (Number(entrega.valor_total) - Number(entrega.valor_entregador)).toFixed(2)
        ),
      },
    });
  } catch (erro) {
    console.error("Erro ao consultar entrega:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao consultar entrega.",
    });
  }
});

router.post("/:id/buscar-entregador", ...acesso, async (req, res) => {
  if (req.usuario.tipo !== "estabelecimento" && req.usuario.tipo !== "admin") {
    return res.status(403).json({
      mensagem: "Somente o estabelecimento ou um administrador pode buscar entregadores.",
    });
  }
  const entregaId = Number(req.params.id);
  if (!Number.isSafeInteger(entregaId) || entregaId <= 0) {
    return res.status(400).json({ mensagem: "Identificador de entrega inválido." });
  }

  try {
    const resultado = await comTransacao(async (transacao) => {
      const [entregas] = await transacao.query(
        `SELECT d.id, d.status, d.entregador_id, d.coleta_latitude,
                d.coleta_longitude, e.usuario_id
         FROM entregas d
         INNER JOIN estabelecimentos e ON e.id = d.estabelecimento_id
         WHERE d.id = ? FOR UPDATE`,
        [entregaId]
      );
      if (!entregas.length) {
        return { erro: "nao_encontrada" };
      }
      const entrega = entregas[0];
      if (
        req.usuario.tipo === "estabelecimento" &&
        Number(entrega.usuario_id) !== Number(req.usuario.id)
      ) {
        return { erro: "sem_permissao" };
      }
      if (entrega.status !== "procurando_entregador" || entrega.entregador_id) {
        return { erro: "indisponivel" };
      }
      const oferta = await garantirProximaOferta(transacao, entregaId);
      return { oferta };
    });

    if (resultado.erro === "nao_encontrada") {
      return res.status(404).json({ mensagem: "Entrega não encontrada." });
    }
    if (resultado.erro === "sem_permissao") {
      return res.status(403).json({ mensagem: "Você não tem acesso a esta entrega." });
    }
    if (resultado.erro === "indisponivel") {
      return res.status(409).json({
        mensagem: "A entrega não está aguardando um entregador.",
      });
    }
    await notificarNovaOferta(resultado.oferta, entregaId);
    return res.json({
      mensagem: resultado.oferta
        ? "Oferta enviada ao entregador disponível mais próximo."
        : "Nenhum entregador disponível no raio de busca.",
      oferta_enviada: Boolean(resultado.oferta),
    });
  } catch (erro) {
    console.error("Erro ao buscar entregador:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao buscar entregador.",
    });
  }
});

router.patch("/:id/paradas/:paradaId/status", ...acesso, async (req, res) => {
  const entregaId = Number(req.params.id);
  const paradaId = Number(req.params.paradaId);
  if (
    !Number.isSafeInteger(entregaId) || entregaId <= 0 ||
    !Number.isSafeInteger(paradaId) || paradaId <= 0
  ) {
    return res.status(400).json({ mensagem: "Identificador de entrega ou parada inválido." });
  }
  if (!req.body || req.body.status !== "entregue") {
    return res.status(400).json({ mensagem: "O status da parada deve ser entregue." });
  }

  try {
    const resultado = await comTransacao(async (transacao) => {
      const [entregas] = await transacao.query(
        `SELECT d.id, d.status, d.entregador_id,
                e.usuario_id AS usuario_estabelecimento_id,
                r.usuario_id AS usuario_entregador_id
         FROM entregas d
         INNER JOIN estabelecimentos e ON e.id = d.estabelecimento_id
         LEFT JOIN entregadores r ON r.id = d.entregador_id
         WHERE d.id = ? FOR UPDATE`,
        [entregaId]
      );
      if (!entregas.length) {
        return { erro: "nao_encontrada" };
      }
      const entrega = entregas[0];
      if (
        req.usuario.tipo !== "admin" &&
        !(req.usuario.tipo === "entregador" &&
          Number(entrega.usuario_entregador_id) === Number(req.usuario.id))
      ) {
        return { erro: "sem_permissao" };
      }
      if (entrega.status !== "coletada") {
        return { erro: "coleta_pendente" };
      }

      const [paradas] = await transacao.query(
        `SELECT id, ordem, status FROM entregas_paradas
         WHERE entrega_id = ? ORDER BY ordem FOR UPDATE`,
        [entregaId]
      );
      const primeiraPendente = paradas.find((parada) => parada.status === "pendente");
      if (!primeiraPendente || Number(primeiraPendente.id) !== paradaId) {
        return { erro: "ordem_invalida" };
      }

      await transacao.query(
        `UPDATE entregas_paradas SET status = 'entregue', entregue_em = NOW()
         WHERE id = ? AND entrega_id = ?`,
        [paradaId, entregaId]
      );
      const restam = paradas.filter(
        (parada) => parada.status === "pendente" && Number(parada.id) !== paradaId
      ).length;
      if (!restam) {
        await transacao.query(
          "UPDATE entregas SET status = 'entregue' WHERE id = ?",
          [entregaId]
        );
        await transacao.query(
          "UPDATE entregadores SET disponivel = 0 WHERE id = ?",
          [entrega.entregador_id]
        );
      }
      return { restam };
    });

    if (resultado.erro === "nao_encontrada") {
      return res.status(404).json({ mensagem: "Entrega não encontrada." });
    }
    if (resultado.erro === "sem_permissao") {
      return res.status(403).json({ mensagem: "Você não tem acesso a esta entrega." });
    }
    if (resultado.erro === "coleta_pendente") {
      return res.status(409).json({ mensagem: "Confirme a coleta antes de concluir destinos." });
    }
    if (resultado.erro === "ordem_invalida") {
      return res.status(409).json({ mensagem: "Conclua os destinos na ordem da corrida." });
    }
    return res.json({
      mensagem: resultado.restam
        ? "Destino concluído. Siga para a próxima parada."
        : "Todos os destinos foram concluídos.",
      status: resultado.restam ? "coletada" : "entregue",
      paradas_pendentes: resultado.restam,
    });
  } catch (erro) {
    console.error("Erro ao concluir parada:", erro);
    return res.status(500).json({ mensagem: "Erro interno ao concluir destino." });
  }
});

router.patch("/:id/status", ...acesso, async (req, res) => {
  const entregaId = Number(req.params.id);
  const novoStatus = req.body && req.body.status;
  if (!Number.isSafeInteger(entregaId) || entregaId <= 0) {
    return res.status(400).json({ mensagem: "Identificador de entrega inválido." });
  }
  if (typeof novoStatus !== "string") {
    return res.status(400).json({ mensagem: "Informe o novo status da entrega." });
  }

  try {
    const resultado = await comTransacao(async (transacao) => {
      const [entregas] = await transacao.query(
        `SELECT d.id, d.status, d.entregador_id, e.usuario_id AS usuario_estabelecimento_id,
                r.usuario_id AS usuario_entregador_id
         FROM entregas d
         INNER JOIN estabelecimentos e ON e.id = d.estabelecimento_id
         LEFT JOIN entregadores r ON r.id = d.entregador_id
         WHERE d.id = ? FOR UPDATE`,
        [entregaId]
      );
      if (!entregas.length) {
        return { erro: "nao_encontrada" };
      }

      const entrega = entregas[0];
      const eDono =
        req.usuario.tipo === "estabelecimento" &&
        Number(entrega.usuario_estabelecimento_id) === Number(req.usuario.id);
      const eEntregador =
        req.usuario.tipo === "entregador" &&
        Number(entrega.usuario_entregador_id) === Number(req.usuario.id);
      const eAdmin = req.usuario.tipo === "admin";

      if (!eDono && !eEntregador && !eAdmin) {
        return { erro: "sem_permissao" };
      }
      if (novoStatus === "cancelada") {
        if (
          (!eDono && !eAdmin) ||
          !["pendente", "procurando_entregador"].includes(entrega.status)
        ) {
          return { erro: "transicao_invalida" };
        }
        await transacao.query(
          `UPDATE entregas SET status = 'cancelada'
           WHERE id = ?`,
          [entregaId]
        );
        await transacao.query(
          `UPDATE ofertas_entrega SET status = 'expirada'
           WHERE entrega_id = ? AND status = 'enviada'`,
          [entregaId]
        );
        return { status: "cancelada" };
      }

      const transicoesPermitidas =
        eEntregador && entrega.status === "em_andamento" && novoStatus === "coletada"
          ? true
          : eEntregador && entrega.status === "coletada" && novoStatus === "entregue";
      if (!transicoesPermitidas) {
        return { erro: "transicao_invalida" };
      }

      if (novoStatus === "entregue") {
        const [paradasPendentes] = await transacao.query(
          `SELECT id FROM entregas_paradas
           WHERE entrega_id = ? AND status = 'pendente'
           ORDER BY ordem LIMIT 2 FOR UPDATE`,
          [entregaId]
        );
        if (paradasPendentes.length !== 1) {
          return { erro: "concluir_paradas" };
        }
        await transacao.query(
          `UPDATE entregas_paradas SET status = 'entregue', entregue_em = NOW()
           WHERE id = ?`,
          [paradasPendentes[0].id]
        );
      }

      await transacao.query("UPDATE entregas SET status = ? WHERE id = ?", [
        novoStatus,
        entregaId,
      ]);
      if (novoStatus === "entregue") {
        await transacao.query(
          "UPDATE entregadores SET disponivel = 0 WHERE id = ?",
          [entrega.entregador_id]
        );
      }
      return { status: novoStatus };
    });

    if (resultado.erro === "nao_encontrada") {
      return res.status(404).json({ mensagem: "Entrega não encontrada." });
    }
    if (resultado.erro === "sem_permissao") {
      return res.status(403).json({ mensagem: "Você não tem acesso a esta entrega." });
    }
    if (resultado.erro === "transicao_invalida") {
      return res.status(409).json({
        mensagem: "Transição de status não permitida para esta entrega ou usuário.",
      });
    }
    if (resultado.erro === "concluir_paradas") {
      return res.status(409).json({
        mensagem: "Conclua cada destino na ordem da corrida.",
      });
    }

    return res.json({
      mensagem: "Status da entrega atualizado.",
      status: resultado.status,
    });
  } catch (erro) {
    console.error("Erro ao atualizar status da entrega:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao atualizar status da entrega.",
    });
  }
});

module.exports = router;
