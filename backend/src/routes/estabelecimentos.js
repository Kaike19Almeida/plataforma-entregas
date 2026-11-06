const express = require("express");
const conexao = require("../database");
const authMiddleware = require("../middlewares/authMiddleware");
const autorizarTipo = require("../middlewares/autorizarTipo");
const { lerCoordenada } = require("../utils/localizacao");

const router = express.Router();
const acessoEstabelecimento = [authMiddleware, autorizarTipo("estabelecimento")];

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

function normalizarCnpj(cnpj) {
  if (cnpj === undefined) {
    return { valor: undefined };
  }
  if (cnpj === null || cnpj === "") {
    return { valor: null };
  }
  if (typeof cnpj !== "string") {
    return { erro: "CNPJ inválido." };
  }

  const digitos = cnpj.replace(/\D/g, "");
  if (digitos.length !== 14) {
    return { erro: "Informe um CNPJ com 14 números." };
  }

  return { valor: digitos };
}

function lerLocalizacao(corpo, atual = {}) {
  const latitude = lerCoordenada(
    corpo.latitude === undefined ? atual.latitude : corpo.latitude,
    -90,
    90
  );
  const longitude = lerCoordenada(
    corpo.longitude === undefined ? atual.longitude : corpo.longitude,
    -180,
    180
  );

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

router.post("/", ...acessoEstabelecimento, async (req, res) => {
  try {
    const corpo = req.body || {};
    const nomeFantasia = texto(corpo.nome_fantasia, 150, true);
    const endereco = texto(corpo.endereco, 255, true);
    const cnpj = normalizarCnpj(corpo.cnpj);
    const localizacao = lerLocalizacao(corpo);

    if (!nomeFantasia || !endereco) {
      return res.status(400).json({
        mensagem: "Informe o nome fantasia e o endereço.",
      });
    }
    if (cnpj.erro || localizacao.erro) {
      return res.status(400).json({
        mensagem: cnpj.erro || localizacao.erro,
      });
    }

    const [resultado] = await conexao.query(
      `INSERT INTO estabelecimentos
        (usuario_id, nome_fantasia, cnpj, endereco, latitude, longitude)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        Number(req.usuario.id),
        nomeFantasia,
        cnpj.valor,
        endereco,
        localizacao.latitude,
        localizacao.longitude,
      ]
    );

    return res.status(201).json({
      mensagem: "Estabelecimento cadastrado com sucesso.",
      estabelecimento: {
        id: resultado.insertId,
        usuario_id: Number(req.usuario.id),
        nome_fantasia: nomeFantasia,
        cnpj: cnpj.valor,
        endereco,
        latitude: localizacao.latitude,
        longitude: localizacao.longitude,
      },
    });
  } catch (erro) {
    if (erro && erro.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        mensagem: "Este usuário já possui um estabelecimento cadastrado.",
      });
    }

    console.error("Erro ao cadastrar estabelecimento:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao cadastrar estabelecimento.",
    });
  }
});

router.get("/me", ...acessoEstabelecimento, async (req, res) => {
  try {
    const [estabelecimentos] = await conexao.query(
      `SELECT id, usuario_id, nome_fantasia, cnpj, endereco, latitude,
              longitude, criado_em
       FROM estabelecimentos WHERE usuario_id = ?`,
      [Number(req.usuario.id)]
    );

    if (!estabelecimentos.length) {
      return res.status(404).json({
        mensagem: "Perfil do estabelecimento não encontrado.",
      });
    }

    return res.json({ estabelecimento: estabelecimentos[0] });
  } catch (erro) {
    console.error("Erro ao consultar estabelecimento:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao consultar estabelecimento.",
    });
  }
});

router.patch("/me", ...acessoEstabelecimento, async (req, res) => {
  try {
    const corpo = req.body || {};
    const [estabelecimentos] = await conexao.query(
      "SELECT id, latitude, longitude FROM estabelecimentos WHERE usuario_id = ?",
      [Number(req.usuario.id)]
    );

    if (!estabelecimentos.length) {
      return res.status(404).json({
        mensagem: "Cadastre o perfil do estabelecimento antes de atualizá-lo.",
      });
    }

    const estabelecimento = estabelecimentos[0];
    const atualizacoes = [];
    const valores = [];

    if (Object.hasOwn(corpo, "nome_fantasia")) {
      const nome = texto(corpo.nome_fantasia, 150, true);
      if (!nome) {
        return res.status(400).json({ mensagem: "Nome fantasia inválido." });
      }
      atualizacoes.push("nome_fantasia = ?");
      valores.push(nome);
    }

    if (Object.hasOwn(corpo, "endereco")) {
      const endereco = texto(corpo.endereco, 255, true);
      if (!endereco) {
        return res.status(400).json({ mensagem: "Endereço inválido." });
      }
      atualizacoes.push("endereco = ?");
      valores.push(endereco);
    }

    if (Object.hasOwn(corpo, "cnpj")) {
      const cnpj = normalizarCnpj(corpo.cnpj);
      if (cnpj.erro) {
        return res.status(400).json({ mensagem: cnpj.erro });
      }
      atualizacoes.push("cnpj = ?");
      valores.push(cnpj.valor);
    }

    if (
      Object.hasOwn(corpo, "latitude") ||
      Object.hasOwn(corpo, "longitude")
    ) {
      const localizacao = lerLocalizacao(corpo, estabelecimento);
      if (localizacao.erro) {
        return res.status(400).json({ mensagem: localizacao.erro });
      }
      atualizacoes.push("latitude = ?", "longitude = ?");
      valores.push(localizacao.latitude, localizacao.longitude);
    }

    if (!atualizacoes.length) {
      return res.status(400).json({
        mensagem: "Informe ao menos um campo para atualizar.",
      });
    }

    valores.push(estabelecimento.id);
    await conexao.query(
      `UPDATE estabelecimentos SET ${atualizacoes.join(", ")} WHERE id = ?`,
      valores
    );

    const [atualizado] = await conexao.query(
      `SELECT id, usuario_id, nome_fantasia, cnpj, endereco, latitude,
              longitude, criado_em
       FROM estabelecimentos WHERE id = ?`,
      [estabelecimento.id]
    );

    return res.json({
      mensagem: "Perfil do estabelecimento atualizado.",
      estabelecimento: atualizado[0],
    });
  } catch (erro) {
    console.error("Erro ao atualizar estabelecimento:", erro);
    return res.status(500).json({
      mensagem: "Erro interno ao atualizar estabelecimento.",
    });
  }
});

module.exports = router;
