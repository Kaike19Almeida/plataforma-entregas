const test = require("node:test");
const assert = require("node:assert/strict");
const { distanciaEmKm, lerCoordenada } = require("../src/utils/localizacao");
const {
  calcularPreco,
  calcularPrecoInformado,
  validarValorInformado,
} = require("../src/services/precos");

test("calcula distância geográfica entre dois pontos", () => {
  const distancia = distanciaEmKm(-23.5505, -46.6333, -22.9068, -43.1729);
  assert.ok(distancia > 360 && distancia < 361);
});

test("valida coordenadas e seus limites", () => {
  assert.deepEqual(lerCoordenada("-23.5", -90, 90), { valor: -23.5 });
  assert.deepEqual(lerCoordenada(null, -90, 90), { vazia: true });
  assert.deepEqual(lerCoordenada(91, -90, 90), { erro: true });
  assert.deepEqual(lerCoordenada("inválida", -90, 90), { erro: true });
});

test("calcula tarifa base, distância e repasse do entregador", () => {
  assert.deepEqual(calcularPreco(0), {
    valor_total: 5,
    valor_entregador: 4,
    valor_plataforma: 1,
  });
  assert.deepEqual(calcularPreco(10), {
    valor_total: 25,
    valor_entregador: 20,
    valor_plataforma: 5,
  });
});

test("divide o valor informado manualmente entre entregador e plataforma", () => {
  assert.deepEqual(calcularPrecoInformado(20), {
    valor_total: 20,
    valor_entregador: 16,
    valor_plataforma: 4,
  });
  assert.deepEqual(calcularPrecoInformado(10.99), {
    valor_total: 10.99,
    valor_entregador: 8.79,
    valor_plataforma: 2.2,
  });
});

test("valida e arredonda o valor manual da entrega", () => {
  assert.equal(validarValorInformado("12.345"), 12.35);
  assert.equal(validarValorInformado(0.001), null);
  assert.equal(validarValorInformado(10000.01), null);
  assert.equal(validarValorInformado("abc"), null);
});
