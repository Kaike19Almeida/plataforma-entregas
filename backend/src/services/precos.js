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

module.exports = { calcularPreco };
