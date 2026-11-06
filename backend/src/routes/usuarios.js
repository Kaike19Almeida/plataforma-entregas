const express = require("express");
const bcrypt = require("bcryptjs");
const conexao = require("../database");
const authMiddleware = require("../middlewares/authMiddleware");

const router = express.Router();

router.get("/me", authMiddleware, async (req, res) => {
  try {
    const [usuarios] = await conexao.query(
      `SELECT id, nome, email, telefone, tipo, ativo, criado_em
       FROM usuarios WHERE id = ?`,
      [Number(req.usuario.id)]
    );

    if (!usuarios.length) {
      return res.status(404).json({ mensagem: "Usuário não encontrado." });
    }
    return res.json({ usuario: usuarios[0] });
  } catch (erro) {
    console.error("Erro ao consultar usuário:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao consultar usuário.",
    });
  }
});

router.patch("/me", authMiddleware, async (req, res) => {
  try {
    const corpo = req.body || {};
    const atualizacoes = [];
    const valores = [];

    if (Object.hasOwn(corpo, "nome")) {
      if (typeof corpo.nome !== "string" || !corpo.nome.trim() || corpo.nome.trim().length > 120) {
        return res.status(400).json({ mensagem: "Nome inválido." });
      }
      atualizacoes.push("nome = ?");
      valores.push(corpo.nome.trim());
    }
    if (Object.hasOwn(corpo, "telefone")) {
      if (
        corpo.telefone !== null &&
        (typeof corpo.telefone !== "string" || corpo.telefone.trim().length > 20)
      ) {
        return res.status(400).json({ mensagem: "Telefone inválido." });
      }
      atualizacoes.push("telefone = ?");
      valores.push(corpo.telefone === null ? null : corpo.telefone.trim() || null);
    }
    if (!atualizacoes.length) {
      return res.status(400).json({
        mensagem: "Informe nome ou telefone para atualizar.",
      });
    }

    valores.push(Number(req.usuario.id));
    await conexao.query(
      `UPDATE usuarios SET ${atualizacoes.join(", ")} WHERE id = ?`,
      valores
    );
    const [usuarios] = await conexao.query(
      `SELECT id, nome, email, telefone, tipo, ativo, criado_em
       FROM usuarios WHERE id = ?`,
      [Number(req.usuario.id)]
    );
    return res.json({
      mensagem: "Dados do usuário atualizados.",
      usuario: usuarios[0],
    });
  } catch (erro) {
    console.error("Erro ao atualizar usuário:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao atualizar usuário.",
    });
  }
});

router.post("/", async (req, res) => {
  try {
    const { nome, email, telefone, senha, tipo } = req.body || {};

    if (
      typeof nome !== "string" ||
      !nome.trim() ||
      nome.trim().length > 120 ||
      typeof email !== "string" ||
      !email.trim() ||
      email.trim().length > 150 ||
      typeof senha !== "string" ||
      !senha ||
      typeof tipo !== "string"
    ) {
      return res.status(400).json({
        mensagem: "Preencha todos os campos obrigatórios.",
      });
    }

    if (!["estabelecimento", "entregador"].includes(tipo)) {
      return res.status(400).json({
        mensagem: "Tipo de usuário inválido.",
      });
    }

    const emailNormalizado = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalizado)) {
      return res.status(400).json({ mensagem: "Informe um e-mail válido." });
    }
    if (senha.length < 8 || senha.length > 72) {
      return res.status(400).json({
        mensagem: "A senha deve ter entre 8 e 72 caracteres.",
      });
    }
    if (
      telefone !== undefined &&
      telefone !== null &&
      (typeof telefone !== "string" || telefone.trim().length > 20)
    ) {
      return res.status(400).json({ mensagem: "Telefone inválido." });
    }

    const [usuariosExistentes] = await conexao.query(
      "SELECT id FROM usuarios WHERE email = ?",
      [emailNormalizado]
    );

    if (usuariosExistentes.length > 0) {
      return res.status(409).json({
        mensagem: "Este e-mail já está cadastrado.",
      });
    }

    const senhaHash = await bcrypt.hash(senha, 10);
    const [resultado] = await conexao.query(
      `INSERT INTO usuarios (nome, email, telefone, senha_hash, tipo)
       VALUES (?, ?, ?, ?, ?)`,
      [
        nome.trim(),
        emailNormalizado,
        typeof telefone === "string" && telefone.trim() ? telefone.trim() : null,
        senhaHash,
        tipo,
      ]
    );

    return res.status(201).json({
      mensagem: "Usuário cadastrado com sucesso!",
      usuario: {
        id: resultado.insertId,
        nome: nome.trim(),
        email: emailNormalizado,
        telefone: typeof telefone === "string" && telefone.trim() ? telefone.trim() : null,
        tipo,
      },
    });
  } catch (erro) {
    if (erro && erro.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        mensagem: "Este e-mail já está cadastrado.",
      });
    }
    console.error("Erro ao cadastrar usuário:", erro);

    return res.status(500).json({
      mensagem: "Erro interno ao cadastrar usuário.",
    });
  }
});

module.exports = router;