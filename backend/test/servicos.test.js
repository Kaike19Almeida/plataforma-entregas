const test = require("node:test");
const assert = require("node:assert/strict");
const { distanciaEmKm, lerCoordenada } = require("../src/utils/localizacao");
const { normalizarParadas } = require("../src/utils/paradas");
const {
  validarOcorrencia,
  validarResolucao,
} = require("../src/utils/ocorrencias");
const {
  gerarCodigoEntrega,
  hashCodigoEntrega,
  codigoEntregaValido,
} = require("../src/utils/codigoEntrega");
const { validarEndpointPush } = require("../src/services/notificacoesPush");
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
    valor_entregador: 5,
    valor_plataforma: 0,
  });
  assert.deepEqual(calcularPreco(10), {
    valor_total: 25,
    valor_entregador: 25,
    valor_plataforma: 0,
  });
});

test("repassa integralmente ao entregador a taxa informada manualmente no MVP", () => {
  assert.deepEqual(calcularPrecoInformado(20), {
    valor_total: 20,
    valor_entregador: 20,
    valor_plataforma: 0,
  });
  assert.deepEqual(calcularPrecoInformado(10.99), {
    valor_total: 10.99,
    valor_entregador: 10.99,
    valor_plataforma: 0,
  });
});

test("valida e arredonda o valor manual da entrega", () => {
  assert.equal(validarValorInformado("12.345"), 12.35);
  assert.equal(validarValorInformado(0.001), null);
  assert.equal(validarValorInformado(10000.01), null);
  assert.equal(validarValorInformado("abc"), null);
});

test("normaliza destinos com campos obrigatórios e limite de cinco", () => {
  assert.deepEqual(normalizarParadas([
    { cliente_nome: " Ana ", endereco: " Rua 1 " },
  ]), {
    paradas: [{
      cliente_nome: "Ana",
      cliente_telefone: null,
      endereco: "Rua 1",
    }],
  });
  assert.match(normalizarParadas([]).erro, /1 e 5/);
  assert.match(normalizarParadas(Array.from({ length: 6 }, () => ({
    cliente_nome: "Ana",
    endereco: "Rua 1",
  }))).erro, /1 e 5/);
  assert.match(normalizarParadas([{ cliente_nome: "", endereco: "Rua 1" }]).erro, /nome e endereço/);
});

test("gera códigos de entrega de seis dígitos e valida com hash", () => {
  const codigo = gerarCodigoEntrega();
  const hash = hashCodigoEntrega(codigo);

  assert.match(codigo, /^\d{6}$/);
  assert.equal(hash.length, 64);
  assert.equal(codigoEntregaValido(codigo, hash), true);
  assert.equal(codigoEntregaValido("000000", hash), false);
  assert.equal(codigoEntregaValido("123", hash), false);
  assert.equal(codigoEntregaValido(codigo, "hash-invalido"), false);
  assert.throws(() => hashCodigoEntrega("123"), /seis dígitos/);
});

test("valida relatos de problema e resolução administrativa", () => {
  assert.deepEqual(validarOcorrencia("cliente_ausente", "  Cliente não atendeu.  "), {
    tipo: "cliente_ausente",
    descricao: "Cliente não atendeu.",
  });
  assert.match(validarOcorrencia("desconhecido", "relato").erro, /tipo de problema/);
  assert.match(validarOcorrencia("outro", "  ").erro, /Descreva/);
  assert.match(validarOcorrencia("outro", "x".repeat(501)).erro, /500 caracteres/);
  assert.deepEqual(validarResolucao("em_analise", ""), {
    status: "em_analise",
    resolucao: null,
  });
  assert.match(validarResolucao("resolvida", "").erro, /resolução/);
  assert.deepEqual(validarResolucao("resolvida", "  Cliente contatado. "), {
    status: "resolvida",
    resolucao: "Cliente contatado.",
  });
});

test("aceita apenas endpoints HTTPS de serviços de push conhecidos", () => {
  assert.equal(
    validarEndpointPush("https://fcm.googleapis.com/fcm/send/subscription"),
    true
  );
  assert.equal(
    validarEndpointPush("https://updates.push.services.mozilla.com/wpush/v2/subscription"),
    true
  );
  assert.equal(validarEndpointPush("http://localhost:3000/internal"), false);
  assert.equal(validarEndpointPush("https://example.com/push"), false);
});
