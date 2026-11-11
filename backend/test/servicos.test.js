const test = require("node:test");
const assert = require("node:assert/strict");
const { distanciaEmKm, lerCoordenada } = require("../src/utils/localizacao");
const { normalizarParadas } = require("../src/utils/paradas");
const { validarConversa, validarMensagem } = require("../src/utils/suporte");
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
const { calcularPreco, tarifaPorDistancia } = require("../src/services/precos");
const { criarTokenCotacao, validarTokenCotacao } = require("../src/services/cotacaoEntrega");
const { validarAlteracaoConta } = require("../src/utils/administracao");
const {
  ErroRota,
  calcularRotaEntrega,
  gerarConsultasEndereco,
  normalizarEnderecoParaBusca,
} = require("../src/services/rotas");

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

test("calcula tarifa de São Carlos, paradas adicionais e divisão 80/20", () => {
  assert.equal(tarifaPorDistancia(0), 5.5);
  assert.equal(tarifaPorDistancia(1), 5.5);
  assert.equal(tarifaPorDistancia(1.01), 5.8);
  assert.equal(tarifaPorDistancia(2), 5.8);
  assert.equal(tarifaPorDistancia(2.01), 6.8);
  assert.equal(tarifaPorDistancia(25), 28.8);
  assert.equal(tarifaPorDistancia(25.01), null);

  assert.deepEqual(calcularPreco(1, 1), {
    valor_total: 5.5,
    valor_entregador: 4.4,
    valor_estabelecimento: 1.1,
  });
  assert.deepEqual(calcularPreco(2.5, 3), {
    valor_total: 15.8,
    valor_entregador: 12.64,
    valor_estabelecimento: 3.16,
  });
  assert.deepEqual(calcularPreco(25, 5), {
    valor_total: 46.8,
    valor_entregador: 37.44,
    valor_estabelecimento: 9.36,
  });
  assert.equal(calcularPreco(1, 0), null);
  assert.equal(calcularPreco(26, 1), null);
});

test("vincula orçamento assinado ao usuário, perfil, coleta e destinos", () => {
  const segredoAnterior = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "segredo-efemero-de-teste";
  const dados = {
    usuarioId: 7,
    estabelecimentoId: 12,
    coleta: { latitude: -22.01, longitude: -47.89 },
    paradas: [{ cliente_nome: "Teste", cliente_telefone: null, endereco: "Rua Fictícia, São Carlos" }],
    destinos: [{ latitude: -22.02, longitude: -47.9 }],
    distanciaKm: 3.2,
    preco: calcularPreco(3.2, 1),
  };
  try {
    const token = criarTokenCotacao(dados);
    assert.equal(validarTokenCotacao(token, dados).cotacao.distanciaKm, 3.2);
    assert.match(
      validarTokenCotacao(token, {
        ...dados,
        paradas: [{ ...dados.paradas[0], endereco: "Outro endereço" }],
      }).erro,
      /endereços foram alterados/
    );
    assert.match(
      validarTokenCotacao(token, { ...dados, usuarioId: 8 }).erro,
      /endereços foram alterados/
    );
  } finally {
    if (segredoAnterior === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = segredoAnterior;
    }
  }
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

test("normaliza abreviações e separadores de endereço para busca de rota", () => {
  assert.equal(
    normalizarEnderecoParaBusca("R. Teste, 10 - CentroSão Carlos - SP, 13560-000"),
    "Rua Teste, 10, Centro, 13560-000, São Carlos, São Paulo, Brasil"
  );
  assert.equal(
    normalizarEnderecoParaBusca("Av. Teste, 20, São Carlos - SP"),
    "Avenida Teste, 20, São Carlos, São Paulo, Brasil"
  );
});

test("tenta consultas de endereço progressivamente mais simples", () => {
  assert.deepEqual(
    gerarConsultasEndereco("Rua das Flores, 123, Centro, 13560-000"),
    [
      "Rua das Flores, 123, Centro, 13560-000, São Carlos, São Paulo, Brasil",
      "Rua das Flores, 123, Centro, São Carlos, São Paulo, Brasil",
      "Rua das Flores, 123, São Carlos, São Paulo, Brasil",
      "Rua das Flores, São Carlos, São Paulo, Brasil",
    ]
  );
  assert.deepEqual(
    gerarConsultasEndereco("Rua das Flores 123 - Centro"),
    [
      "Rua das Flores 123, Centro, São Carlos, São Paulo, Brasil",
      "Rua das Flores, 123, São Carlos, São Paulo, Brasil",
      "Rua das Flores, São Carlos, São Paulo, Brasil",
    ]
  );
});

test("informa quando a chave do serviço de mapas não está configurada", async () => {
  const chaveAnterior = process.env.LOCATIONIQ_API_KEY;
  delete process.env.LOCATIONIQ_API_KEY;
  try {
    await assert.rejects(
      calcularRotaEntrega(
        { latitude: -22.01, longitude: -47.89 },
        ["Rua das Flores, 123"]
      ),
      (erro) => erro instanceof ErroRota && /LOCATIONIQ_API_KEY/.test(erro.message)
    );
  } finally {
    if (chaveAnterior !== undefined) {
      process.env.LOCATIONIQ_API_KEY = chaveAnterior;
    }
  }
});

test("consulta LocationIQ para endereço, coleta e rota sem expor a chave ao cliente", async () => {
  const chaveAnterior = process.env.LOCATIONIQ_API_KEY;
  const fetchAnterior = global.fetch;
  const urls = [];
  process.env.LOCATIONIQ_API_KEY = "chave-de-teste";
  global.fetch = async (entrada) => {
    const url = new URL(entrada);
    urls.push(url);
    let dados;
    if (url.pathname.endsWith("/reverse")) {
      dados = { address: { city: "São Carlos", state: "São Paulo" } };
    } else if (url.pathname.endsWith("/search")) {
      dados = [{
        lat: "-22.02",
        lon: "-47.9",
        address: { city: "São Carlos", state: "São Paulo" },
      }];
    } else {
      dados = { code: "Ok", routes: [{ distance: 2500 }] };
    }
    return { ok: true, status: 200, json: async () => dados };
  };
  try {
    const resultado = await calcularRotaEntrega(
      { latitude: -22.0101, longitude: -47.8901 },
      ["Rua LocationIQ Teste, 123"]
    );
    assert.equal(resultado.distanciaKm, 2.5);
    assert.equal(resultado.enderecosAproximados, false);
    assert.equal(urls.length, 3);
    assert.ok(urls.every((url) => url.hostname === "us1.locationiq.com"));
    assert.ok(urls.every((url) => url.searchParams.get("key") === "chave-de-teste"));
    assert.ok(urls[0].pathname.endsWith("/reverse"));
    assert.ok(urls[1].pathname.endsWith("/search"));
    assert.ok(urls[2].pathname.includes("/directions/driving/"));
    assert.ok(!urls[2].pathname.endsWith(".json"));
  } finally {
    global.fetch = fetchAnterior;
    if (chaveAnterior === undefined) {
      delete process.env.LOCATIONIQ_API_KEY;
    } else {
      process.env.LOCATIONIQ_API_KEY = chaveAnterior;
    }
  }
});

test("registra e explica erros HTTP inesperados do LocationIQ", async () => {
  const chaveAnterior = process.env.LOCATIONIQ_API_KEY;
  const fetchAnterior = global.fetch;
  const erroAnterior = console.error;
  const mensagens = [];
  process.env.LOCATIONIQ_API_KEY = "chave-de-teste";
  console.error = (mensagem) => mensagens.push(mensagem);
  global.fetch = async () => ({
    ok: false,
    status: 400,
    json: async () => ({ error: "invalid query" }),
  });
  try {
    await assert.rejects(
      calcularRotaEntrega(
        { latitude: -22.0102, longitude: -47.8902 },
        ["Rua LocationIQ Erro, 123"]
      ),
      (erro) => erro instanceof ErroRota && /recusou os dados/.test(erro.message)
    );
    assert.deepEqual(mensagens, ["LocationIQ respondeu com HTTP 400."]);
  } finally {
    global.fetch = fetchAnterior;
    console.error = erroAnterior;
    if (chaveAnterior === undefined) {
      delete process.env.LOCATIONIQ_API_KEY;
    } else {
      process.env.LOCATIONIQ_API_KEY = chaveAnterior;
    }
  }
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

test("valida abertura e resposta de conversas de suporte", () => {
  assert.deepEqual(validarConversa("  Cobrança  ", "  Preciso de ajuda.  "), {
    assunto: "Cobrança",
    mensagem: "Preciso de ajuda.",
  });
  assert.match(validarConversa("", "Mensagem").erro, /assunto é obrigatório/);
  assert.match(validarConversa("x".repeat(121), "Mensagem").erro, /120 caracteres/);
  assert.deepEqual(validarMensagem("  Olá  "), { mensagem: "Olá" });
  assert.match(validarMensagem(" ").erro, /obrigatória/);
  assert.match(validarMensagem("x".repeat(2001)).erro, /2.000 caracteres/);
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

test("valida bloqueio e reativação administrativa com motivo obrigatório", () => {
  assert.deepEqual(validarAlteracaoConta(false, "  Conta duplicada.  "), {
    ativo: false,
    motivo: "Conta duplicada.",
  });
  assert.deepEqual(validarAlteracaoConta(1, "Cadastro conferido."), {
    ativo: true,
    motivo: "Cadastro conferido.",
  });
  assert.match(validarAlteracaoConta("false", "Motivo válido").erro, /ativa ou bloqueada/);
  assert.match(validarAlteracaoConta(false, "não").erro, /5 a 300/);
  assert.match(validarAlteracaoConta(false, "x".repeat(301)).erro, /5 a 300/);
});
