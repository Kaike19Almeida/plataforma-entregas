const crypto = require("crypto");
const jwt = require("jsonwebtoken");

function hashParadas(paradas) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(paradas))
    .digest("hex");
}

function criarTokenCotacao(dados) {
  return jwt.sign(
    {
      tipo: "cotacao_entrega",
      usuarioId: Number(dados.usuarioId),
      estabelecimentoId: Number(dados.estabelecimentoId),
      coleta: {
        latitude: Number(dados.coleta.latitude),
        longitude: Number(dados.coleta.longitude),
      },
      paradasHash: hashParadas(dados.paradas),
      destinos: dados.destinos,
      distanciaKm: dados.distanciaKm,
      preco: dados.preco,
    },
    process.env.JWT_SECRET,
    { expiresIn: "10m" }
  );
}

function validarTokenCotacao(token, dadosEsperados) {
  let cotacao;
  try {
    cotacao = jwt.verify(token, process.env.JWT_SECRET);
  } catch (erro) {
    return { erro: "O orçamento expirou ou é inválido. Calcule o valor novamente." };
  }

  const coordenadasValidas =
    Number(cotacao.coleta?.latitude) === Number(dadosEsperados.coleta.latitude) &&
    Number(cotacao.coleta?.longitude) === Number(dadosEsperados.coleta.longitude);
  if (
    cotacao.tipo !== "cotacao_entrega" ||
    Number(cotacao.usuarioId) !== Number(dadosEsperados.usuarioId) ||
    Number(cotacao.estabelecimentoId) !== Number(dadosEsperados.estabelecimentoId) ||
    !coordenadasValidas ||
    cotacao.paradasHash !== hashParadas(dadosEsperados.paradas) ||
    !Array.isArray(cotacao.destinos) ||
    cotacao.destinos.length !== dadosEsperados.paradas.length
  ) {
    return { erro: "Os endereços foram alterados. Calcule o orçamento novamente." };
  }
  return { cotacao };
}

module.exports = {
  criarTokenCotacao,
  validarTokenCotacao,
};
