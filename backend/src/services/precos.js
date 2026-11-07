function lerConfiguracao(nome, padrao, minimo, maximo) {
  const valor = process.env[nome] === undefined ? padrao : Number(process.env[nome]);

  if (!Number.isFinite(valor) || valor < minimo || valor > maximo) {
    throw new Error(`A variável ${nome} possui um valor inválido.`);
  }

  return valor;
}

const TARIFA_BASE = lerConfiguracao("DELIVERY_BASE_FARE", 5, 0, 10000);
const VALOR_POR_KM = lerConfiguracao("DELIVERY_PRICE_PER_KM", 2, 0, 10000);
const PERCENTUAL_ENTREGADOR = lerConfiguracao(
  "DELIVERY_COURIER_SHARE",
  0.8,
  0,
  1
);

function arredondarMoeda(valor) {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

function calcularPreco(distanciaKm) {
  const valorTotal = arredondarMoeda(TARIFA_BASE + distanciaKm * VALOR_POR_KM);
  const valorEntregador = arredondarMoeda(
    valorTotal * PERCENTUAL_ENTREGADOR
  );

  return {
    valor_total: valorTotal,
    valor_entregador: valorEntregador,
    valor_plataforma: arredondarMoeda(valorTotal - valorEntregador),
  };
}

function calcularPrecoInformado(valorTotal) {
  const total = arredondarMoeda(valorTotal);
  const valorEntregador = arredondarMoeda(total * PERCENTUAL_ENTREGADOR);

  return {
    valor_total: total,
    valor_entregador: valorEntregador,
    valor_plataforma: arredondarMoeda(total - valorEntregador),
  };
}

function validarValorInformado(valor) {
  if (
    (typeof valor !== "number" && typeof valor !== "string") ||
    (typeof valor === "string" && !valor.trim())
  ) {
    return null;
  }
  const numero = Number(valor);
  if (!Number.isFinite(numero) || numero <= 0 || numero > 10000) {
    return null;
  }
  const arredondado = arredondarMoeda(numero);
  return arredondado >= 0.01 ? arredondado : null;
}

module.exports = {
  calcularPreco,
  calcularPrecoInformado,
  validarValorInformado,
};
