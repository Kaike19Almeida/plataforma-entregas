const TIPOS_OCORRENCIA = [
  "cliente_ausente",
  "endereco_incorreto",
  "pedido_danificado",
  "problema_codigo",
  "problema_pagamento",
  "outro",
];

const STATUS_OCORRENCIA = ["aberta", "em_analise", "resolvida"];

function validarOcorrencia(tipo, descricao) {
  if (!TIPOS_OCORRENCIA.includes(tipo)) {
    return { erro: "Selecione um tipo de problema válido." };
  }
  if (typeof descricao !== "string") {
    return { erro: "Descreva o problema em até 500 caracteres." };
  }
  const normalizada = descricao.trim();
  if (!normalizada || normalizada.length > 500) {
    return { erro: "Descreva o problema em até 500 caracteres." };
  }
  return { tipo, descricao: normalizada };
}

function validarResolucao(status, resolucao) {
  if (!STATUS_OCORRENCIA.includes(status) || status === "aberta") {
    return { erro: "Escolha o status em análise ou resolvida." };
  }
  if (status === "resolvida") {
    if (typeof resolucao !== "string" || !resolucao.trim() || resolucao.trim().length > 500) {
      return { erro: "Informe uma resolução de até 500 caracteres." };
    }
    return { status, resolucao: resolucao.trim() };
  }
  return { status, resolucao: null };
}

module.exports = {
  TIPOS_OCORRENCIA,
  STATUS_OCORRENCIA,
  validarOcorrencia,
  validarResolucao,
};
