const express = require("express");
const conexao = require("../database");
const authMiddleware = require("../middlewares/authMiddleware");
const autorizarTipo = require("../middlewares/autorizarTipo");
const { validarAlteracaoConta } = require("../utils/administracao");

const router = express.Router();
const acessoAdmin = [authMiddleware, autorizarTipo("admin")];

router.get("/resumo", ...acessoAdmin, async (req, res) => {
  try {
    const [contas, corridas, suporte] = await Promise.all([
      conexao.query(
        `SELECT
           SUM(CASE WHEN tipo = 'estabelecimento' THEN 1 ELSE 0 END) AS lojas,
           SUM(CASE WHEN tipo = 'estabelecimento' AND ativo = 1 THEN 1 ELSE 0 END) AS lojas_ativas,
           SUM(CASE WHEN tipo = 'estabelecimento' AND ativo = 0 THEN 1 ELSE 0 END) AS lojas_bloqueadas,
           SUM(CASE WHEN tipo = 'entregador' THEN 1 ELSE 0 END) AS motoboys,
           SUM(CASE WHEN tipo = 'entregador' AND ativo = 1 THEN 1 ELSE 0 END) AS motoboys_ativos,
           SUM(CASE WHEN tipo = 'entregador' AND ativo = 0 THEN 1 ELSE 0 END) AS motoboys_bloqueados
         FROM usuarios
         WHERE tipo IN ('estabelecimento', 'entregador')`
      ),
      conexao.query(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN status IN ('pendente', 'procurando_entregador', 'em_andamento', 'coletada') THEN 1 ELSE 0 END) AS em_andamento,
           SUM(CASE WHEN status = 'entregue' THEN 1 ELSE 0 END) AS concluidas,
           SUM(CASE WHEN status = 'cancelada' THEN 1 ELSE 0 END) AS canceladas
         FROM entregas`
      ),
      conexao.query(
        "SELECT COUNT(*) AS abertas FROM conversas_suporte WHERE status = 'aberta'"
      ),
    ]);

    return res.json({
      contas: contas[0][0],
      corridas: corridas[0][0],
      suporte: suporte[0][0],
    });
  } catch (erro) {
    console.error("Erro ao consultar resumo administrativo:", erro);
    return res.status(500).json({ mensagem: "Não foi possível carregar o resumo administrativo." });
  }
});

router.get("/usuarios", ...acessoAdmin, async (req, res) => {
  const tipo = typeof req.query.tipo === "string" ? req.query.tipo : "todos";
  const status = typeof req.query.status === "string" ? req.query.status : "todos";
  const busca = typeof req.query.busca === "string" ? req.query.busca.trim() : "";
  if (!["todos", "estabelecimento", "entregador"].includes(tipo)) {
    return res.status(400).json({ mensagem: "Filtro de tipo de conta inválido." });
  }
  if (!["todos", "ativos", "bloqueados"].includes(status)) {
    return res.status(400).json({ mensagem: "Filtro de situação da conta inválido." });
  }
  if (busca.length > 150) {
    return res.status(400).json({ mensagem: "A busca deve ter até 150 caracteres." });
  }

  const filtros = ["u.tipo IN ('estabelecimento', 'entregador')"];
  const valores = [];
  if (tipo !== "todos") {
    filtros.push("u.tipo = ?");
    valores.push(tipo);
  }
  if (status === "ativos") {
    filtros.push("u.ativo = 1");
  } else if (status === "bloqueados") {
    filtros.push("u.ativo = 0");
  }
  if (busca) {
    filtros.push(`(
      u.nome LIKE ? OR u.email LIKE ? OR u.telefone LIKE ? OR
      e.nome_fantasia LIKE ? OR e.endereco LIKE ? OR
      r.tipo_veiculo LIKE ? OR r.placa LIKE ?
    )`);
    const termo = `%${busca}%`;
    valores.push(termo, termo, termo, termo, termo, termo, termo);
  }

  try {
    const [usuarios] = await conexao.query(
      `SELECT u.id, u.nome, u.email, u.telefone, u.tipo, u.ativo, u.criado_em,
              e.nome_fantasia, e.endereco,
              r.tipo_veiculo, r.placa, r.disponivel,
              CASE
                WHEN u.tipo = 'estabelecimento' THEN COALESCE(e.nome_fantasia, 'Perfil não cadastrado')
                WHEN u.tipo = 'entregador' THEN COALESCE(r.tipo_veiculo, 'Perfil não cadastrado')
              END AS perfil
       FROM usuarios u
       LEFT JOIN estabelecimentos e ON e.usuario_id = u.id
       LEFT JOIN entregadores r ON r.usuario_id = u.id
       WHERE ${filtros.join(" AND ")}
       ORDER BY u.criado_em DESC, u.id DESC
       LIMIT 200`,
      valores
    );
    return res.json({ usuarios });
  } catch (erro) {
    console.error("Erro ao consultar contas administrativas:", erro);
    return res.status(500).json({ mensagem: "Não foi possível carregar as contas." });
  }
});

router.get("/auditoria", ...acessoAdmin, async (req, res) => {
  const limiteInformado = Number(req.query.limite || 100);
  const limite = Number.isSafeInteger(limiteInformado)
    ? Math.max(1, Math.min(200, limiteInformado))
    : 100;
  try {
    const [registros] = await conexao.query(
      `SELECT id, administrador_usuario_id, administrador_email_snapshot,
              usuario_id, usuario_email_snapshot, usuario_nome_snapshot,
              tipo_usuario, acao, motivo, criado_em
       FROM auditoria_administracao
       ORDER BY criado_em DESC, id DESC
       LIMIT ?`,
      [limite]
    );
    return res.json({ registros });
  } catch (erro) {
    console.error("Erro ao consultar auditoria administrativa:", erro);
    return res.status(500).json({ mensagem: "Não foi possível carregar o histórico administrativo." });
  }
});

router.patch("/usuarios/:id/status", ...acessoAdmin, async (req, res) => {
  const usuarioId = Number(req.params.id);
  if (!Number.isSafeInteger(usuarioId) || usuarioId <= 0) {
    return res.status(400).json({ mensagem: "Identificador de conta inválido." });
  }
  const alteracao = validarAlteracaoConta(req.body && req.body.ativo, req.body && req.body.motivo);
  if (alteracao.erro) {
    return res.status(400).json({ mensagem: alteracao.erro });
  }

  let transacao;
  try {
    transacao = await conexao.getConnection();
    await transacao.beginTransaction();
    const [usuarios] = await transacao.query(
      `SELECT id, nome, email, tipo, ativo
       FROM usuarios WHERE id = ? FOR UPDATE`,
      [usuarioId]
    );
    if (!usuarios.length) {
      await transacao.rollback();
      return res.status(404).json({ mensagem: "Conta não encontrada." });
    }

    const alvo = usuarios[0];
    if (!["estabelecimento", "entregador"].includes(alvo.tipo)) {
      await transacao.rollback();
      return res.status(403).json({ mensagem: "Esta ação só pode alterar contas de lojas e motoboys." });
    }
    if (Boolean(Number(alvo.ativo)) === alteracao.ativo) {
      await transacao.rollback();
      return res.status(409).json({
        mensagem: alteracao.ativo ? "Esta conta já está ativa." : "Esta conta já está bloqueada.",
      });
    }

    await transacao.query("UPDATE usuarios SET ativo = ? WHERE id = ?", [
      alteracao.ativo ? 1 : 0,
      usuarioId,
    ]);
    if (alvo.tipo === "entregador" && !alteracao.ativo) {
      await transacao.query(
        "UPDATE entregadores SET disponivel = 0 WHERE usuario_id = ?",
        [usuarioId]
      );
    }
    await transacao.query(
      `INSERT INTO auditoria_administracao
        (administrador_usuario_id, administrador_email_snapshot,
         usuario_id, usuario_email_snapshot, usuario_nome_snapshot,
         tipo_usuario, acao, motivo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        Number(req.usuario.id),
        req.usuario.email,
        usuarioId,
        alvo.email,
        alvo.nome,
        alvo.tipo,
        alteracao.ativo ? "reativacao" : "bloqueio",
        alteracao.motivo,
      ]
    );
    await transacao.commit();
    return res.json({
      mensagem: alteracao.ativo ? "Conta reativada." : "Conta bloqueada.",
      usuario_id: usuarioId,
      ativo: alteracao.ativo,
    });
  } catch (erro) {
    if (transacao) {
      await transacao.rollback();
    }
    console.error("Erro ao alterar situação de conta:", erro);
    return res.status(500).json({ mensagem: "Não foi possível alterar a situação da conta." });
  } finally {
    if (transacao) {
      transacao.release();
    }
  }
});

module.exports = router;
