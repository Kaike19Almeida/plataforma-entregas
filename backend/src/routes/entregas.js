const express = require("express");
const conexao = require("../database");
const authMiddleware = require("../middlewares/authMiddleware");
const autorizarTipo = require("../middlewares/autorizarTipo");
const { normalizarParadas } = require("../utils/paradas");
const { validarOcorrencia, validarResolucao } = require("../utils/ocorrencias");
const { calcularRotaEntrega, ErroRota } = require("../services/rotas");
const { criarTokenCotacao, validarTokenCotacao } = require("../services/cotacaoEntrega");
const {
  gerarCodigoEntrega,
  hashCodigoEntrega,
  codigoEntregaValido,
} = require("../utils/codigoEntrega");
const { calcularPreco } = require("../services/precos");
const {
  comTransacao,
  criarOfertas,
  garantirProximaOferta,
  notificarOfertas,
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

async function anexarHistorico(entregas) {
  if (!entregas.length) {
    return entregas;
  }
  const ids = entregas.map((entrega) => entrega.id ?? entrega.entrega_id);
  const [eventos] = await conexao.query(
    `SELECT id, entrega_id, evento, descricao, criado_em
     FROM historico_entregas
     WHERE entrega_id IN (?)
     ORDER BY criado_em, id`,
    [ids]
  );
  const porEntrega = new Map();
  for (const evento of eventos) {
    if (!porEntrega.has(evento.entrega_id)) {
      porEntrega.set(evento.entrega_id, []);
    }
    porEntrega.get(evento.entrega_id).push(evento);
  }
  return entregas.map((entrega) => ({
    ...entrega,
    historico: porEntrega.get(entrega.id ?? entrega.entrega_id) || [],
  }));
}

async function registrarHistorico(transacao, entregaId, usuarioId, evento, descricao) {
  await transacao.query(
    `INSERT INTO historico_entregas
      (entrega_id, usuario_id, evento, descricao)
     VALUES (?, ?, ?, ?)`,
    [entregaId, usuarioId || null, evento, descricao]
  );
}

async function obterEntregadorId(usuarioId) {
  const [entregadores] = await conexao.query(
    "SELECT id FROM entregadores WHERE usuario_id = ?",
    [usuarioId]
  );
  return entregadores.length ? entregadores[0].id : null;
}

router.post("/orcamento", ...acesso, async (req, res) => {
  if (req.usuario.tipo !== "estabelecimento") {
    return res.status(403).json({
      mensagem: "Somente estabelecimentos podem calcular o valor da corrida.",
    });
  }
  const destinos = normalizarParadas(req.body && req.body.paradas);
  if (destinos.erro) {
    return res.status(400).json({ mensagem: destinos.erro });
  }

  try {
    const [estabelecimentos] = await conexao.query(
      `SELECT id, latitude, longitude
       FROM estabelecimentos WHERE usuario_id = ?`,
      [Number(req.usuario.id)]
    );
    if (!estabelecimentos.length) {
      return res.status(409).json({
        mensagem: "Cadastre o perfil do estabelecimento antes de calcular a corrida.",
      });
    }
    const estabelecimento = estabelecimentos[0];
    if (estabelecimento.latitude === null || estabelecimento.longitude === null) {
      return res.status(409).json({
        mensagem: "Cadastre a localização do estabelecimento antes de calcular a corrida.",
      });
    }
    const coleta = {
      latitude: Number(estabelecimento.latitude),
      longitude: Number(estabelecimento.longitude),
    };
    const rota = await calcularRotaEntrega(
      coleta,
      destinos.paradas.map((parada) => parada.endereco)
    );
    const preco = calcularPreco(rota.distanciaKm, destinos.paradas.length);
    if (!preco) {
      return res.status(400).json({
        mensagem: "A tarifa está definida somente para trajetos de até 25 km em São Carlos.",
      });
    }
    const token = criarTokenCotacao({
      usuarioId: req.usuario.id,
      estabelecimentoId: estabelecimento.id,
      coleta,
      paradas: destinos.paradas,
      destinos: rota.destinos,
      distanciaKm: rota.distanciaKm,
      preco,
    });
    return res.json({
      cotacao_token: token,
      distancia_km: rota.distanciaKm,
      quantidade_paradas: destinos.paradas.length,
      enderecos_aproximados: rota.enderecosAproximados,
      ...preco,
      validade_minutos: 10,
    });
  } catch (erro) {
    if (erro instanceof ErroRota) {
      return res.status(erro.status).json({ mensagem: erro.message });
    }
    console.error("Erro ao calcular orçamento da entrega:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao calcular o orçamento da entrega.",
    });
  }
});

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
  const cotacaoToken = texto(corpo.cotacao_token, 4096, true);

  if (destinos.erro) {
    return res.status(400).json({
      mensagem: destinos.erro,
    });
  }
  if (!cotacaoToken) {
    return res.status(400).json({
      mensagem: "Calcule o orçamento antes de criar a corrida.",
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
    const enderecoColetaFinal = estabelecimento.endereco;
    if (
      estabelecimento.latitude === null ||
      estabelecimento.longitude === null
    ) {
      return res.status(409).json({
        mensagem: "Cadastre a localização do estabelecimento antes de criar entregas.",
      });
    }

    const coleta = {
      latitude: Number(estabelecimento.latitude),
      longitude: Number(estabelecimento.longitude),
    };
    const validacaoCotacao = validarTokenCotacao(cotacaoToken, {
      usuarioId: req.usuario.id,
      estabelecimentoId: estabelecimento.id,
      coleta,
      paradas: destinos.paradas,
    });
    if (validacaoCotacao.erro) {
      return res.status(400).json({ mensagem: validacaoCotacao.erro });
    }
    const cotacao = validacaoCotacao.cotacao;
    const preco = cotacao.preco;
    const destino = cotacao.destinos[0];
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
          cotacao.distanciaKm,
          preco.valor_total,
          preco.valor_entregador,
        ]
      );
      const codigosConfirmacao = [];
      for (const [indice, parada] of destinos.paradas.entries()) {
        const codigo = gerarCodigoEntrega();
        const [insercaoParada] = await transacao.query(
          `INSERT INTO entregas_paradas
            (entrega_id, ordem, cliente_nome, cliente_telefone, endereco,
             codigo_entrega_hash)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            insercao.insertId,
            indice + 1,
            parada.cliente_nome,
            parada.cliente_telefone,
            parada.endereco,
            hashCodigoEntrega(codigo),
          ]
        );
        codigosConfirmacao.push({
          parada_id: insercaoParada.insertId,
          ordem: indice + 1,
          cliente_nome: parada.cliente_nome,
          codigo,
        });
      }

      const ofertas = await criarOfertas(transacao, {
        id: insercao.insertId,
        status: "procurando_entregador",
        entregador_id: null,
        coleta_latitude: estabelecimento.latitude,
        coleta_longitude: estabelecimento.longitude,
      });
      await registrarHistorico(
        transacao,
        insercao.insertId,
        Number(req.usuario.id),
        "corrida_criada",
        "Corrida criada pelo estabelecimento."
      );
      return { id: insercao.insertId, ofertas, codigosConfirmacao };
    });

    await notificarOfertas(resultado.ofertas, resultado.id);
    return res.status(201).json({
      mensagem: resultado.ofertas.length
        ? `Entrega criada e enviada a ${resultado.ofertas.length} entregador(es) disponível(is).`
        : "Entrega criada. Não há entregadores disponíveis na região neste momento.",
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
        distancia_km: cotacao.distanciaKm,
        paradas: destinos.paradas.map((parada, indice) => ({
          ...parada,
          ordem: indice + 1,
          status: "pendente",
        })),
        ...preco,
        status: "procurando_entregador",
        oferta_enviada: resultado.ofertas.length > 0,
        ofertas_enviadas: resultado.ofertas.length,
        codigos_confirmacao: resultado.codigosConfirmacao,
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
              d.valor_total, d.valor_entregador,
              d.pagamento_entregador_status, d.pagamento_entregador_metodo,
              d.pagamento_entregador_pago_em, d.status, d.criado_em,
              d.atualizado_em, d.concluida_em,
              e.nome_fantasia, ue.telefone AS estabelecimento_telefone,
              ur.nome AS entregador_nome, ur.telefone AS entregador_telefone
       FROM entregas d
       INNER JOIN estabelecimentos e ON e.id = d.estabelecimento_id
       INNER JOIN usuarios ue ON ue.id = e.usuario_id
       LEFT JOIN entregadores r ON r.id = d.entregador_id
       LEFT JOIN usuarios ur ON ur.id = r.usuario_id
       ${filtro}
       ORDER BY d.criado_em DESC
       LIMIT 100`,
      valores
    );

    const comParadas = await anexarParadas(entregas);
    return res.json({ entregas: await anexarHistorico(comParadas) });
  } catch (erro) {
    console.error("Erro ao listar entregas:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao listar entregas.",
    });
  }
});

router.get("/financeiro/resumo", ...acesso, async (req, res) => {
  try {
    let filtro = "";
    const valores = [];
    if (req.usuario.tipo === "estabelecimento") {
      const [perfis] = await conexao.query(
        "SELECT id FROM estabelecimentos WHERE usuario_id = ?",
        [Number(req.usuario.id)]
      );
      if (!perfis.length) {
        return res.status(404).json({ mensagem: "Perfil do estabelecimento não encontrado." });
      }
      filtro = "AND d.estabelecimento_id = ?";
      valores.push(perfis[0].id);
    } else if (req.usuario.tipo === "entregador") {
      const entregadorId = await obterEntregadorId(Number(req.usuario.id));
      if (!entregadorId) {
        return res.status(404).json({ mensagem: "Perfil do entregador não encontrado." });
      }
      filtro = "AND d.entregador_id = ?";
      valores.push(entregadorId);
    }

    const [totais] = await conexao.query(
      `SELECT COUNT(*) AS corridas_concluidas,
              COALESCE(SUM(d.valor_total), 0) AS valor_total_cobrado,
              COALESCE(SUM(d.valor_entregador), 0) AS valor_previsto,
              COALESCE(SUM(d.valor_total - d.valor_entregador), 0)
                AS valor_estabelecimento,
              COALESCE(SUM(
                CASE WHEN d.pagamento_entregador_status = 'pago'
                THEN d.valor_entregador ELSE 0 END
              ), 0) AS valor_pago,
              COALESCE(SUM(
                CASE WHEN d.pagamento_entregador_status = 'pendente'
                THEN d.valor_entregador ELSE 0 END
              ), 0) AS valor_pendente
       FROM entregas d
       WHERE d.status = 'entregue' ${filtro}`,
      valores
    );
    const [registros] = await conexao.query(
      `SELECT d.id, d.valor_total, d.valor_entregador,
              (d.valor_total - d.valor_entregador) AS valor_estabelecimento,
              d.pagamento_entregador_status,
              d.pagamento_entregador_metodo, d.pagamento_entregador_pago_em,
              d.concluida_em, e.nome_fantasia
       FROM entregas d
       INNER JOIN estabelecimentos e ON e.id = d.estabelecimento_id
       WHERE d.status = 'entregue' ${filtro}
       ORDER BY d.atualizado_em DESC
       LIMIT 100`,
      valores
    );
    return res.json({
      resumo: totais[0],
      registros,
      aviso: "Valores registrados no sistema; confirme o pagamento diretamente com a outra parte.",
    });
  } catch (erro) {
    console.error("Erro ao consultar histórico financeiro:", erro);
    return res.status(500).json({ mensagem: "Erro interno ao consultar o histórico financeiro." });
  }
});

router.get("/ocorrencias", ...acesso, async (req, res) => {
  try {
    let filtro = "";
    const valores = [];
    if (req.usuario.tipo !== "admin") {
      filtro = "WHERE o.autor_usuario_id = ?";
      valores.push(Number(req.usuario.id));
    }
    const [ocorrencias] = await conexao.query(
      `SELECT o.id, o.entrega_id, o.autor_usuario_id, o.tipo, o.descricao,
              o.status, o.resolucao, o.criada_em, o.atualizada_em, o.resolvida_em,
              autor.nome AS autor_nome, e.nome_fantasia
       FROM ocorrencias_entrega o
       INNER JOIN entregas d ON d.id = o.entrega_id
       INNER JOIN estabelecimentos e ON e.id = d.estabelecimento_id
       LEFT JOIN usuarios autor ON autor.id = o.autor_usuario_id
       ${filtro}
       ORDER BY o.criada_em DESC
       LIMIT 100`,
      valores
    );
    return res.json({ ocorrencias });
  } catch (erro) {
    console.error("Erro ao consultar ocorrências:", erro);
    return res.status(500).json({ mensagem: "Erro interno ao consultar ocorrências." });
  }
});

router.post("/ocorrencias", ...acesso, async (req, res) => {
  const entregaId = Number(req.body && req.body.entrega_id);
  const dados = validarOcorrencia(req.body && req.body.tipo, req.body && req.body.descricao);
  if (!Number.isSafeInteger(entregaId) || entregaId <= 0) {
    return res.status(400).json({ mensagem: "Selecione uma entrega válida." });
  }
  if (dados.erro) {
    return res.status(400).json({ mensagem: dados.erro });
  }

  try {
    const resultado = await comTransacao(async (transacao) => {
      let filtroUsuario = "";
      const parametros = [entregaId];
      if (req.usuario.tipo === "estabelecimento") {
        filtroUsuario = "AND e.usuario_id = ?";
        parametros.push(Number(req.usuario.id));
      } else if (req.usuario.tipo === "entregador") {
        filtroUsuario = "AND r.usuario_id = ?";
        parametros.push(Number(req.usuario.id));
      }
      const [entregas] = await transacao.query(
        `SELECT d.id FROM entregas d
         INNER JOIN estabelecimentos e ON e.id = d.estabelecimento_id
         LEFT JOIN entregadores r ON r.id = d.entregador_id
         WHERE d.id = ? ${filtroUsuario}
         FOR UPDATE`,
        parametros
      );
      if (!entregas.length) {
        return { erro: "sem_permissao" };
      }
      const [insercao] = await transacao.query(
        `INSERT INTO ocorrencias_entrega
          (entrega_id, autor_usuario_id, tipo, descricao)
         VALUES (?, ?, ?, ?)`,
        [entregaId, Number(req.usuario.id), dados.tipo, dados.descricao]
      );
      await registrarHistorico(
        transacao,
        entregaId,
        Number(req.usuario.id),
        "problema_reportado",
        `Problema reportado: ${dados.tipo.replace(/_/g, " ")}.`
      );
      return { id: insercao.insertId };
    });
    if (resultado.erro === "sem_permissao") {
      return res.status(404).json({ mensagem: "Entrega não encontrada ou sem acesso." });
    }
    return res.status(201).json({
      mensagem: "Problema enviado para análise administrativa.",
      ocorrencia_id: resultado.id,
    });
  } catch (erro) {
    console.error("Erro ao registrar ocorrência:", erro);
    return res.status(500).json({ mensagem: "Erro interno ao registrar o problema." });
  }
});

router.patch("/ocorrencias/:ocorrenciaId", ...acesso, async (req, res) => {
  if (req.usuario.tipo !== "admin") {
    return res.status(403).json({ mensagem: "Somente a administração pode atualizar ocorrências." });
  }
  const ocorrenciaId = Number(req.params.ocorrenciaId);
  const dados = validarResolucao(req.body && req.body.status, req.body && req.body.resolucao);
  if (!Number.isSafeInteger(ocorrenciaId) || ocorrenciaId <= 0) {
    return res.status(400).json({ mensagem: "Identificador de ocorrência inválido." });
  }
  if (dados.erro) {
    return res.status(400).json({ mensagem: dados.erro });
  }

  try {
    const resultado = await comTransacao(async (transacao) => {
      const [ocorrencias] = await transacao.query(
        "SELECT id, entrega_id FROM ocorrencias_entrega WHERE id = ? FOR UPDATE",
        [ocorrenciaId]
      );
      if (!ocorrencias.length) {
        return { erro: "nao_encontrada" };
      }
      const ocorrencia = ocorrencias[0];
      await transacao.query(
        `UPDATE ocorrencias_entrega
         SET status = ?, resolucao = ?, responsavel_admin_id = ?,
             resolvida_em = ?
         WHERE id = ?`,
        [
          dados.status,
          dados.resolucao,
          Number(req.usuario.id),
          dados.status === "resolvida" ? new Date() : null,
          ocorrenciaId,
        ]
      );
      await registrarHistorico(
        transacao,
        ocorrencia.entrega_id,
        Number(req.usuario.id),
        "ocorrencia_atualizada",
        dados.status === "resolvida"
          ? "A administração marcou um problema como resolvido."
          : "A administração está analisando um problema."
      );
      return { status: dados.status };
    });
    if (resultado.erro === "nao_encontrada") {
      return res.status(404).json({ mensagem: "Ocorrência não encontrada." });
    }
    return res.json({ mensagem: "Ocorrência atualizada.", status: resultado.status });
  } catch (erro) {
    console.error("Erro ao atualizar ocorrência:", erro);
    return res.status(500).json({ mensagem: "Erro interno ao atualizar ocorrência." });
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
    const [entregaComParadas] = await anexarHistorico(await anexarParadas([entregaPublica]));
    return res.json({
      entrega: {
        ...entregaComParadas,
        valor_estabelecimento: Number(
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
      const ofertas = await garantirProximaOferta(transacao, entregaId);
      return { ofertas };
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
    await notificarOfertas(resultado.ofertas, entregaId);
    return res.json({
      mensagem: resultado.ofertas.length
        ? `Oferta enviada a ${resultado.ofertas.length} entregador(es) disponível(is).`
        : "Nenhuma nova oferta foi enviada; confira se ainda há ofertas válidas ou entregadores disponíveis.",
      ofertas_enviadas: resultado.ofertas.length,
    });
  } catch (erro) {
    console.error("Erro ao buscar entregador:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao buscar entregador.",
    });
  }
});

router.patch("/:id/pagamento", ...acesso, async (req, res) => {
  if (req.usuario.tipo !== "estabelecimento" && req.usuario.tipo !== "admin") {
    return res.status(403).json({
      mensagem: "Somente o estabelecimento ou um administrador pode registrar o repasse.",
    });
  }
  const entregaId = Number(req.params.id);
  const { status, metodo } = req.body || {};
  if (!Number.isSafeInteger(entregaId) || entregaId <= 0) {
    return res.status(400).json({ mensagem: "Identificador de entrega inválido." });
  }
  if (
    !["pago", "pendente"].includes(status) ||
    (status === "pago" && !["pix", "dinheiro"].includes(metodo)) ||
    (status === "pendente" && metodo !== undefined && metodo !== null)
  ) {
    return res.status(400).json({
      mensagem: "Informe um status válido e, ao registrar como pago, escolha Pix ou dinheiro.",
    });
  }

  try {
    const resultado = await comTransacao(async (transacao) => {
      const [entregas] = await transacao.query(
        `SELECT d.status, d.pagamento_entregador_status,
                d.pagamento_entregador_metodo,
                e.usuario_id AS usuario_estabelecimento_id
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
        Number(entrega.usuario_estabelecimento_id) !== Number(req.usuario.id)
      ) {
        return { erro: "sem_permissao" };
      }
      if (status === "pago" && entrega.status !== "entregue") {
        return { erro: "entrega_nao_concluida" };
      }

      await transacao.query(
        `UPDATE entregas
         SET pagamento_entregador_status = ?,
             pagamento_entregador_metodo = ?,
             pagamento_entregador_pago_em = ?
         WHERE id = ?`,
        [
          status,
          status === "pago" ? metodo : null,
          status === "pago" ? new Date() : null,
          entregaId,
        ]
      );
      if (
        entrega.pagamento_entregador_status !== status ||
        entrega.pagamento_entregador_metodo !== (status === "pago" ? metodo : null)
      ) {
        await registrarHistorico(
          transacao,
          entregaId,
          Number(req.usuario.id),
          "repasse_atualizado",
          status === "pago"
            ? `Estabelecimento registrou repasse via ${metodo}.`
            : "Estabelecimento marcou o repasse como pendente."
        );
      }
      return { status, metodo: status === "pago" ? metodo : null };
    });

    if (resultado.erro === "nao_encontrada") {
      return res.status(404).json({ mensagem: "Entrega não encontrada." });
    }
    if (resultado.erro === "sem_permissao") {
      return res.status(403).json({ mensagem: "Você não tem acesso a esta entrega." });
    }
    if (resultado.erro === "entrega_nao_concluida") {
      return res.status(409).json({
        mensagem: "O repasse só pode ser registrado depois que a entrega for concluída.",
      });
    }
    return res.json({
      mensagem: "Registro do repasse atualizado.",
      pagamento_entregador_status: resultado.status,
      pagamento_entregador_metodo: resultado.metodo,
    });
  } catch (erro) {
    console.error("Erro ao registrar repasse ao entregador:", erro);
    return res.status(500).json({ mensagem: "Erro interno ao registrar o repasse." });
  }
});

router.post("/:id/paradas/:paradaId/codigo", ...acesso, async (req, res) => {
  if (req.usuario.tipo !== "estabelecimento" && req.usuario.tipo !== "admin") {
    return res.status(403).json({
      mensagem: "Somente o estabelecimento pode gerar um código para o cliente.",
    });
  }
  const entregaId = Number(req.params.id);
  const paradaId = Number(req.params.paradaId);
  if (
    !Number.isSafeInteger(entregaId) || entregaId <= 0 ||
    !Number.isSafeInteger(paradaId) || paradaId <= 0
  ) {
    return res.status(400).json({ mensagem: "Identificador de entrega ou parada inválido." });
  }

  try {
    const resultado = await comTransacao(async (transacao) => {
      const [paradas] = await transacao.query(
        `SELECT p.status, e.usuario_id AS usuario_estabelecimento_id
         FROM entregas_paradas p
         INNER JOIN entregas d ON d.id = p.entrega_id
         INNER JOIN estabelecimentos e ON e.id = d.estabelecimento_id
         WHERE d.id = ? AND p.id = ? FOR UPDATE`,
        [entregaId, paradaId]
      );
      if (!paradas.length) {
        return { erro: "nao_encontrada" };
      }
      const parada = paradas[0];
      if (
        req.usuario.tipo === "estabelecimento" &&
        Number(parada.usuario_estabelecimento_id) !== Number(req.usuario.id)
      ) {
        return { erro: "sem_permissao" };
      }
      if (parada.status !== "pendente") {
        return { erro: "parada_concluida" };
      }

      const codigo = gerarCodigoEntrega();
      await transacao.query(
        `UPDATE entregas_paradas
         SET codigo_entrega_hash = ?, codigo_entrega_falhas = 0,
             codigo_entrega_bloqueado = 0
         WHERE id = ? AND entrega_id = ?`,
        [hashCodigoEntrega(codigo), paradaId, entregaId]
      );
      return { codigo };
    });

    if (resultado.erro === "nao_encontrada") {
      return res.status(404).json({ mensagem: "Entrega ou destino não encontrado." });
    }
    if (resultado.erro === "sem_permissao") {
      return res.status(403).json({ mensagem: "Você não tem acesso a esta entrega." });
    }
    if (resultado.erro === "parada_concluida") {
      return res.status(409).json({ mensagem: "O destino já foi concluído." });
    }
    return res.json({
      mensagem: "Código gerado. Compartilhe-o diretamente com o cliente.",
      codigo: resultado.codigo,
    });
  } catch (erro) {
    console.error("Erro ao gerar código de entrega:", erro);
    return res.status(500).json({ mensagem: "Erro interno ao gerar o código." });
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
  if (
    typeof req.body.codigo !== "string" ||
    !/^\d{6}$/.test(req.body.codigo)
  ) {
    return res.status(400).json({ mensagem: "Informe o código de seis dígitos fornecido pelo cliente." });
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
        `SELECT id, ordem, status, codigo_entrega_hash,
                codigo_entrega_falhas, codigo_entrega_bloqueado
         FROM entregas_paradas
         WHERE entrega_id = ? ORDER BY ordem FOR UPDATE`,
        [entregaId]
      );
      const primeiraPendente = paradas.find((parada) => parada.status === "pendente");
      if (!primeiraPendente || Number(primeiraPendente.id) !== paradaId) {
        return { erro: "ordem_invalida" };
      }
      if (!primeiraPendente.codigo_entrega_hash) {
        return { erro: "codigo_nao_configurado" };
      }
      if (Number(primeiraPendente.codigo_entrega_bloqueado)) {
        return { erro: "codigo_bloqueado" };
      }
      if (!codigoEntregaValido(req.body.codigo, primeiraPendente.codigo_entrega_hash)) {
        const tentativas = Number(primeiraPendente.codigo_entrega_falhas) + 1;
        await transacao.query(
          `UPDATE entregas_paradas
           SET codigo_entrega_falhas = ?,
               codigo_entrega_bloqueado = ?
           WHERE id = ? AND entrega_id = ?`,
          [tentativas, tentativas >= 5 ? 1 : 0, paradaId, entregaId]
        );
        return {
          erro: tentativas >= 5 ? "codigo_bloqueado" : "codigo_invalido",
        };
      }

      await transacao.query(
        `UPDATE entregas_paradas
         SET status = 'entregue', entregue_em = NOW(),
             codigo_entrega_hash = NULL, codigo_entrega_falhas = 0
         WHERE id = ? AND entrega_id = ?`,
        [paradaId, entregaId]
      );
      await registrarHistorico(
        transacao,
        entregaId,
        Number(req.usuario.id),
        "destino_entregue",
        `Destino ${primeiraPendente.ordem} confirmado pelo código do cliente.`
      );
      const restam = paradas.filter(
        (parada) => parada.status === "pendente" && Number(parada.id) !== paradaId
      ).length;
      if (!restam) {
        await transacao.query(
          "UPDATE entregas SET status = 'entregue', concluida_em = NOW() WHERE id = ?",
          [entregaId]
        );
        await registrarHistorico(
          transacao,
          entregaId,
          Number(req.usuario.id),
          "corrida_concluida",
          "Todos os destinos foram entregues."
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
    if (resultado.erro === "codigo_nao_configurado") {
      return res.status(409).json({
        mensagem: "O estabelecimento precisa gerar um código de confirmação para este destino.",
      });
    }
    if (resultado.erro === "codigo_invalido") {
      return res.status(400).json({ mensagem: "Código incorreto. Confira com o cliente." });
    }
    if (resultado.erro === "codigo_bloqueado") {
      return res.status(423).json({
        mensagem: "Código bloqueado após tentativas incorretas. Peça ao estabelecimento para gerar outro.",
      });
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
        await registrarHistorico(
          transacao,
          entregaId,
          Number(req.usuario.id),
          "corrida_cancelada",
          "Corrida cancelada antes de ser aceita."
        );
        return { status: "cancelada" };
      }

      const transicoesPermitidas =
        eEntregador && entrega.status === "em_andamento" && novoStatus === "coletada";
      if (!transicoesPermitidas) {
        return { erro: "transicao_invalida" };
      }

      await transacao.query("UPDATE entregas SET status = ? WHERE id = ?", [
        novoStatus,
        entregaId,
      ]);
      await registrarHistorico(
        transacao,
        entregaId,
        Number(req.usuario.id),
        "pedido_coletado",
        "Entregador confirmou a coleta."
      );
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
