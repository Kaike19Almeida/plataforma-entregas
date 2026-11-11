const express = require("express");
const conexao = require("../database");
const authMiddleware = require("../middlewares/authMiddleware");
const autorizarTipo = require("../middlewares/autorizarTipo");
const { comTransacao } = require("../services/ofertasEntrega");
const { validarConversa, validarMensagem } = require("../utils/suporte");

const router = express.Router();
const acesso = [authMiddleware, autorizarTipo("estabelecimento", "entregador", "admin")];

async function obterConversa(conversaId, usuario) {
  const [conversas] = await conexao.query(
    `SELECT id, usuario_id, entrega_id, status
     FROM conversas_suporte WHERE id = ?`,
    [conversaId]
  );
  if (!conversas.length) {
    return null;
  }
  const conversa = conversas[0];
  if (usuario.tipo !== "admin" && Number(conversa.usuario_id) !== Number(usuario.id)) {
    return null;
  }
  return conversa;
}

router.get("/", ...acesso, async (req, res) => {
  try {
    const filtro = req.usuario.tipo === "admin" ? "" : "WHERE c.usuario_id = ?";
    const parametros = req.usuario.tipo === "admin" ? [] : [Number(req.usuario.id)];
    const [conversas] = await conexao.query(
      `SELECT c.id, c.usuario_id, c.entrega_id, c.assunto, c.status,
              c.criada_em, c.atualizada_em, u.nome AS solicitante_nome,
              d.status AS entrega_status,
              (SELECT m.mensagem FROM mensagens_suporte m
               WHERE m.conversa_id = c.id ORDER BY m.criada_em DESC, m.id DESC
               LIMIT 1) AS ultima_mensagem
       FROM conversas_suporte c
       INNER JOIN usuarios u ON u.id = c.usuario_id
       LEFT JOIN entregas d ON d.id = c.entrega_id
       ${filtro}
       ORDER BY c.atualizada_em DESC, c.id DESC
       LIMIT 100`,
      parametros
    );
    return res.json({ conversas });
  } catch (erro) {
    console.error("Erro ao consultar conversas de suporte:", erro);
    return res.status(500).json({ mensagem: "Erro interno ao consultar o suporte." });
  }
});

router.post("/", ...acesso, async (req, res) => {
  if (req.usuario.tipo === "admin") {
    return res.status(403).json({
      mensagem: "A administração deve responder a uma conversa existente.",
    });
  }
  const dados = validarConversa(req.body && req.body.assunto, req.body && req.body.mensagem);
  const entregaIdValor = req.body && req.body.entrega_id;
  const entregaId = entregaIdValor === null || entregaIdValor === undefined || entregaIdValor === ""
    ? null
    : Number(entregaIdValor);
  if (dados.erro) {
    return res.status(400).json({ mensagem: dados.erro });
  }
  if (entregaId !== null && (!Number.isSafeInteger(entregaId) || entregaId <= 0)) {
    return res.status(400).json({ mensagem: "Selecione uma corrida válida ou deixe o campo vazio." });
  }

  try {
    if (entregaId !== null) {
      let filtroTipo;
      if (req.usuario.tipo === "estabelecimento") {
        filtroTipo = "e.usuario_id = ?";
      } else {
        filtroTipo = "r.usuario_id = ?";
      }
      const [entregas] = await conexao.query(
        `SELECT d.id FROM entregas d
         INNER JOIN estabelecimentos e ON e.id = d.estabelecimento_id
         LEFT JOIN entregadores r ON r.id = d.entregador_id
         WHERE d.id = ? AND ${filtroTipo}`,
        [entregaId, Number(req.usuario.id)]
      );
      if (!entregas.length) {
        return res.status(404).json({ mensagem: "Corrida não encontrada ou sem acesso." });
      }
    }

    const conversaId = await comTransacao(async (transacao) => {
      const [insercao] = await transacao.query(
        `INSERT INTO conversas_suporte (usuario_id, entrega_id, assunto)
         VALUES (?, ?, ?)`,
        [Number(req.usuario.id), entregaId, dados.assunto]
      );
      await transacao.query(
        `INSERT INTO mensagens_suporte (conversa_id, remetente_usuario_id, mensagem)
         VALUES (?, ?, ?)`,
        [insercao.insertId, Number(req.usuario.id), dados.mensagem]
      );
      return insercao.insertId;
    });
    return res.status(201).json({
      mensagem: "Conversa enviada ao suporte.",
      conversa_id: conversaId,
    });
  } catch (erro) {
    console.error("Erro ao abrir conversa de suporte:", erro);
    return res.status(500).json({ mensagem: "Erro interno ao abrir a conversa." });
  }
});

router.get("/:id/mensagens", ...acesso, async (req, res) => {
  const conversaId = Number(req.params.id);
  if (!Number.isSafeInteger(conversaId) || conversaId <= 0) {
    return res.status(400).json({ mensagem: "Identificador de conversa inválido." });
  }
  try {
    const conversa = await obterConversa(conversaId, req.usuario);
    if (!conversa) {
      return res.status(404).json({ mensagem: "Conversa não encontrada." });
    }
    const [mensagens] = await conexao.query(
      `SELECT m.id, m.remetente_usuario_id, m.mensagem, m.criada_em,
              u.nome AS remetente_nome, u.tipo AS remetente_tipo
       FROM mensagens_suporte m
       LEFT JOIN usuarios u ON u.id = m.remetente_usuario_id
       WHERE m.conversa_id = ?
       ORDER BY m.criada_em, m.id`,
      [conversaId]
    );
    return res.json({ conversa, mensagens });
  } catch (erro) {
    console.error("Erro ao consultar mensagens de suporte:", erro);
    return res.status(500).json({ mensagem: "Erro interno ao consultar as mensagens." });
  }
});

router.post("/:id/mensagens", ...acesso, async (req, res) => {
  const conversaId = Number(req.params.id);
  const dados = validarMensagem(req.body && req.body.mensagem);
  if (!Number.isSafeInteger(conversaId) || conversaId <= 0) {
    return res.status(400).json({ mensagem: "Identificador de conversa inválido." });
  }
  if (dados.erro) {
    return res.status(400).json({ mensagem: dados.erro });
  }
  try {
    const resultado = await comTransacao(async (transacao) => {
      const [conversas] = await transacao.query(
        `SELECT id, usuario_id, status FROM conversas_suporte
         WHERE id = ? FOR UPDATE`,
        [conversaId]
      );
      if (!conversas.length ||
        (req.usuario.tipo !== "admin" &&
          Number(conversas[0].usuario_id) !== Number(req.usuario.id))) {
        return { erro: "nao_encontrada" };
      }
      const conversa = conversas[0];
      if (conversa.status === "encerrada" && req.usuario.tipo !== "admin") {
        return { erro: "encerrada" };
      }
      await transacao.query(
        `INSERT INTO mensagens_suporte (conversa_id, remetente_usuario_id, mensagem)
         VALUES (?, ?, ?)`,
        [conversaId, Number(req.usuario.id), dados.mensagem]
      );
      await transacao.query(
        `UPDATE conversas_suporte
         SET status = ?, atualizada_em = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [req.usuario.tipo === "admin" ? "respondida" : "aberta", conversaId]
      );
      return { sucesso: true };
    });
    if (resultado.erro === "nao_encontrada") {
      return res.status(404).json({ mensagem: "Conversa não encontrada." });
    }
    if (resultado.erro === "encerrada") {
      return res.status(409).json({ mensagem: "Esta conversa foi encerrada pela administração." });
    }
    return res.status(201).json({ mensagem: "Mensagem enviada." });
  } catch (erro) {
    console.error("Erro ao enviar mensagem ao suporte:", erro);
    return res.status(500).json({ mensagem: "Erro interno ao enviar a mensagem." });
  }
});

router.patch("/:id/status", ...acesso, async (req, res) => {
  if (req.usuario.tipo !== "admin") {
    return res.status(403).json({ mensagem: "Somente a administração pode encerrar conversas." });
  }
  const conversaId = Number(req.params.id);
  if (!Number.isSafeInteger(conversaId) || conversaId <= 0) {
    return res.status(400).json({ mensagem: "Identificador de conversa inválido." });
  }
  if (!req.body || req.body.status !== "encerrada") {
    return res.status(400).json({ mensagem: "O status permitido nesta ação é encerrada." });
  }
  try {
    const [resultado] = await conexao.query(
      "UPDATE conversas_suporte SET status = 'encerrada' WHERE id = ?",
      [conversaId]
    );
    if (!resultado.affectedRows) {
      return res.status(404).json({ mensagem: "Conversa não encontrada." });
    }
    return res.json({ mensagem: "Conversa encerrada." });
  } catch (erro) {
    console.error("Erro ao encerrar conversa de suporte:", erro);
    return res.status(500).json({ mensagem: "Erro interno ao encerrar a conversa." });
  }
});

module.exports = router;
