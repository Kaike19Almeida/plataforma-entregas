const CACHE_DURACAO_MS = 24 * 60 * 60 * 1000;
const CACHE_LIMITE = 1000;
const TEMPO_LIMITE_MS = 10000;
const cacheGeocodificacao = new Map();
let filaGeocodificacao = Promise.resolve();
let ultimaConsultaGeocodificacao = 0;

class ErroRota extends Error {
  constructor(mensagem, status = 503) {
    super(mensagem);
    this.name = "ErroRota";
    this.status = status;
  }
}

function normalizarLocalizacao(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function localEmSaoCarlos(endereco) {
  const cidade = endereco.city || endereco.town || endereco.municipality;
  return normalizarLocalizacao(cidade) === "sao carlos" &&
    normalizarLocalizacao(endereco.state) === "sao paulo";
}

function consultarNominatim(url, chaveCache) {
  const emCache = cacheGeocodificacao.get(chaveCache);
  if (emCache && emCache.expiraEm > Date.now()) {
    return Promise.resolve(emCache.valor);
  }

  const consulta = filaGeocodificacao.then(async () => {
    const espera = Math.max(0, 1000 - (Date.now() - ultimaConsultaGeocodificacao));
    if (espera) {
      await new Promise((resolve) => setTimeout(resolve, espera));
    }
    ultimaConsultaGeocodificacao = Date.now();

    let resposta;
    try {
      resposta = await fetch(url, {
        headers: {
          "User-Agent": "RotaConecta/1.0 (delivery pricing pilot)",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      });
    } catch (erro) {
      throw new ErroRota("O serviço de mapas não respondeu. Tente novamente em instantes.");
    }
    if (!resposta.ok) {
      throw new ErroRota("O serviço de mapas está temporariamente indisponível.");
    }

    const dados = await resposta.json();
    if (cacheGeocodificacao.size >= CACHE_LIMITE) {
      const chaveAntiga = cacheGeocodificacao.keys().next().value;
      if (chaveAntiga) {
        cacheGeocodificacao.delete(chaveAntiga);
      }
    }
    cacheGeocodificacao.set(chaveCache, {
      valor: dados,
      expiraEm: Date.now() + CACHE_DURACAO_MS,
    });
    return dados;
  });
  filaGeocodificacao = consulta.catch(() => {});
  return consulta;
}

async function obterCoordenadasParada(endereco) {
  const consulta = new URLSearchParams({
    format: "jsonv2",
    addressdetails: "1",
    limit: "1",
    countrycodes: "br",
    q: `${endereco}, São Carlos, São Paulo, Brasil`,
  });
  const chaveCache = `busca:${normalizarLocalizacao(endereco)}`;
  const resultados = await consultarNominatim(
    `https://nominatim.openstreetmap.org/search?${consulta.toString()}`,
    chaveCache
  );
  const resultado = resultados[0];
  if (!resultado || !localEmSaoCarlos(resultado.address || {})) {
    throw new ErroRota(
      `Não localizamos o endereço em São Carlos: ${endereco}. Confira o endereço e tente novamente.`,
      400
    );
  }
  return {
    latitude: Number(resultado.lat),
    longitude: Number(resultado.lon),
  };
}

async function validarColetaEmSaoCarlos(latitude, longitude) {
  const consulta = new URLSearchParams({
    format: "jsonv2",
    addressdetails: "1",
    lat: String(latitude),
    lon: String(longitude),
    zoom: "10",
  });
  const chaveCache = `reversa:${Number(latitude).toFixed(4)},${Number(longitude).toFixed(4)}`;
  const resultado = await consultarNominatim(
    `https://nominatim.openstreetmap.org/reverse?${consulta.toString()}`,
    chaveCache
  );
  if (!resultado || !localEmSaoCarlos(resultado.address || {})) {
    throw new ErroRota("A coleta precisa estar localizada em São Carlos, SP.", 400);
  }
}

async function calcularDistanciaRota(coleta, destinos) {
  const coordenadas = [
    `${coleta.longitude},${coleta.latitude}`,
    ...destinos.map((destino) => `${destino.longitude},${destino.latitude}`),
  ].join(";");
  let resposta;
  try {
    resposta = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${coordenadas}?overview=false&steps=false`,
      { signal: AbortSignal.timeout(TEMPO_LIMITE_MS) }
    );
  } catch (erro) {
    throw new ErroRota("O cálculo da rota está indisponível. Tente novamente em instantes.");
  }
  if (!resposta.ok) {
    throw new ErroRota("O cálculo da rota está temporariamente indisponível.");
  }

  const dados = await resposta.json();
  if (dados.code !== "Ok" || !dados.routes || !dados.routes.length) {
    throw new ErroRota("Não foi possível calcular uma rota para os endereços informados.", 400);
  }
  return Number((dados.routes[0].distance / 1000).toFixed(2));
}

async function calcularRotaEntrega(coleta, enderecos) {
  await validarColetaEmSaoCarlos(coleta.latitude, coleta.longitude);
  const destinos = [];
  for (const endereco of enderecos) {
    destinos.push(await obterCoordenadasParada(endereco));
  }
  const distanciaKm = await calcularDistanciaRota(coleta, destinos);
  return { destinos, distanciaKm };
}

module.exports = {
  ErroRota,
  calcularRotaEntrega,
};
