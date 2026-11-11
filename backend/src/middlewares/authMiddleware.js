const jwt = require("jsonwebtoken");
const conexao = require("../database");

async function authMiddleware(req, res, next) {
  const authorization = req.get("Authorization");

  if (!authorization) {
    return res.status(401).json({
      mensagem: "Token não informado.",
    });
  }

  const partes = authorization.split(" ");

  if (partes.length !== 2 || partes[0] !== "Bearer" || !partes[1]) {
    return res.status(401).json({
      mensagem: "Token inválido ou expirado.",
    });
  }

  const segredo = process.env.JWT_SECRET;

  if (!segredo) {
    return res.status(500).json({
      mensagem: "Erro interno de autenticação.",
    });
  }

  try {
    const payload = jwt.verify(partes[1], segredo);

    if (
      !payload ||
      typeof payload !== "object" ||
      !Number.isSafeInteger(Number(payload.id)) ||
      Number(payload.id) <= 0
    ) {
      return res.status(401).json({
        mensagem: "Token inválido ou expirado.",
      });
    }

    const [usuarios] = await conexao.query(
      "SELECT id, nome, email, tipo, ativo FROM usuarios WHERE id = ?",
      [Number(payload.id)]
    );

    if (!usuarios.length || !Number(usuarios[0].ativo)) {
      return res.status(401).json({
        mensagem: "Usuário não autenticado.",
      });
    }

    req.usuario = {
      id: usuarios[0].id,
      nome: usuarios[0].nome,
      email: usuarios[0].email,
      tipo: usuarios[0].tipo,
    };
    return next();
  } catch (_erro) {
    const errosDeToken = [
      "JsonWebTokenError",
      "TokenExpiredError",
      "NotBeforeError",
    ];
    if (_erro && !errosDeToken.includes(_erro.name)) {
      console.error("Erro ao validar autenticação:", _erro);
      return res.status(500).json({
        mensagem: "Erro interno de autenticação.",
      });
    }

    return res.status(401).json({
      mensagem: "Token inválido ou expirado.",
    });
  }
}

module.exports = authMiddleware;
