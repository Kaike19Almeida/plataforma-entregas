function arredondarMoeda(valor) {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

function tarifaPorDistancia(distanciaKm) {
  if (!Number.isFinite(distanciaKm) || distanciaKm < 0 || distanciaKm > 25) {
    return null;
  }
  if (distanciaKm <= 1) {
    return 5.5;
  }
  if (distanciaKm <= 2) {
    return 5.8;
  }
  return arredondarMoeda(5.8 + (Math.ceil(distanciaKm) - 2));
}

function calcularPreco(distanciaKm, quantidadeParadas = 1) {
  if (!Number.isInteger(quantidadeParadas) || quantidadeParadas < 1 || quantidadeParadas > 5) {
    return null;
  }
  const tarifaBase = tarifaPorDistancia(distanciaKm);
  if (tarifaBase === null) {
    return null;
  }

  const valorTotal = arredondarMoeda(tarifaBase + (quantidadeParadas - 1) * 4.5);
  const valorEntregador = arredondarMoeda(valorTotal * 0.8);

  return {
    valor_total: valorTotal,
    valor_entregador: valorEntregador,
    valor_estabelecimento: arredondarMoeda(valorTotal - valorEntregador),
  };
}

module.exports = {
  calcularPreco,
  tarifaPorDistancia,
};
