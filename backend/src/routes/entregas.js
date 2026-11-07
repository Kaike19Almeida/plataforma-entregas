const express = require("express");
const conexao = require("../database");
const authMiddleware = require("../middlewares/authMiddleware");
const autorizarTipo = require("../middlewares/autorizarTipo");
const { lerCoordenada } = require("../utils/localizacao");
const {
  calcularPrecoInformado,
  validarValorInformado,
} = require("../services/precos");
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
  const clienteNome = texto(corpo.cliente_nome, 120, true);
  const clienteTelefone =
    corpo.cliente_telefone === undefined || corpo.cliente_telefone === null
      ? null
      : texto(corpo.cliente_telefone, 20, true);
  const enderecoEntrega = texto(corpo.endereco_entrega, 255, true);
  const destino = localizarCoordenadasOpcionais({
    latitude: corpo.entrega_latitude,
    longitude: corpo.entrega_longitude,
  });
  const valorTotal = validarValorInformado(corpo.valor_total);

  if (
    !clienteNome ||
    !enderecoEntrega ||
    (clienteTelefone === null &&
      corpo.cliente_telefone !== undefined &&
      corpo.cliente_telefone !== null)
  ) {
    return res.status(400).json({
      mensagem: "Informe nome do cliente e endereço de entrega válidos.",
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
    if (
      estabelecimento.latitude === null ||
      estabelecimento.longitude === null
    ) {
      return res.status(409).json({
        mensagem: "Cadastre a localização do estabelecimento antes de criar entregas.",
      });
    }

    const preco = calcularPrecoInformado(valorTotal);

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
          clienteNome,
          clienteTelefone,
          estabelecimento.endereco,
          estabelecimento.latitude,
          estabelecimento.longitude,
          enderecoEntrega,
          destino.latitude,
          destino.longitude,
          null,
          preco.valor_total,
          preco.valor_entregador,
        ]
      );

      const oferta = await criarProximaOferta(transacao, {
        id: insercao.insertId,
        status: "procurando_entregador",
        entregador_id: null,
        coleta_latitude: estabelecimento.latitude,
        coleta_longitude: estabelecimento.longitude,
      });
      return { id: insercao.insertId, oferta };
    });

    return res.status(201).json({
      mensagem: resultado.oferta
        ? "Entrega criada e enviada ao entregador disponível mais próximo."
        : "Entrega criada. Não há entregadores disponíveis no raio de busca.",
      entrega: {
        id: resultado.id,
        estabelecimento_id: estabelecimento.id,
        cliente_nome: clienteNome,
        cliente_telefone: clienteTelefone,
        endereco_coleta: estabelecimento.endereco,
        coleta_latitude: estabelecimento.latitude,
        coleta_longitude: estabelecimento.longitude,
        endereco_entrega: enderecoEntrega,
        entrega_latitude: destino.latitude,
        entrega_longitude: destino.longitude,
        distancia_km: null,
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

    return res.json({ entregas });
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
    return res.json({
      entrega: {
        ...entregaPublica,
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
