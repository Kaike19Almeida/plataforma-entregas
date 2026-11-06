const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const conexao = require("../database");

const router = express.Router();

router.post("/login", async (req, res) => {
  try {
    const { email, senha } = req.body || {};

    if (
      typeof email !== "string" ||
      !email.trim() ||
      typeof senha !== "string" ||
      !senha
    ) {
      return res.status(400).json({
        mensagem: "Informe o e-mail e a senha.",
      });
    }

    const emailNormalizado = email.trim().toLowerCase();
    const [usuarios] = await conexao.query(
      `SELECT id, nome, email, senha_hash, tipo, ativo
       FROM usuarios
       WHERE email = ?`,
      [emailNormalizado]
    );

    if (usuarios.length === 0) {
      return res.status(401).json({
        mensagem: "E-mail ou senha incorretos.",
      });
    }

    const usuario = usuarios[0];

    const senhaValida = await bcrypt.compare(senha, usuario.senha_hash);

    if (!senhaValida) {
      return res.status(401).json({
        mensagem: "E-mail ou senha incorretos.",
      });
    }

    if (!Number(usuario.ativo)) {
      return res.status(403).json({
        mensagem: "Esta conta está desativada.",
      });
    }

    if (!process.env.JWT_SECRET) {
      throw new Error("A variável JWT_SECRET não está configurada.");
    }

    const token = jwt.sign(
      { id: usuario.id, tipo: usuario.tipo },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    return res.json({
      token,
      usuario: {
        id: usuario.id,
        nome: usuario.nome,
        email: usuario.email,
        tipo: usuario.tipo,
        ativo: usuario.ativo,
      },
    });
  } catch (erro) {
    console.error("Erro ao realizar login:", erro);

    return res.status(500).json({
      mensagem: "Erro interno ao realizar login.",
    });
  }
});

module.exports = router;
