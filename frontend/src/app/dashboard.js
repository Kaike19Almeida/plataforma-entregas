"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "./dashboard.module.css";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
const STATUS_LABELS = {
  pendente: "Pendente",
  procurando_entregador: "Buscando entregador",
  em_andamento: "Em andamento",
  coletada: "Pedido coletado",
  entregue: "Entregue",
  cancelada: "Cancelada",
};

async function requisitar(caminho, opcoes = {}) {
  const token = window.localStorage.getItem("token");
  const resposta = await fetch(`${API_URL}${caminho}`, {
    ...opcoes,
    headers: {
      ...(opcoes.body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${token}`,
      ...opcoes.headers,
    },
  });
  const dados = await resposta.json();
  if (!resposta.ok) {
    throw new Error(dados.mensagem || "Não foi possível concluir a operação.");
  }
  return dados;
}

function obterLocalizacao() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Este navegador não oferece acesso à localização."));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({
        latitude: coords.latitude,
        longitude: coords.longitude,
      }),
      (erro) => {
        const mensagens = {
          1: "Permita o acesso à localização no navegador para continuar.",
          2: "Não foi possível determinar sua localização. Tente novamente.",
          3: "A localização demorou demais para responder. Tente novamente.",
        };
        reject(new Error(mensagens[erro.code] || "Não foi possível obter sua localização."));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
    );
  });
}

function formatarMoeda(valor) {
  return Number(valor || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function formatarDistancia(valor) {
  return `${Number(valor || 0).toLocaleString("pt-BR", {
    maximumFractionDigits: 2,
  })} km`;
}

export default function Dashboard({ usuario, perfilInicial, onSair }) {
  const [perfil, setPerfil] = useState(perfilInicial);
  const [entregas, setEntregas] = useState([]);
  const [ofertas, setOfertas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [ocupado, setOcupado] = useState("");
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [latitudeDestino, setLatitudeDestino] = useState("");
  const [longitudeDestino, setLongitudeDestino] = useState("");
  const [capturandoDestino, setCapturandoDestino] = useState(false);
  const [erroGpsDestino, setErroGpsDestino] = useState("");

  const entregador = usuario.tipo === "entregador";

  const atualizarPainel = useCallback(async () => {
    if (usuario.tipo === "admin") {
      setCarregando(false);
      return;
    }

    setErro("");
    try {
      if (usuario.tipo === "estabelecimento") {
        const dados = await requisitar("/api/entregas");
        setEntregas(dados.entregas);
      } else {
        const [dadosPerfil, dadosOfertas, dadosEntregas] = await Promise.all([
          requisitar("/api/entregadores/me"),
          requisitar("/api/entregadores/ofertas"),
          requisitar("/api/entregas"),
        ]);
        setPerfil(dadosPerfil.entregador);
        setOfertas(dadosOfertas.ofertas);
        setEntregas(dadosEntregas.entregas);
      }
    } catch (erroRequisicao) {
      setErro(erroRequisicao.message);
    } finally {
      setCarregando(false);
    }
  }, [usuario.tipo]);

  useEffect(() => {
    const primeiraAtualizacao = window.setTimeout(atualizarPainel, 0);
    const intervalo = window.setInterval(atualizarPainel, 20000);
    return () => {
      window.clearTimeout(primeiraAtualizacao);
      window.clearInterval(intervalo);
    };
  }, [atualizarPainel]);

  async function executarAcao(chave, acao, sucesso) {
    setOcupado(chave);
    setErro("");
    setMensagem("");
    try {
      await acao();
      setMensagem(sucesso);
      await atualizarPainel();
    } catch (erroAcao) {
      setErro(erroAcao.message);
    } finally {
      setOcupado("");
    }
  }

  async function atualizarLocalizacao() {
    await executarAcao(
      "localizacao",
      async () => {
        const localizacao = await obterLocalizacao();
        const caminho = entregador
          ? "/api/entregadores/me/localizacao"
          : "/api/estabelecimentos/me";
        const dados = await requisitar(caminho, {
          method: "PATCH",
          body: JSON.stringify(localizacao),
        });
        if (entregador) {
          setPerfil((atual) => ({ ...atual, ...localizacao }));
        } else {
          setPerfil(dados.estabelecimento);
        }
      },
      "Localização atualizada."
    );
  }

  async function alterarDisponibilidade() {
    const disponivel = !Boolean(Number(perfil.disponivel));
    await executarAcao(
      "disponibilidade",
      async () => {
        const dados = await requisitar("/api/entregadores/me/disponibilidade", {
          method: "PATCH",
          body: JSON.stringify({ disponivel }),
        });
        setPerfil((atual) => ({ ...atual, disponivel: dados.disponivel }));
      },
      disponivel ? "Você está disponível para receber ofertas." : "Você ficará indisponível."
    );
  }

  async function criarEntrega(evento) {
    evento.preventDefault();
    const elementoFormulario = evento.currentTarget;
    const formulario = new FormData(elementoFormulario);
    if (!latitudeDestino || !longitudeDestino) {
      setErro("Informe a localização do destino pelo GPS ou pelas coordenadas manuais.");
      return;
    }

    const corpo = {
      cliente_nome: formulario.get("cliente_nome"),
      cliente_telefone: formulario.get("cliente_telefone") || null,
      endereco_entrega: formulario.get("endereco_entrega"),
      entrega_latitude: Number(latitudeDestino),
      entrega_longitude: Number(longitudeDestino),
    };

    await executarAcao(
      "criar-entrega",
      async () => {
        await requisitar("/api/entregas", {
          method: "POST",
          body: JSON.stringify(corpo),
        });
        elementoFormulario.reset();
        setLatitudeDestino("");
        setLongitudeDestino("");
        setErroGpsDestino("");
      },
      "Entrega criada. Confira o status na lista abaixo."
    );
  }

  async function capturarGpsDestino() {
    setCapturandoDestino(true);
    setErroGpsDestino("");
    try {
      const localizacao = await obterLocalizacao();
      setLatitudeDestino(String(localizacao.latitude));
      setLongitudeDestino(String(localizacao.longitude));
    } catch (erroLocalizacao) {
      setErroGpsDestino(erroLocalizacao.message);
    } finally {
      setCapturandoDestino(false);
    }
  }

  async function responderOferta(oferta, aceitar) {
    const acao = aceitar ? "aceitar" : "recusar";
    await executarAcao(
      `oferta-${oferta.oferta_id}`,
      () => requisitar(`/api/entregadores/ofertas/${oferta.oferta_id}/${acao}`, {
        method: "POST",
      }),
      aceitar ? "Oferta aceita. A entrega aparecerá em suas entregas." : "Oferta recusada."
    );
  }

  async function atualizarStatus(entrega, status) {
    await executarAcao(
      `status-${entrega.id}`,
      () => requisitar(`/api/entregas/${entrega.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }),
      `Status atualizado: ${STATUS_LABELS[status]}.`
    );
  }

  async function buscarEntregador(entrega) {
    await executarAcao(
      `buscar-${entrega.id}`,
      () => requisitar(`/api/entregas/${entrega.id}/buscar-entregador`, {
        method: "POST",
      }),
      "Busca por entregador atualizada."
    );
  }

  async function cancelarEntrega(entrega) {
    await executarAcao(
      `cancelar-${entrega.id}`,
      () => requisitar(`/api/entregas/${entrega.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: "cancelada" }),
      }),
      "Entrega cancelada."
    );
  }

  const localizacaoCompleta =
    perfil?.latitude !== null && perfil?.latitude !== undefined &&
    perfil?.longitude !== null && perfil?.longitude !== undefined;

  return (
    <div className={styles.dashboard}>
      <header className={styles.header}>
        <div>
          <span className={styles.brand}>RC</span>
          <div>
            <strong>Rota Conecta</strong>
            <span>{entregador ? "Área do entregador" : usuario.tipo === "admin" ? "Administração" : "Área do estabelecimento"}</span>
          </div>
        </div>
        <div className={styles.userActions}>
          <span>Olá, {usuario.nome}</span>
          <button type="button" onClick={onSair}>Sair</button>
        </div>
      </header>

      {usuario.tipo === "admin" ? (
        <section className={styles.panel}>
          <p className={styles.eyebrow}>PAINEL ADMINISTRATIVO</p>
          <h1>Olá, {usuario.nome}.</h1>
          <p>As ferramentas de administração ainda não estão disponíveis nesta etapa.</p>
        </section>
      ) : (
        <>
          <section className={styles.welcome}>
            <div>
              <p className={styles.eyebrow}>PAINEL DE OPERAÇÃO</p>
              <h1>{entregador ? "Suas ofertas e entregas" : `Olá, ${perfil.nome_fantasia}`}</h1>
              <p>
                {entregador
                  ? "Acompanhe ofertas próximas e atualize o andamento dos pedidos."
                  : "Crie pedidos de entrega e acompanhe cada etapa."}
              </p>
            </div>
            <button
              className={styles.refreshButton}
              disabled={carregando}
              onClick={atualizarPainel}
              type="button"
            >
              {carregando ? "Atualizando..." : "Atualizar"}
            </button>
          </section>

          <div className={styles.noticeArea} aria-live="polite">
            {erro && <p className={styles.error} role="alert">{erro}</p>}
            {mensagem && <p className={styles.message} role="status">{mensagem}</p>}
          </div>

          <section className={styles.panel}>
            <div className={styles.panelTitle}>
              <div>
                <h2>{entregador ? "Disponibilidade e localização" : "Local de coleta"}</h2>
                <p>
                  {entregador
                    ? localizacaoCompleta
                      ? "Sua localização está configurada."
                      : "Atualize sua localização antes de ficar disponível."
                    : localizacaoCompleta
                      ? perfil.endereco
                      : "Informe sua localização para calcular rotas e preços das entregas."}
                </p>
              </div>
              <button
                className={styles.secondaryButton}
                disabled={ocupado === "localizacao"}
                onClick={atualizarLocalizacao}
                type="button"
              >
                {ocupado === "localizacao" ? "Obtendo localização..." : "Usar minha localização"}
              </button>
            </div>
            {localizacaoCompleta && (
              <p className={styles.coordinates}>
                Coordenadas: {Number(perfil.latitude).toFixed(5)}, {Number(perfil.longitude).toFixed(5)}
              </p>
            )}
            {entregador && (
              <div className={styles.availability}>
                <span>
                  Status: <strong>{Boolean(Number(perfil.disponivel)) ? "Disponível" : "Indisponível"}</strong>
                </span>
                <button
                  className={Boolean(Number(perfil.disponivel)) ? styles.secondaryButton : styles.primaryButton}
                  disabled={ocupado === "disponibilidade" || !localizacaoCompleta}
                  onClick={alterarDisponibilidade}
                  type="button"
                >
                  {ocupado === "disponibilidade"
                    ? "Salvando..."
                    : Boolean(Number(perfil.disponivel))
                      ? "Ficar indisponível"
                      : "Ficar disponível"}
                </button>
              </div>
            )}
          </section>

          {!entregador && (
            <section className={styles.panel}>
              <div className={styles.panelTitle}>
                <div>
                  <h2>Nova entrega</h2>
                  <p>Informe o destino. O valor será calculado automaticamente.</p>
                </div>
              </div>
              {!localizacaoCompleta && (
                <p className={styles.tip}>
                  Antes de criar o primeiro pedido, clique em “Usar minha localização” acima.
                </p>
              )}
              <form className={styles.form} onSubmit={criarEntrega}>
                <label htmlFor="cliente_nome">Nome do cliente</label>
                <input id="cliente_nome" maxLength={120} name="cliente_nome" required />
                <label htmlFor="cliente_telefone">Telefone do cliente (opcional)</label>
                <input id="cliente_telefone" maxLength={20} name="cliente_telefone" type="tel" />
                <label htmlFor="endereco_entrega">Endereço de entrega</label>
                <input id="endereco_entrega" maxLength={255} name="endereco_entrega" required />
                <div className={styles.destinationLocation}>
                  <div>
                    <strong>Localização do destino</strong>
                    <p>
                      Use esta opção apenas se você estiver no endereço de entrega. O GPS localiza o aparelho, não o cliente automaticamente.
                    </p>
                  </div>
                  <button
                    className={styles.secondaryButton}
                    disabled={capturandoDestino}
                    onClick={capturarGpsDestino}
                    type="button"
                  >
                    {capturandoDestino ? "Obtendo localização..." : "Usar localização do dispositivo"}
                  </button>
                  {latitudeDestino && longitudeDestino && (
                    <p className={styles.gpsSuccess} role="status">
                      Localização do destino capturada. Se não estiver no destino, informe as coordenadas manualmente.
                    </p>
                  )}
                  {erroGpsDestino && (
                    <p className={styles.error} role="alert">{erroGpsDestino}</p>
                  )}
                </div>
                <details className={styles.manualCoordinates}>
                  <summary>Inserir coordenadas manualmente</summary>
                  <div className={styles.coordinateFields}>
                    <div>
                      <label htmlFor="entrega_latitude">Latitude do destino</label>
                      <input
                        id="entrega_latitude"
                        max={90}
                        min={-90}
                        name="entrega_latitude"
                        onChange={(evento) => setLatitudeDestino(evento.target.value)}
                        placeholder="-23.55052"
                        step="any"
                        type="number"
                        value={latitudeDestino}
                      />
                    </div>
                    <div>
                      <label htmlFor="entrega_longitude">Longitude do destino</label>
                      <input
                        id="entrega_longitude"
                        max={180}
                        min={-180}
                        name="entrega_longitude"
                        onChange={(evento) => setLongitudeDestino(evento.target.value)}
                        placeholder="-46.63331"
                        step="any"
                        type="number"
                        value={longitudeDestino}
                      />
                    </div>
                  </div>
                </details>
                <button
                  className={styles.primaryButton}
                  disabled={ocupado === "criar-entrega" || !localizacaoCompleta}
                  type="submit"
                >
                  {ocupado === "criar-entrega" ? "Criando entrega..." : "Criar entrega"}
                </button>
              </form>
            </section>
          )}

          {entregador && (
            <section className={styles.panel}>
              <div className={styles.panelTitle}>
                <div>
                  <h2>Ofertas recebidas</h2>
                  <p>{ofertas.length ? `${ofertas.length} oferta(s) aguardando sua resposta.` : "As novas ofertas aparecerão aqui."}</p>
                </div>
              </div>
              {ofertas.length ? (
                <div className={styles.list}>
                  {ofertas.map((oferta) => (
                    <article className={styles.delivery} key={oferta.oferta_id}>
                      <div className={styles.deliveryTop}>
                        <strong>Entrega #{oferta.entrega_id}</strong>
                        <span className={styles.amount}>{formatarMoeda(oferta.valor_entregador)}</span>
                      </div>
                      <p><strong>Coleta:</strong> {oferta.endereco_coleta}</p>
                      <p><strong>Destino:</strong> {oferta.endereco_entrega}</p>
                      <p><strong>Distância:</strong> {formatarDistancia(oferta.distancia_km)}</p>
                      <div className={styles.actions}>
                        <button
                          className={styles.primaryButton}
                          disabled={ocupado === `oferta-${oferta.oferta_id}` || !Boolean(Number(perfil.disponivel))}
                          onClick={() => responderOferta(oferta, true)}
                          type="button"
                        >
                          Aceitar
                        </button>
                        <button
                          className={styles.secondaryButton}
                          disabled={ocupado === `oferta-${oferta.oferta_id}`}
                          onClick={() => responderOferta(oferta, false)}
                          type="button"
                        >
                          Recusar
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className={styles.empty}>Quando uma entrega próxima for oferecida, ela aparecerá aqui.</p>
              )}
            </section>
          )}

          <section className={styles.panel}>
            <div className={styles.panelTitle}>
              <div>
                <h2>{entregador ? "Minhas entregas" : "Entregas recentes"}</h2>
                <p>Os dados são atualizados automaticamente a cada 20 segundos.</p>
              </div>
            </div>
            {entregas.length ? (
              <div className={styles.list}>
                {entregas.map((entrega) => (
                  <article className={styles.delivery} key={entrega.id}>
                    <div className={styles.deliveryTop}>
                      <strong>Entrega #{entrega.id}</strong>
                      <span className={styles.status}>{STATUS_LABELS[entrega.status] || entrega.status}</span>
                    </div>
                    {entregador && <p><strong>Cliente:</strong> {entrega.cliente_nome}</p>}
                    {!entregador && <p><strong>Cliente:</strong> {entrega.cliente_nome}</p>}
                    <p><strong>Destino:</strong> {entrega.endereco_entrega}</p>
                    <p><strong>Distância:</strong> {formatarDistancia(entrega.distancia_km)}</p>
                    <p>
                      <strong>{entregador ? "Você recebe" : "Valor total"}:</strong>{" "}
                      {formatarMoeda(entregador ? entrega.valor_entregador : entrega.valor_total)}
                    </p>
                    {entregador && (entrega.status === "em_andamento" || entrega.status === "coletada") && (
                      <button
                        className={styles.primaryButton}
                        disabled={ocupado === `status-${entrega.id}`}
                        onClick={() => atualizarStatus(
                          entrega,
                          entrega.status === "em_andamento" ? "coletada" : "entregue"
                        )}
                        type="button"
                      >
                        {entrega.status === "em_andamento" ? "Confirmar coleta" : "Finalizar entrega"}
                      </button>
                    )}
                    {!entregador && entrega.status === "procurando_entregador" && (
                      <div className={styles.actions}>
                        <button
                          className={styles.primaryButton}
                          disabled={ocupado === `buscar-${entrega.id}`}
                          onClick={() => buscarEntregador(entrega)}
                          type="button"
                        >
                          Buscar entregador novamente
                        </button>
                        <button
                          className={styles.secondaryButton}
                          disabled={ocupado === `cancelar-${entrega.id}`}
                          onClick={() => cancelarEntrega(entrega)}
                          type="button"
                        >
                          Cancelar
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <p className={styles.empty}>
                {carregando ? "Carregando entregas..." : "Ainda não há entregas para mostrar."}
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
