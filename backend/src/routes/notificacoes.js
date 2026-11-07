const express = require("express");
const authMiddleware = require("../middlewares/authMiddleware");
const autorizarTipo = require("../middlewares/autorizarTipo");
const {
  configuracaoVapid,
  removerInscricao,
  salvarInscricao,
} = require("../services/notificacoesPush");

const router = express.Router();
const acessoEntregador = [authMiddleware, autorizarTipo("entregador")];

router.get("/config", ...acessoEntregador, (req, res) => {
  const configuracao = configuracaoVapid();
  return res.json({
    configurado: Boolean(configuracao),
    chavePublica: configuracao ? configuracao.publicKey : null,
  });
});

router.post("/inscricao", ...acessoEntregador, async (req, res) => {
  if (!configuracaoVapid()) {
    return res.status(503).json({
      mensagem: "Notificações ainda não foram configuradas no servidor.",
    });
  }
  try {
    await salvarInscricao(Number(req.usuario.id), req.body);
    return res.status(201).json({ mensagem: "Notificações ativadas neste dispositivo." });
  } catch (erro) {
    if (erro instanceof TypeError || erro.message.includes("inválid")) {
      return res.status(400).json({ mensagem: erro.message });
    }
    console.error("Erro ao salvar inscrição push:", erro);
    return res.status(500).json({
      mensagem: "Não foi possível ativar as notificações.",
    });
  }
});

router.delete("/inscricao", ...acessoEntregador, async (req, res) => {
  try {
    await removerInscricao(Number(req.usuario.id), req.body && req.body.endpoint);
    return res.json({ mensagem: "Notificações desativadas neste dispositivo." });
  } catch (erro) {
    if (erro.message.includes("inválid")) {
      return res.status(400).json({ mensagem: erro.message });
    }
    console.error("Erro ao remover inscrição push:", erro);
    return res.status(500).json({
      mensagem: "Não foi possível desativar as notificações.",
    });
  }
});

module.exports = router;
