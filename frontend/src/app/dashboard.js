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
const PERIODOS_ADMIN = [
  { valor: "15", rotulo: "15 minutos" },
  { valor: "30", rotulo: "30 minutos" },
  { valor: "60", rotulo: "1 hora" },
  { valor: "120", rotulo: "2 horas" },
  { valor: "180", rotulo: "3 horas" },
  { valor: "240", rotulo: "4 horas" },
  { valor: "todos", rotulo: "Todo o histórico carregado" },
];
const TIPOS_OCORRENCIA = {
  cliente_ausente: "Cliente ausente",
  endereco_incorreto: "Endereço incorreto",
  pedido_danificado: "Pedido danificado",
  problema_codigo: "Problema com PIN",
  problema_pagamento: "Problema com pagamento",
  outro: "Outro",
};
const STATUS_OCORRENCIA = {
  aberta: "Aberta",
  em_analise: "Em análise",
  resolvida: "Resolvida",
};
const STATUS_SUPORTE = {
  aberta: "Aberta",
  respondida: "Respondida",
  encerrada: "Encerrada",
};
const LINHAS_POR_PAGINA = 30;
const TIPOS_USUARIO_ADMIN = {
  estabelecimento: "Loja",
  entregador: "Motoboy",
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

async function selecionarConversa(conversa) {
  setConversaAtiva(conversa);
  setMensagensSuporte([]);
  setMensagemSuporte("");
  setErro("");
  try {
    const dados = await requisitar(`/api/suporte/${conversa.id}/mensagens`);
    setMensagensSuporte(dados.mensagens);
  } catch (erroRequisicao) {
    setErro(erroRequisicao.message);
  }
}

async function abrirConversa(evento) {
  evento.preventDefault();
  const formulario = evento.currentTarget;
  await executarAcao(
    "abrir-conversa-suporte",
    async () => {
      const dados = await requisitar("/api/suporte", {
        method: "POST",
        body: JSON.stringify({
          ...novaConversa,
          entrega_id: novaConversa.entrega_id || null,
        }),
      });
      const conversa = {
        id: dados.conversa_id,
        assunto: novaConversa.assunto.trim(),
        entrega_id: novaConversa.entrega_id || null,
        status: "aberta",
      };
      setNovaConversa({ assunto: "", mensagem: "", entrega_id: "" });
      formulario.reset();
      await selecionarConversa(conversa);
    },
    "Conversa enviada ao suporte."
  );
}

async function enviarMensagemSuporte(evento) {
  evento.preventDefault();
  if (!conversaAtiva) {
    return;
  }
  const textoMensagem = mensagemSuporte;
  await executarAcao(
    `mensagem-suporte-${conversaAtiva.id}`,
    async () => {
      await requisitar(`/api/suporte/${conversaAtiva.id}/mensagens`, {
        method: "POST",
        body: JSON.stringify({ mensagem: textoMensagem }),
      });
      setMensagemSuporte("");
      const dados = await requisitar(`/api/suporte/${conversaAtiva.id}/mensagens`);
      setMensagensSuporte(dados.mensagens);
    },
    "Mensagem enviada."
  );
}

async function encerrarConversa(conversa) {
  await executarAcao(
    `encerrar-suporte-${conversa.id}`,
    async () => {
      await requisitar(`/api/suporte/${conversa.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: "encerrada" }),
      });
      setConversaAtiva((atual) => atual?.id === conversa.id
        ? { ...atual, status: "encerrada" }
        : atual);
    },
    "Conversa encerrada."
  );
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

function formatarDataHora(valor) {
  if (valor === null || valor === undefined || valor === "") {
    return "Data indisponível";
  }
  const data = new Date(valor);
  return Number.isNaN(data.getTime())
    ? "Data indisponível"
    : data.toLocaleString("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
    });
}

function linkWaze(endereco) {
  const parametros = new URLSearchParams({ q: endereco });
  return `https://waze.com/ul?${parametros.toString()}`;
}

function linkWhatsApp(telefone, entregaId) {
  const numero = String(telefone || "").replace(/\D/g, "");
  if (numero.length < 10 || numero.length > 13) {
    return null;
  }
  const numeroInternacional =
    numero.length <= 11 && !numero.startsWith("55") ? `55${numero}` : numero;
  const mensagem = encodeURIComponent(`Olá, estou falando sobre a entrega #${entregaId}.`);
  return `https://wa.me/${numeroInternacional}?text=${mensagem}`;
}

function decodificarChavePush(valor) {
  const padding = "=".repeat((4 - (valor.length % 4)) % 4);
  const base64 = `${valor.replace(/-/g, "+").replace(/_/g, "/")}${padding}`;
  const binario = window.atob(base64);
  return Uint8Array.from(binario, (caractere) => caractere.charCodeAt(0));
}

export default function Dashboard({ usuario, perfilInicial, onSair }) {
  const [perfil, setPerfil] = useState(perfilInicial);
  const [entregas, setEntregas] = useState([]);
  const [ofertas, setOfertas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [ocupado, setOcupado] = useState("");
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [atualizacaoAutomatica, setAtualizacaoAutomatica] = useState(true);
  const [periodoAdmin, setPeriodoAdmin] = useState("60");
  const [statusAdmin, setStatusAdmin] = useState("todos");
  const [paginaAdmin, setPaginaAdmin] = useState(1);
  const [agoraAdmin, setAgoraAdmin] = useState(null);
  const [paradas, setParadas] = useState([
    { cliente_nome: "", cliente_telefone: "", endereco: "" },
  ]);
  const [codigosConfirmacao, setCodigosConfirmacao] = useState({});
  const [codigosInformados, setCodigosInformados] = useState({});
  const [financeiro, setFinanceiro] = useState(null);
  const [ocorrencias, setOcorrencias] = useState([]);
  const [novaOcorrencia, setNovaOcorrencia] = useState({
    entrega_id: "",
    tipo: "outro",
    descricao: "",
  });
  const [resolucoes, setResolucoes] = useState({});
  const [secaoAtiva, setSecaoAtiva] = useState(
    usuario.tipo === "admin" ? "visao-geral" : "corridas"
  );
  const [resumoAdmin, setResumoAdmin] = useState(null);
  const [usuariosAdmin, setUsuariosAdmin] = useState([]);
  const [auditoriaAdmin, setAuditoriaAdmin] = useState([]);
  const [filtrosAdminRascunho, setFiltrosAdminRascunho] = useState({
    tipo: "todos",
    status: "todos",
    busca: "",
  });
  const [filtrosAdmin, setFiltrosAdmin] = useState({
    tipo: "todos",
    status: "todos",
    busca: "",
  });
  const [motivosAdmin, setMotivosAdmin] = useState({});
  const [cotacao, setCotacao] = useState(null);
  const [conversasSuporte, setConversasSuporte] = useState([]);
  const [conversaAtiva, setConversaAtiva] = useState(null);
  const [mensagensSuporte, setMensagensSuporte] = useState([]);
  const [mensagemSuporte, setMensagemSuporte] = useState("");
  const [novaConversa, setNovaConversa] = useState({
    assunto: "",
    mensagem: "",
    entrega_id: "",
  });
  const [pushConfigurado, setPushConfigurado] = useState(false);
  const [pushAtivo, setPushAtivo] = useState(false);
  const [pushOcupado, setPushOcupado] = useState(false);
  const [pushMensagem, setPushMensagem] = useState("");
  const entregador = usuario.tipo === "entregador";

  const atualizarPainel = useCallback(async () => {
    setErro("");
    try {
      if (usuario.tipo === "admin") {
        const parametros = new URLSearchParams(filtrosAdmin);
        const [
          dadosResumo,
          dadosUsuarios,
          dadosAuditoria,
          dadosEntregas,
          dadosOcorrencias,
          dadosSuporte,
        ] = await Promise.all([
          requisitar("/api/admin/resumo"),
          requisitar(`/api/admin/usuarios?${parametros.toString()}`),
          requisitar("/api/admin/auditoria"),
          requisitar("/api/entregas"),
          requisitar("/api/entregas/ocorrencias"),
          requisitar("/api/suporte"),
        ]);
        setResumoAdmin(dadosResumo);
        setUsuariosAdmin(dadosUsuarios.usuarios);
        setAuditoriaAdmin(dadosAuditoria.registros);
        setEntregas(dadosEntregas.entregas);
        setOcorrencias(dadosOcorrencias.ocorrencias);
        setConversasSuporte(dadosSuporte.conversas);
      } else {
        const requisicoes = [
          requisitar("/api/entregas"),
          requisitar("/api/entregas/financeiro/resumo"),
          requisitar("/api/entregas/ocorrencias"),
          requisitar("/api/suporte"),
        ];
        if (entregador) {
          requisicoes.push(
            requisitar("/api/entregadores/me"),
            requisitar("/api/entregadores/ofertas")
          );
        }
        const [
          dadosEntregas,
          dadosFinanceiro,
          dadosOcorrencias,
          dadosSuporte,
          dadosPerfil,
          dadosOfertas,
        ] =
          await Promise.all(requisicoes);
        setEntregas(dadosEntregas.entregas);
        setFinanceiro(dadosFinanceiro);
        setOcorrencias(dadosOcorrencias.ocorrencias);
        setConversasSuporte(dadosSuporte.conversas);
        if (entregador) {
          setPerfil(dadosPerfil.entregador);
          setOfertas(dadosOfertas.ofertas);
        }
      }
    } catch (erroRequisicao) {
      setErro(erroRequisicao.message);
    } finally {
      setCarregando(false);
    }
  }, [entregador, filtrosAdmin, usuario.tipo]);

  useEffect(() => {
    const primeiraAtualizacao = window.setTimeout(atualizarPainel, 0);
    const intervalo = usuario.tipo !== "admin" || atualizacaoAutomatica
      ? window.setInterval(atualizarPainel, 20000)
      : null;
    return () => {
      window.clearTimeout(primeiraAtualizacao);
      if (intervalo) {
        window.clearInterval(intervalo);
      }
    };
  }, [atualizarPainel, atualizacaoAutomatica, usuario.tipo]);

  useEffect(() => {
    if (usuario.tipo !== "admin") {
      return undefined;
    }

    const atualizarRelogio = () => setAgoraAdmin(Date.now());
    atualizarRelogio();
    const intervalo = window.setInterval(atualizarRelogio, 20000);
    return () => window.clearInterval(intervalo);
  }, [usuario.tipo]);

  useEffect(() => {
    if (!conversaAtiva || secaoAtiva !== "suporte") {
      return undefined;
    }
    let cancelado = false;
    async function atualizarMensagens() {
      try {
        const dados = await requisitar(`/api/suporte/${conversaAtiva.id}/mensagens`);
        if (!cancelado) {
          setMensagensSuporte(dados.mensagens);
        }
      } catch (erroRequisicao) {
        if (!cancelado) {
          setErro(erroRequisicao.message);
        }
      }
    }
    const intervalo = window.setInterval(atualizarMensagens, 10000);
    return () => {
      cancelado = true;
      window.clearInterval(intervalo);
    };
  }, [conversaAtiva, secaoAtiva]);

  useEffect(() => {
    if (!entregador) {
      return undefined;
    }

    let cancelado = false;
    async function verificarPush() {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        setPushMensagem("Este navegador não oferece notificações push.");
        return;
      }
      try {
        const configuracao = await requisitar("/api/notificacoes/config");
        if (cancelado) {
          return;
        }
        setPushConfigurado(configuracao.configurado);
        if (!configuracao.configurado) {
          setPushMensagem("O servidor ainda precisa configurar as chaves de notificações.");
          return;
        }
        const registro = await navigator.serviceWorker.register("/sw.js");
        const inscricao = await registro.pushManager.getSubscription();
        if (inscricao) {
          await requisitar("/api/notificacoes/inscricao", {
            method: "POST",
            body: JSON.stringify(inscricao),
          });
        }
        if (!cancelado) {
          setPushAtivo(Boolean(inscricao));
          setPushMensagem(
            inscricao
              ? "Este dispositivo está inscrito para receber avisos."
              : "Ative os avisos para receber novas ofertas com o site em segundo plano."
          );
        }
      } catch (erroPush) {
        if (!cancelado) {
          setPushMensagem(erroPush.message);
        }
      }
    }

    verificarPush();
    return () => {
      cancelado = true;
    };
  }, [entregador]);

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
          setCotacao(null);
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
    const corpo = {
      paradas: paradas.map((parada) => ({
        cliente_nome: parada.cliente_nome,
        cliente_telefone: parada.cliente_telefone || null,
        endereco: parada.endereco,
      })),
    };

    if (!cotacao) {
      await executarAcao(
        "calcular-orcamento",
        async () => {
          const dados = await requisitar("/api/entregas/orcamento", {
            method: "POST",
            body: JSON.stringify(corpo),
          });
          setCotacao(dados);
        },
        "Orçamento calculado. Confira a divisão e confirme a corrida."
      );
      return;
    }

    await executarAcao(
      "criar-entrega",
      async () => {
        const dados = await requisitar("/api/entregas", {
          method: "POST",
          body: JSON.stringify({
            ...corpo,
            cotacao_token: cotacao.cotacao_token,
          }),
        });
        setCodigosConfirmacao(Object.fromEntries(
          dados.entrega.codigos_confirmacao.map((item) => [item.parada_id, item.codigo])
        ));
        elementoFormulario.reset();
        setParadas([{ cliente_nome: "", cliente_telefone: "", endereco: "" }]);
        setCotacao(null);
      },
      "Entrega criada. Confira o status na lista abaixo."
    );
  }

  function atualizarParada(indice, campo, valor) {
    setCotacao(null);
    setParadas((atuais) => atuais.map((parada, posicao) =>
      posicao === indice ? { ...parada, [campo]: valor } : parada
    ));
  }

  function adicionarParada() {
    setCotacao(null);
    setParadas((atuais) => (
      atuais.length < 5
        ? [...atuais, { cliente_nome: "", cliente_telefone: "", endereco: "" }]
        : atuais
    ));
  }

  function removerParada(indice) {
    setCotacao(null);
    setParadas((atuais) => (
      atuais.length > 1 ? atuais.filter((_, posicao) => posicao !== indice) : atuais
    ));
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

  async function concluirParada(entrega, parada) {
    const codigo = codigosInformados[parada.id] || "";
    await executarAcao(
      `parada-${parada.id}`,
      async () => {
        await requisitar(`/api/entregas/${entrega.id}/paradas/${parada.id}/status`, {
          method: "PATCH",
          body: JSON.stringify({ status: "entregue", codigo }),
        });
        setCodigosInformados((atuais) => {
          const restantes = { ...atuais };
          delete restantes[parada.id];
          return restantes;
        });
      },
      `Destino de ${parada.cliente_nome} confirmado pelo código.`
    );
  }

  async function gerarCodigoParada(entrega, parada) {
    await executarAcao(
      `codigo-${parada.id}`,
      async () => {
        const dados = await requisitar(
          `/api/entregas/${entrega.id}/paradas/${parada.id}/codigo`,
          { method: "POST" }
        );
        setCodigosConfirmacao((atuais) => ({
          ...atuais,
          [parada.id]: dados.codigo,
        }));
      },
      `Código para ${parada.cliente_nome} gerado. Compartilhe-o diretamente com o cliente.`
    );
  }

  async function registrarPagamento(entrega, metodo) {
    await executarAcao(
      `pagamento-${entrega.id}`,
      () => requisitar(`/api/entregas/${entrega.id}/pagamento`, {
        method: "PATCH",
        body: JSON.stringify({ status: "pago", metodo }),
      }),
      `Repasse registrado como pago via ${metodo === "pix" ? "Pix" : "dinheiro"}.`
    );
  }

  async function reportarOcorrencia(evento) {
    evento.preventDefault();
    const formulario = evento.currentTarget;
    await executarAcao(
      "reportar-ocorrencia",
      async () => {
        await requisitar("/api/entregas/ocorrencias", {
          method: "POST",
          body: JSON.stringify({
            ...novaOcorrencia,
            entrega_id: Number(novaOcorrencia.entrega_id),
          }),
        });
        formulario.reset();
        setNovaOcorrencia({ entrega_id: "", tipo: "outro", descricao: "" });
      },
      "Problema enviado para análise da administração."
    );
  }

  async function atualizarOcorrencia(ocorrencia, status) {
    await executarAcao(
      `ocorrencia-${ocorrencia.id}`,
      () => requisitar(`/api/entregas/ocorrencias/${ocorrencia.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status,
          resolucao: status === "resolvida" ? resolucoes[ocorrencia.id] || "" : null,
        }),
      }),
      status === "resolvida" ? "Ocorrência marcada como resolvida." : "Ocorrência encaminhada para análise."
    );
    if (status === "resolvida") {
      setResolucoes((atuais) => {
        const restantes = { ...atuais };
        delete restantes[ocorrencia.id];
        return restantes;
      });
    }
  }

  async function ativarNotificacoes() {
    setPushOcupado(true);
    setPushMensagem("");
    try {
      if (!pushConfigurado) {
        throw new Error("As notificações ainda não foram configuradas no servidor.");
      }
      if (!window.isSecureContext) {
        throw new Error("Notificações exigem o site aberto em HTTPS.");
      }
      if (/iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone) {
        throw new Error("No iPhone, adicione o site à Tela de Início e abra por lá para ativar notificações.");
      }
      const permissao = await Notification.requestPermission();
      if (permissao !== "granted") {
        throw new Error("Permita notificações do Rota Conecta nas configurações do navegador.");
      }
      const configuracao = await requisitar("/api/notificacoes/config");
      const registro = await navigator.serviceWorker.register("/sw.js");
      const inscricao = await registro.pushManager.getSubscription()
        || await registro.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodificarChavePush(configuracao.chavePublica),
        });
      await requisitar("/api/notificacoes/inscricao", {
        method: "POST",
        body: JSON.stringify(inscricao),
      });
      setPushAtivo(true);
      setPushMensagem("Avisos ativados neste dispositivo.");
    } catch (erroPush) {
      setPushMensagem(erroPush.message);
    } finally {
      setPushOcupado(false);
    }
  }

  async function desativarNotificacoes() {
    setPushOcupado(true);
    setPushMensagem("");
    try {
      const registro = await navigator.serviceWorker.getRegistration("/sw.js");
      const inscricao = registro && await registro.pushManager.getSubscription();
      if (inscricao) {
        await requisitar("/api/notificacoes/inscricao", {
          method: "DELETE",
          body: JSON.stringify({ endpoint: inscricao.endpoint }),
        });
        await inscricao.unsubscribe();
      }
      setPushAtivo(false);
      setPushMensagem("Avisos desativados neste dispositivo.");
    } catch (erroPush) {
      setPushMensagem(erroPush.message);
    } finally {
      setPushOcupado(false);
    }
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

  function aplicarFiltrosAdmin(evento) {
    evento.preventDefault();
    setFiltrosAdmin({ ...filtrosAdminRascunho });
  }

  async function alterarStatusConta(conta) {
    const motivo = motivosAdmin[conta.id] || "";
    if (motivo.trim().length < 5 || motivo.trim().length > 300) {
      setErro("Informe o motivo da alteração com 5 a 300 caracteres.");
      return;
    }
    await executarAcao(
      `conta-admin-${conta.id}`,
      async () => {
        await requisitar(`/api/admin/usuarios/${conta.id}/status`, {
          method: "PATCH",
          body: JSON.stringify({
            ativo: !Boolean(Number(conta.ativo)),
            motivo,
          }),
        });
        setMotivosAdmin((atuais) => {
          const restantes = { ...atuais };
          delete restantes[conta.id];
          return restantes;
        });
      },
      Boolean(Number(conta.ativo)) ? "Conta bloqueada." : "Conta reativada."
    );
  }

  const localizacaoCompleta =
    perfil?.latitude !== null && perfil?.latitude !== undefined &&
    perfil?.longitude !== null && perfil?.longitude !== undefined;
  const entregasAdminFiltradas = usuario.tipo === "admin"
    ? entregas.filter((entrega) => {
      const correspondeStatus =
        statusAdmin === "todos" || entrega.status === statusAdmin;
      const periodoMinutos = Number(periodoAdmin);
      const criadoEm = new Date(entrega.criado_em).getTime();
      const correspondePeriodo =
        periodoAdmin === "todos" ||
        (agoraAdmin !== null && Number.isFinite(criadoEm) &&
          agoraAdmin >= criadoEm &&
          agoraAdmin - criadoEm <= periodoMinutos * 60 * 1000);
      return correspondeStatus && correspondePeriodo;
    })
    : [];
  const totalPaginasAdmin = Math.max(
    1,
    Math.ceil(entregasAdminFiltradas.length / LINHAS_POR_PAGINA)
  );
  const entregasPaginaAdmin = entregasAdminFiltradas.slice(
    (paginaAdmin - 1) * LINHAS_POR_PAGINA,
    paginaAdmin * LINHAS_POR_PAGINA
  );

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
        <>
          <section className={styles.welcome}>
            <div>
              <p className={styles.eyebrow}>PAINEL ADMINISTRATIVO</p>
              <h1>Administração da plataforma</h1>
              <p>Visão geral, gestão de lojas e motoboys e atendimento das conversas de suporte.</p>
            </div>
            <button
              className={styles.refreshButton}
              disabled={carregando}
              onClick={atualizarPainel}
              type="button"
            >
              {carregando ? "Atualizando..." : "Atualizar agora"}
            </button>
          </section>

          <div className={styles.noticeArea} aria-live="polite">
            {erro && <p className={styles.error} role="alert">{erro}</p>}
          </div>

          <nav className={styles.sectionNav} aria-label="Áreas de trabalho">
            {[
              ["visao-geral", "Visão geral"],
              ["contas", "Lojas e motoboys"],
              ["corridas", "Corridas"],
              ["suporte", "Suporte"],
              ["historico", "Histórico administrativo"],
            ].map(([valor, rotulo]) => (
              <button
                aria-current={secaoAtiva === valor ? "page" : undefined}
                className={secaoAtiva === valor ? styles.sectionActive : ""}
                key={valor}
                onClick={() => setSecaoAtiva(valor)}
                type="button"
              >
                {rotulo}
                {valor === "suporte" && conversasSuporte.some((conversa) => conversa.status === "aberta") && (
                  <span className={styles.sectionCount}>!</span>
                )}
              </button>
            ))}
          </nav>

          <section className={styles.panel} hidden={secaoAtiva !== "visao-geral"}>
            <div className={styles.panelTitle}>
              <div>
                <h2>Resumo da plataforma</h2>
                <p>Contas cadastradas, operação de entregas e chamados de suporte.</p>
              </div>
            </div>
            <div className={styles.adminCards}>
              {[
                ["Lojas cadastradas", resumoAdmin?.contas?.lojas],
                ["Lojas ativas", resumoAdmin?.contas?.lojas_ativas],
                ["Motoboys cadastrados", resumoAdmin?.contas?.motoboys],
                ["Motoboys ativos", resumoAdmin?.contas?.motoboys_ativos],
                ["Corridas em andamento", resumoAdmin?.corridas?.em_andamento],
                ["Chamados abertos", resumoAdmin?.suporte?.abertas],
              ].map(([titulo, valor]) => (
                <article className={styles.adminCard} key={titulo}>
                  <span>{titulo}</span>
                  <strong>{valor === undefined || valor === null ? "—" : Number(valor).toLocaleString("pt-BR")}</strong>
                </article>
              ))}
            </div>
            {resumoAdmin && (
              <p className={styles.tableSummary}>
                Lojas bloqueadas: {Number(resumoAdmin.contas.lojas_bloqueadas || 0).toLocaleString("pt-BR")} ·{" "}
                Motoboys bloqueados: {Number(resumoAdmin.contas.motoboys_bloqueados || 0).toLocaleString("pt-BR")} ·{" "}
                Corridas totais: {Number(resumoAdmin.corridas.total || 0).toLocaleString("pt-BR")} ·{" "}
                Concluídas: {Number(resumoAdmin.corridas.concluidas || 0).toLocaleString("pt-BR")} ·{" "}
                Canceladas: {Number(resumoAdmin.corridas.canceladas || 0).toLocaleString("pt-BR")}
              </p>
            )}
          </section>

          <section className={`${styles.panel} ${styles.adminPanel}`} hidden={secaoAtiva !== "contas"}>
            <form className={styles.adminToolbar} onSubmit={aplicarFiltrosAdmin}>
              <label>
                <span>Tipo de conta</span>
                <select
                  onChange={(evento) => setFiltrosAdminRascunho((atual) => ({ ...atual, tipo: evento.target.value }))}
                  value={filtrosAdminRascunho.tipo}
                >
                  <option value="todos">Lojas e motoboys</option>
                  <option value="estabelecimento">Lojas</option>
                  <option value="entregador">Motoboys</option>
                </select>
              </label>
              <label>
                <span>Situação</span>
                <select
                  onChange={(evento) => setFiltrosAdminRascunho((atual) => ({ ...atual, status: evento.target.value }))}
                  value={filtrosAdminRascunho.status}
                >
                  <option value="todos">Todas</option>
                  <option value="ativos">Ativas</option>
                  <option value="bloqueados">Bloqueadas</option>
                </select>
              </label>
              <label className={styles.adminSearch}>
                <span>Buscar por nome, e-mail, telefone ou perfil</span>
                <input
                  maxLength={150}
                  onChange={(evento) => setFiltrosAdminRascunho((atual) => ({ ...atual, busca: evento.target.value }))}
                  value={filtrosAdminRascunho.busca}
                />
              </label>
              <button className={styles.primaryButton} disabled={carregando} type="submit">
                Filtrar contas
              </button>
            </form>

            <p className={styles.tableSummary}>
              Exibindo até 200 contas por consulta. Motivos de bloqueio e reativação ficam registrados no histórico.
            </p>
            <div className={styles.tableScroll}>
              <table className={styles.adminTable}>
                <thead>
                  <tr>
                    <th scope="col">Conta</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Perfil</th>
                    <th scope="col">Cadastro</th>
                    <th scope="col">Situação</th>
                    <th scope="col">Motivo obrigatório</th>
                    <th scope="col">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {usuariosAdmin.map((conta) => {
                    const ativa = Boolean(Number(conta.ativo));
                    const chaveAcao = `conta-admin-${conta.id}`;
                    return (
                      <tr key={conta.id}>
                        <td>
                          <strong>{conta.nome}</strong>
                          <small>{conta.email}</small>
                          <small>{conta.telefone || "Sem telefone"}</small>
                        </td>
                        <td>{TIPOS_USUARIO_ADMIN[conta.tipo]}</td>
                        <td>
                          {conta.tipo === "estabelecimento" ? (
                            <>
                              <strong>{conta.nome_fantasia || "Perfil não cadastrado"}</strong>
                              {conta.endereco && <small>{conta.endereco}</small>}
                            </>
                          ) : (
                            <>
                              <strong>{conta.tipo_veiculo || "Perfil não cadastrado"}</strong>
                              <small>{conta.placa ? `Placa: ${conta.placa}` : "Sem placa informada"}</small>
                              {conta.tipo_veiculo && (
                                <small>{Boolean(Number(conta.disponivel)) ? "Disponível para ofertas" : "Indisponível"}</small>
                              )}
                            </>
                          )}
                        </td>
                        <td>{formatarDataHora(conta.criado_em)}</td>
                        <td>
                          <span className={`${styles.statusBadge} ${ativa ? styles.status_entregue : styles.status_cancelada}`}>
                            {ativa ? "Ativa" : "Bloqueada"}
                          </span>
                        </td>
                        <td>
                          <input
                            aria-label={`Motivo para ${ativa ? "bloquear" : "reativar"} ${conta.nome}`}
                            className={styles.adminReason}
                            maxLength={300}
                            onChange={(evento) => setMotivosAdmin((atual) => ({
                              ...atual,
                              [conta.id]: evento.target.value,
                            }))}
                            placeholder="Mínimo 5 caracteres"
                            value={motivosAdmin[conta.id] || ""}
                          />
                        </td>
                        <td>
                          <button
                            className={ativa ? styles.secondaryButton : styles.primaryButton}
                            disabled={ocupado === chaveAcao}
                            onClick={() => alterarStatusConta(conta)}
                            type="button"
                          >
                            {ocupado === chaveAcao ? "Salvando..." : ativa ? "Bloquear" : "Reativar"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {!usuariosAdmin.length && (
                    <tr>
                      <td className={styles.tableEmpty} colSpan={7}>
                        {carregando ? "Carregando contas..." : "Nenhuma loja ou motoboy encontrado."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className={`${styles.panel} ${styles.adminPanel}`} hidden={secaoAtiva !== "historico"}>
            <div className={styles.panelTitle}>
              <div>
                <h2>Histórico administrativo</h2>
                <p>Alterações de situação de contas, com administrador, data e motivo.</p>
              </div>
            </div>
            <div className={styles.tableScroll}>
              <table className={styles.adminTable}>
                <thead>
                  <tr>
                    <th scope="col">Quando</th>
                    <th scope="col">Administrador</th>
                    <th scope="col">Conta alterada</th>
                    <th scope="col">Ação</th>
                    <th scope="col">Motivo</th>
                  </tr>
                </thead>
                <tbody>
                  {auditoriaAdmin.map((registro) => (
                    <tr key={registro.id}>
                      <td>{formatarDataHora(registro.criado_em)}</td>
                      <td>{registro.administrador_email_snapshot}</td>
                      <td>
                        <strong>{registro.usuario_nome_snapshot}</strong>
                        <small>{registro.usuario_email_snapshot} · {TIPOS_USUARIO_ADMIN[registro.tipo_usuario]}</small>
                      </td>
                      <td>{registro.acao === "bloqueio" ? "Bloqueio" : "Reativação"}</td>
                      <td>{registro.motivo}</td>
                    </tr>
                  ))}
                  {!auditoriaAdmin.length && (
                    <tr>
                      <td className={styles.tableEmpty} colSpan={5}>
                        {carregando ? "Carregando histórico..." : "Nenhuma alteração administrativa registrada."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className={`${styles.panel} ${styles.adminPanel}`} hidden={secaoAtiva !== "corridas"}>
            <div className={styles.adminToolbar}>
              <label>
                <span>Período</span>
                <select
                  onChange={(evento) => {
                    setPeriodoAdmin(evento.target.value);
                    setPaginaAdmin(1);
                  }}
                  value={periodoAdmin}
                >
                  {PERIODOS_ADMIN.map((periodo) => (
                    <option key={periodo.valor} value={periodo.valor}>
                      {periodo.rotulo}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Status</span>
                <select
                  onChange={(evento) => {
                    setStatusAdmin(evento.target.value);
                    setPaginaAdmin(1);
                  }}
                  value={statusAdmin}
                >
                  <option value="todos">Todos os status</option>
                  {Object.entries(STATUS_LABELS).map(([valor, rotulo]) => (
                    <option key={valor} value={valor}>{rotulo}</option>
                  ))}
                </select>
              </label>
              <label className={styles.autoRefresh}>
                <input
                  checked={atualizacaoAutomatica}
                  onChange={(evento) => setAtualizacaoAutomatica(evento.target.checked)}
                  type="checkbox"
                />
                <span>Atualizar automaticamente</span>
              </label>
            </div>

            <p className={styles.tableSummary} aria-live="polite">
              Exibindo {entregasAdminFiltradas.length} entrega(s) filtrada(s);
              {" "}a consulta carrega até 100 registros recentes.
            </p>

            <div className={styles.tableScroll}>
              <table className={styles.adminTable}>
                <thead>
                  <tr>
                    <th scope="col">Quando</th>
                    <th scope="col">Status</th>
                    <th scope="col">Nº da entrega</th>
                    <th scope="col">Solicitante</th>
                    <th scope="col">Entregador</th>
                    <th scope="col">Repasse</th>
                  </tr>
                </thead>
                <tbody>
                  {entregasPaginaAdmin.map((entrega) => (
                    <tr key={entrega.id}>
                      <td>{formatarDataHora(entrega.criado_em)}</td>
                      <td>
                        <span className={`${styles.statusBadge} ${styles[`status_${entrega.status}`] || ""}`}>
                          {STATUS_LABELS[entrega.status] || entrega.status}
                        </span>
                      </td>
                      <td>#{entrega.id}</td>
                      <td>{entrega.nome_fantasia}</td>
                      <td>{entrega.entregador_nome || "—"}</td>
                      <td>
                        {formatarMoeda(entrega.valor_entregador)} —{" "}
                        {entrega.pagamento_entregador_status === "pago"
                          ? "Registrado como pago"
                          : "Pendente"}
                      </td>
                    </tr>
                  ))}
                  {!entregasPaginaAdmin.length && (
                    <tr>
                      <td className={styles.tableEmpty} colSpan={6}>
                        {carregando
                          ? "Carregando entregas..."
                          : "Nenhuma entrega encontrada para esses filtros."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className={styles.tablePagination}>
              <span>
                {entregasAdminFiltradas.length
                  ? `Página ${paginaAdmin} de ${totalPaginasAdmin}`
                  : "Sem resultados"}
              </span>
              <div>
                <button
                  className={styles.refreshButton}
                  disabled={paginaAdmin <= 1}
                  onClick={() => setPaginaAdmin((pagina) => pagina - 1)}
                  type="button"
                >
                  Anterior
                </button>
                <button
                  className={styles.refreshButton}
                  disabled={paginaAdmin >= totalPaginasAdmin}
                  onClick={() => setPaginaAdmin((pagina) => pagina + 1)}
                  type="button"
                >
                  Próxima
                </button>
              </div>
            </div>
          </section>

          <section className={styles.panel} hidden={secaoAtiva !== "suporte"}>
            <div className={styles.panelTitle}>
              <div>
                <h2>Problemas reportados</h2>
                <p>Acompanhe os relatos enviados por estabelecimentos e entregadores.</p>
              </div>
            </div>
            {ocorrencias.length ? (
              <div className={styles.list}>
                {ocorrencias.map((ocorrencia) => (
                  <article className={styles.delivery} key={ocorrencia.id}>
                    <div className={styles.deliveryTop}>
                      <strong>
                        Entrega #{ocorrencia.entrega_id} · {TIPOS_OCORRENCIA[ocorrencia.tipo]}
                      </strong>
                      <span className={styles.status}>{STATUS_OCORRENCIA[ocorrencia.status]}</span>
                    </div>
                    <p><strong>Quem reportou:</strong> {ocorrencia.autor_nome || "Conta removida"}</p>
                    <p><strong>Estabelecimento:</strong> {ocorrencia.nome_fantasia}</p>
                    <p><strong>Relato:</strong> {ocorrencia.descricao}</p>
                    <p><strong>Enviado:</strong> {formatarDataHora(ocorrencia.criada_em)}</p>
                    {ocorrencia.resolucao && <p><strong>Resolução:</strong> {ocorrencia.resolucao}</p>}
                    {ocorrencia.status !== "resolvida" && (
                      <div className={styles.issueActions}>
                        <button
                          className={styles.secondaryButton}
                          disabled={ocupado === `ocorrencia-${ocorrencia.id}`}
                          onClick={() => atualizarOcorrencia(ocorrencia, "em_analise")}
                          type="button"
                        >
                          Marcar em análise
                        </button>
                        <label className={styles.issueResolution}>
                          Resolução
                          <input
                            maxLength={500}
                            onChange={(evento) => setResolucoes((atuais) => ({
                              ...atuais,
                              [ocorrencia.id]: evento.target.value,
                            }))}
                            value={resolucoes[ocorrencia.id] || ""}
                          />
                        </label>
                        <button
                          className={styles.primaryButton}
                          disabled={
                            ocupado === `ocorrencia-${ocorrencia.id}` ||
                            !(resolucoes[ocorrencia.id] || "").trim()
                          }
                          onClick={() => atualizarOcorrencia(ocorrencia, "resolvida")}
                          type="button"
                        >
                          Registrar resolução
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <p className={styles.empty}>Nenhum problema foi reportado.</p>
            )}
          </section>
          <section className={styles.panel} hidden={secaoAtiva !== "suporte"}>
            <div className={styles.panelTitle}>
              <div>
                <h2>Conversas de suporte</h2>
                <p>Responda os estabelecimentos e entregadores em chamados privados.</p>
              </div>
            </div>
            {conversasSuporte.length ? (
              <div className={styles.supportLayout}>
                <div className={styles.supportList}>
                  {conversasSuporte.map((conversa) => (
                    <button
                      aria-pressed={conversaAtiva?.id === conversa.id}
                      className={conversaAtiva?.id === conversa.id
                        ? styles.supportConversationActive
                        : styles.supportConversation}
                      key={conversa.id}
                      onClick={() => selecionarConversa(conversa)}
                      type="button"
                    >
                      <strong>{conversa.assunto}</strong>
                      <span>{conversa.solicitante_nome} · {STATUS_SUPORTE[conversa.status]}</span>
                      {conversa.entrega_id && <span>Corrida #{conversa.entrega_id}</span>}
                      <small>{conversa.ultima_mensagem}</small>
                    </button>
                  ))}
                </div>
                <div className={styles.supportThread}>
                  {conversaAtiva ? (
                    <>
                      <h3>{conversaAtiva.assunto}</h3>
                      <div className={styles.supportMessages} aria-live="polite">
                        {mensagensSuporte.map((item) => (
                          <article className={styles.supportMessage} key={item.id}>
                            <strong>{item.remetente_nome || "Conta removida"} · {item.remetente_tipo === "admin" ? "Suporte" : "Usuário"}</strong>
                            <p>{item.mensagem}</p>
                            <small>{formatarDataHora(item.criada_em)}</small>
                          </article>
                        ))}
                      </div>
                      {conversaAtiva.status !== "encerrada" && (
                        <form className={styles.supportReply} onSubmit={enviarMensagemSuporte}>
                          <textarea
                            maxLength={2000}
                            onChange={(evento) => setMensagemSuporte(evento.target.value)}
                            placeholder="Escreva uma resposta"
                            required
                            value={mensagemSuporte}
                          />
                          <div className={styles.actions}>
                            <button className={styles.primaryButton} type="submit">Responder</button>
                            <button
                              className={styles.secondaryButton}
                              disabled={ocupado === `encerrar-suporte-${conversaAtiva.id}`}
                              onClick={() => encerrarConversa(conversaAtiva)}
                              type="button"
                            >
                              Encerrar conversa
                            </button>
                          </div>
                        </form>
                      )}
                    </>
                  ) : (
                    <p className={styles.empty}>Selecione uma conversa para responder.</p>
                  )}
                </div>
              </div>
            ) : (
              <p className={styles.empty}>Nenhuma conversa de suporte foi aberta.</p>
            )}
          </section>
        </>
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

          <nav className={styles.sectionNav} aria-label="Áreas de trabalho">
            {[
              ["corridas", "Corridas"],
              ["financeiro", "Financeiro"],
              ["suporte", "Suporte"],
              ["perfil", "Perfil e localização"],
            ].map(([valor, rotulo]) => (
              <button
                aria-current={secaoAtiva === valor ? "page" : undefined}
                className={secaoAtiva === valor ? styles.sectionActive : ""}
                key={valor}
                onClick={() => setSecaoAtiva(valor)}
                type="button"
              >
                {rotulo}
                {valor === "suporte" && conversasSuporte.some((conversa) => conversa.status === "respondida") && (
                  <span className={styles.sectionCount}>!</span>
                )}
              </button>
            ))}
          </nav>

          <section className={styles.panel} hidden={secaoAtiva !== "financeiro"}>
            <div className={styles.panelTitle}>
              <div>
                <h2>Resumo financeiro das corridas concluídas</h2>
                <p>
                  {entregador
                    ? "Valores de repasse registrados pelo estabelecimento; confirme o recebimento diretamente."
                    : "Histórico de repasses dos entregadores, registrados após o pagamento direto."}
                </p>
              </div>
            </div>
            {financeiro && (
              <>
                <div className={styles.financeSummary}>
                  <div><span>Corridas concluídas</span><strong>{financeiro.resumo.corridas_concluidas}</strong></div>
                  {!entregador ? (
                    <>
                      <div><span>Taxa total</span><strong>{formatarMoeda(financeiro.resumo.valor_total_cobrado)}</strong></div>
                      <div><span>Repasse previsto aos motoboys</span><strong>{formatarMoeda(financeiro.resumo.valor_previsto)}</strong></div>
                      <div><span>Parte registrada pelo estabelecimento</span><strong>{formatarMoeda(financeiro.resumo.valor_estabelecimento)}</strong></div>
                    </>
                  ) : (
                    <>
                      <div><span>Previsto para você</span><strong>{formatarMoeda(financeiro.resumo.valor_previsto)}</strong></div>
                      <div><span>Registrado como pago</span><strong>{formatarMoeda(financeiro.resumo.valor_pago)}</strong></div>
                      <div><span>Pendente de acerto</span><strong>{formatarMoeda(financeiro.resumo.valor_pendente)}</strong></div>
                    </>
                  )}
                </div>
                <p className={styles.formHint}>{financeiro.aviso}</p>
                {financeiro.registros.length ? (
                  <div className={styles.tableScroll}>
                    <table className={styles.financeTable}>
                      <thead>
                        <tr>
                          <th>Concluída</th>
                          <th>Entrega</th>
                          {!entregador && <th>Estabelecimento</th>}
                          {!entregador && <th>Taxa total</th>}
                          <th>{entregador ? "Você recebe" : "Repasse ao motoboy"}</th>
                          {!entregador && <th>Parte do estabelecimento</th>}
                          <th>Acerto</th>
                        </tr>
                      </thead>
                      <tbody>
                        {financeiro.registros.map((registro) => (
                          <tr key={registro.id}>
                            <td>{formatarDataHora(registro.concluida_em)}</td>
                            <td>#{registro.id}</td>
                            {!entregador && <td>{registro.nome_fantasia}</td>}
                            {!entregador && <td>{formatarMoeda(registro.valor_total)}</td>}
                            <td>{formatarMoeda(registro.valor_entregador)}</td>
                            {!entregador && <td>{formatarMoeda(registro.valor_estabelecimento)}</td>}
                            <td>
                              {registro.pagamento_entregador_status === "pago"
                                ? `Pago via ${registro.pagamento_entregador_metodo === "pix" ? "Pix" : "dinheiro"}`
                                : "Pendente"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className={styles.empty}>Ainda não há corridas concluídas no histórico.</p>
                )}
              </>
            )}
          </section>

          <section className={styles.panel} hidden={secaoAtiva !== "suporte"}>
            <div className={styles.panelTitle}>
              <div>
                <h2>Relatar um problema</h2>
                <p>O relato ficará visível para a administração e será associado à corrida escolhida.</p>
              </div>
            </div>
            <form className={styles.issueForm} onSubmit={reportarOcorrencia}>
              <label>
                Corrida
                <select
                  onChange={(evento) => setNovaOcorrencia((atual) => ({
                    ...atual,
                    entrega_id: evento.target.value,
                  }))}
                  required
                  value={novaOcorrencia.entrega_id}
                >
                  <option value="">Selecione uma corrida</option>
                  {entregas.map((entrega) => (
                    <option key={entrega.id} value={entrega.id}>
                      #{entrega.id} — {STATUS_LABELS[entrega.status]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Tipo do problema
                <select
                  onChange={(evento) => setNovaOcorrencia((atual) => ({
                    ...atual,
                    tipo: evento.target.value,
                  }))}
                  value={novaOcorrencia.tipo}
                >
                  {Object.entries(TIPOS_OCORRENCIA).map(([valor, rotulo]) => (
                    <option key={valor} value={valor}>{rotulo}</option>
                  ))}
                </select>
              </label>
              <label>
                Descrição
                <textarea
                  maxLength={500}
                  onChange={(evento) => setNovaOcorrencia((atual) => ({
                    ...atual,
                    descricao: evento.target.value,
                  }))}
                  required
                  value={novaOcorrencia.descricao}
                />
              </label>
              <button
                className={styles.primaryButton}
                disabled={ocupado === "reportar-ocorrencia" || !entregas.length}
                type="submit"
              >
                {ocupado === "reportar-ocorrencia" ? "Enviando..." : "Enviar para administração"}
              </button>
            </form>
            {ocorrencias.length > 0 && (
              <div className={styles.list}>
                <h3>Meus relatos</h3>
                {ocorrencias.map((ocorrencia) => (
                  <article className={styles.issueItem} key={ocorrencia.id}>
                    <strong>
                      Entrega #{ocorrencia.entrega_id} · {TIPOS_OCORRENCIA[ocorrencia.tipo]} ·{" "}
                      {STATUS_OCORRENCIA[ocorrencia.status]}
                    </strong>
                    <p>{ocorrencia.descricao}</p>
                    {ocorrencia.resolucao && <p><strong>Resolução:</strong> {ocorrencia.resolucao}</p>}
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className={styles.panel} hidden={secaoAtiva !== "suporte"}>
            <div className={styles.panelTitle}>
              <div>
                <h2>Falar com o suporte</h2>
                <p>Abra uma conversa privada e acompanhe as respostas da equipe.</p>
              </div>
            </div>
            <form className={styles.supportNewForm} onSubmit={abrirConversa}>
              <label>
                Assunto
                <input
                  maxLength={120}
                  onChange={(evento) => setNovaConversa((atual) => ({
                    ...atual,
                    assunto: evento.target.value,
                  }))}
                  required
                  value={novaConversa.assunto}
                />
              </label>
              <label>
                Corrida relacionada (opcional)
                <select
                  onChange={(evento) => setNovaConversa((atual) => ({
                    ...atual,
                    entrega_id: evento.target.value,
                  }))}
                  value={novaConversa.entrega_id}
                >
                  <option value="">Sem corrida relacionada</option>
                  {entregas.map((entrega) => (
                    <option key={entrega.id} value={entrega.id}>#{entrega.id}</option>
                  ))}
                </select>
              </label>
              <label>
                Mensagem
                <textarea
                  maxLength={2000}
                  onChange={(evento) => setNovaConversa((atual) => ({
                    ...atual,
                    mensagem: evento.target.value,
                  }))}
                  required
                  value={novaConversa.mensagem}
                />
              </label>
              <button
                className={styles.primaryButton}
                disabled={ocupado === "abrir-conversa-suporte"}
                type="submit"
              >
                {ocupado === "abrir-conversa-suporte" ? "Enviando..." : "Abrir conversa"}
              </button>
            </form>
            <div className={styles.supportLayout}>
              <div className={styles.supportList}>
                {conversasSuporte.map((conversa) => (
                  <button
                    aria-pressed={conversaAtiva?.id === conversa.id}
                    className={conversaAtiva?.id === conversa.id
                      ? styles.supportConversationActive
                      : styles.supportConversation}
                    key={conversa.id}
                    onClick={() => selecionarConversa(conversa)}
                    type="button"
                  >
                    <strong>{conversa.assunto}</strong>
                    <span>
                      {conversa.entrega_id ? `Corrida #${conversa.entrega_id} · ` : ""}
                      {STATUS_SUPORTE[conversa.status]}
                    </span>
                    <small>{conversa.ultima_mensagem}</small>
                  </button>
                ))}
                {!conversasSuporte.length && (
                  <p className={styles.empty}>Suas conversas com o suporte aparecerão aqui.</p>
                )}
              </div>
              <div className={styles.supportThread}>
                {conversaAtiva ? (
                  <>
                    <h3>{conversaAtiva.assunto}</h3>
                    <div className={styles.supportMessages} aria-live="polite">
                      {mensagensSuporte.map((item) => (
                        <article className={styles.supportMessage} key={item.id}>
                          <strong>{item.remetente_nome || "Conta removida"} · {item.remetente_tipo === "admin" ? "Suporte" : "Você"}</strong>
                          <p>{item.mensagem}</p>
                          <small>{formatarDataHora(item.criada_em)}</small>
                        </article>
                      ))}
                    </div>
                    {conversaAtiva.status !== "encerrada" ? (
                      <form className={styles.supportReply} onSubmit={enviarMensagemSuporte}>
                        <textarea
                          maxLength={2000}
                          onChange={(evento) => setMensagemSuporte(evento.target.value)}
                          placeholder="Escreva sua mensagem"
                          required
                          value={mensagemSuporte}
                        />
                        <button
                          className={styles.primaryButton}
                          disabled={ocupado === `mensagem-suporte-${conversaAtiva.id}`}
                          type="submit"
                        >
                          Enviar mensagem
                        </button>
                      </form>
                    ) : (
                      <p className={styles.formHint}>Esta conversa foi encerrada pela administração.</p>
                    )}
                  </>
                ) : (
                  <p className={styles.empty}>Selecione uma conversa para ver as mensagens.</p>
                )}
              </div>
            </div>
          </section>

          <section className={styles.panel} hidden={secaoAtiva !== "perfil"}>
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
                      : "Informe sua localização para oferecer entregas a entregadores próximos."}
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
                As ofertas são enviadas aos entregadores disponíveis em até 25 km. A navegação abre no Waze; o site não rastreia a localização ao vivo.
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
            <section className={styles.panel} hidden={secaoAtiva !== "corridas"}>
              <div className={styles.panelTitle}>
                <div>
                  <h2>Nova corrida</h2>
                  <p>Informe até 5 destinos em São Carlos para calcular a tarifa pelo trajeto.</p>
                </div>
              </div>
              {!localizacaoCompleta && (
                <p className={styles.tip}>
                  Antes de criar o primeiro pedido, clique em “Usar minha localização” acima.
                </p>
              )}
              <form className={styles.form} onSubmit={criarEntrega}>
                <p><strong>Coleta:</strong> {perfil.endereco}</p>
                <p className={styles.formHint}>
                  A tarifa usa a rota pelas ruas da coleta até os destinos. Os endereços são consultados para obter a rota; nomes e telefones não são enviados.
                  {" "}<a href="https://locationiq.com" rel="noreferrer" target="_blank">Search by LocationIQ.com</a>
                </p>
                <div className={styles.stopsHeader}>
                  <strong>Endereços de entrega</strong>
                  <span>{paradas.length} de 5 destinos</span>
                </div>
                {paradas.map((parada, indice) => (
                  <fieldset className={styles.stopFields} key={indice}>
                    <legend>Destino {indice + 1}</legend>
                    <label htmlFor={`cliente_nome_${indice}`}>Nome do cliente</label>
                    <input
                      id={`cliente_nome_${indice}`}
                      maxLength={120}
                      onChange={(evento) => atualizarParada(indice, "cliente_nome", evento.target.value)}
                      required
                      value={parada.cliente_nome}
                    />
                    <label htmlFor={`cliente_telefone_${indice}`}>Telefone do cliente (opcional)</label>
                    <input
                      id={`cliente_telefone_${indice}`}
                      maxLength={20}
                      onChange={(evento) => atualizarParada(indice, "cliente_telefone", evento.target.value)}
                      type="tel"
                      value={parada.cliente_telefone}
                    />
                    {indice === 0 && (
                      <p className={styles.formHint}>
                        O telefone é compartilhado com o entregador atribuído à corrida para facilitar o contato da entrega.
                      </p>
                    )}
                    <label htmlFor={`endereco_destino_${indice}`}>Endereço completo</label>
                    <input
                      autoComplete="street-address"
                      id={`endereco_destino_${indice}`}
                      maxLength={255}
                      onChange={(evento) => atualizarParada(indice, "endereco", evento.target.value)}
                      placeholder="Rua, número, complemento, bairro, cidade e CEP"
                      required
                      value={parada.endereco}
                    />
                    {paradas.length > 1 && (
                      <button
                        className={styles.removeStopButton}
                        onClick={() => removerParada(indice)}
                        type="button"
                      >
                        Remover destino
                      </button>
                    )}
                  </fieldset>
                ))}
                {paradas.length < 5 && (
                  <button
                    className={styles.secondaryButton}
                    onClick={adicionarParada}
                    type="button"
                  >
                    Adicionar destino
                  </button>
                )}
                <p className={styles.formHint}>
                  Tabela-piloto de São Carlos: até 1 km R$ 5,50; de 1 a 2 km R$ 5,80; depois +R$ 1,00 por km iniciado. Cada parada após a primeira soma R$ 4,50. Até 25 km.
                </p>
                {cotacao && (
                  <div className={styles.quoteSummary} role="status">
                    <strong>Orçamento válido por {cotacao.validade_minutos} minutos</strong>
                    <span>Trajeto: {formatarDistancia(cotacao.distancia_km)} · {cotacao.quantidade_paradas} parada(s)</span>
                    <span>Taxa total: {formatarMoeda(cotacao.valor_total)}</span>
                    <span>80% para o motoboy: {formatarMoeda(cotacao.valor_entregador)}</span>
                    <span>20% ficam com o estabelecimento: {formatarMoeda(cotacao.valor_estabelecimento)}</span>
                    {cotacao.enderecos_aproximados && (
                      <strong>
                        O mapa encontrou apenas uma localização aproximada da rua. Confira o local e a distância antes de confirmar.
                      </strong>
                    )}
                    <small>Pagamento direto entre estabelecimento e entregador; a plataforma não recebe nem movimenta valores.</small>
                  </div>
                )}
                <button
                  className={styles.primaryButton}
                  disabled={
                    ocupado === "criar-entrega" ||
                    ocupado === "calcular-orcamento" ||
                    !localizacaoCompleta
                  }
                  type="submit"
                >
                  {ocupado === "calcular-orcamento"
                    ? "Calculando tarifa..."
                    : ocupado === "criar-entrega"
                      ? "Criando corrida..."
                      : cotacao
                        ? "Confirmar e chamar entregadores"
                        : "Calcular valor"}
                </button>
              </form>
            </section>
          )}

          {entregador && (
            <section className={styles.panel} hidden={secaoAtiva !== "corridas"}>
              <div className={styles.panelTitle}>
                <div>
                  <h2>Ofertas recebidas</h2>
                  <p>{ofertas.length ? `${ofertas.length} oferta(s) aguardando sua resposta.` : "As novas ofertas aparecerão aqui."}</p>
                </div>
              </div>
              <div className={styles.pushSettings}>
                <div>
                  <strong>Avisos de novas corridas</strong>
                  <p role="status">{pushMensagem || "Ative os avisos neste dispositivo para receber ofertas."}</p>
                </div>
                {pushAtivo ? (
                  <button
                    className={styles.secondaryButton}
                    disabled={pushOcupado}
                    onClick={desativarNotificacoes}
                    type="button"
                  >
                    {pushOcupado ? "Salvando..." : "Desativar avisos"}
                  </button>
                ) : (
                  <button
                    className={styles.primaryButton}
                    disabled={pushOcupado}
                    onClick={ativarNotificacoes}
                    type="button"
                  >
                    {pushOcupado ? "Ativando..." : "Ativar avisos neste dispositivo"}
                  </button>
                )}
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
                      <p><strong>Destinos:</strong></p>
                      <ol className={styles.destinationList}>
                        {(oferta.paradas || []).map((parada) => (
                          <li key={parada.id || `${oferta.entrega_id}-${parada.ordem}`}>
                            {parada.cliente_nome} — {parada.endereco}
                          </li>
                        ))}
                      </ol>
                      <a
                        className={styles.navigationLink}
                        href={linkWaze(oferta.endereco_coleta)}
                        rel="noreferrer"
                        target="_blank"
                      >
                        Buscar coleta no Waze
                      </a>
                      {oferta.distancia_coleta_km !== null && oferta.distancia_coleta_km !== undefined && (
                        <p><strong>Você está a aproximadamente:</strong> {formatarDistancia(oferta.distancia_coleta_km)} da coleta (linha reta).</p>
                      )}
                      {oferta.distancia_km !== null && oferta.distancia_km !== undefined && (
                        <p><strong>Trajeto da corrida:</strong> {formatarDistancia(oferta.distancia_km)}</p>
                      )}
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

          <section className={styles.panel} hidden={secaoAtiva !== "corridas"}>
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
                    {entregador && entrega.estabelecimento_telefone && (
                      <p>
                        <strong>Contato do estabelecimento:</strong>{" "}
                        <a href={`tel:${entrega.estabelecimento_telefone}`}>{entrega.estabelecimento_telefone}</a>
                        {linkWhatsApp(entrega.estabelecimento_telefone, entrega.id) && (
                          <> · <a href={linkWhatsApp(entrega.estabelecimento_telefone, entrega.id)} rel="noreferrer" target="_blank">WhatsApp</a></>
                        )}
                      </p>
                    )}
                    {!entregador && entrega.entregador_nome && (
                      <p>
                        <strong>Entregador:</strong> {entrega.entregador_nome}
                        {entrega.entregador_telefone && (
                          <>
                            {" "}· <a href={`tel:${entrega.entregador_telefone}`}>{entrega.entregador_telefone}</a>
                            {linkWhatsApp(entrega.entregador_telefone, entrega.id) && (
                              <> · <a href={linkWhatsApp(entrega.entregador_telefone, entrega.id)} rel="noreferrer" target="_blank">WhatsApp</a></>
                            )}
                          </>
                        )}
                      </p>
                    )}
                    <p><strong>Coleta:</strong> {entrega.endereco_coleta}</p>
                    <p><strong>Destinos:</strong></p>
                    <ol className={styles.destinationList}>
                      {(entrega.paradas || []).map((parada) => (
                        <li key={parada.id}>
                          <div>
                            {parada.cliente_nome} — {parada.endereco}
                            {parada.status === "entregue" ? " (concluído)" : ""}
                          </div>
                          {entregador && parada.cliente_telefone && (
                            <span>
                              <a href={`tel:${parada.cliente_telefone}`}>
                                Ligar para o cliente: {parada.cliente_telefone}
                              </a>
                              {linkWhatsApp(parada.cliente_telefone, entrega.id) && (
                                <> · <a href={linkWhatsApp(parada.cliente_telefone, entrega.id)} rel="noreferrer" target="_blank">WhatsApp</a></>
                              )}
                            </span>
                          )}
                          {usuario.tipo === "estabelecimento" && parada.status === "pendente" && (
                            <div className={styles.codeActions}>
                              {codigosConfirmacao[parada.id] ? (
                                <span>
                                  Código para compartilhar com o cliente:{" "}
                                  <strong>{codigosConfirmacao[parada.id]}</strong>
                                  {" "}— gerar outro invalida este código
                                </span>
                              ) : (
                                <span>Gere um código e peça ao cliente para informá-lo na entrega.</span>
                              )}
                              <button
                                className={styles.secondaryButton}
                                disabled={ocupado === `codigo-${parada.id}`}
                                onClick={() => gerarCodigoParada(entrega, parada)}
                                type="button"
                              >
                                {ocupado === `codigo-${parada.id}`
                                  ? "Gerando..."
                                  : codigosConfirmacao[parada.id]
                                    ? "Gerar outro código"
                                    : "Gerar código"}
                              </button>
                            </div>
                          )}
                        </li>
                      ))}
                    </ol>
                    {entrega.distancia_km !== null && entrega.distancia_km !== undefined && (
                      <p><strong>Trajeto da corrida:</strong> {formatarDistancia(entrega.distancia_km)}</p>
                    )}
                    <p>
                      <strong>Taxa total:</strong> {formatarMoeda(entrega.valor_total)}
                    </p>
                    <p><strong>Repasse ao motoboy:</strong> {formatarMoeda(entrega.valor_entregador)} · <strong>Parte do estabelecimento:</strong> {formatarMoeda(entrega.valor_estabelecimento ?? (entrega.valor_total - entrega.valor_entregador))}</p>
                    {entrega.historico?.length > 0 && (
                      <details className={styles.timeline}>
                        <summary>Acompanhar etapas da corrida</summary>
                        <ol>
                          {entrega.historico.map((evento) => (
                            <li key={evento.id}>
                              <span>{evento.descricao}</span>
                              <time dateTime={new Date(evento.criado_em).toISOString()}>
                                {formatarDataHora(evento.criado_em)}
                              </time>
                            </li>
                          ))}
                        </ol>
                      </details>
                    )}
                    {usuario.tipo === "estabelecimento" && (
                      <p>
                        <strong>Repasse ao entregador:</strong>{" "}
                        {formatarMoeda(entrega.valor_entregador)} —{" "}
                        {entrega.pagamento_entregador_status === "pago"
                          ? `registrado como pago via ${
                            entrega.pagamento_entregador_metodo === "pix" ? "Pix" : "dinheiro"
                          }`
                          : "pendente"}
                        {entrega.pagamento_entregador_pago_em
                          ? ` em ${formatarDataHora(entrega.pagamento_entregador_pago_em)}`
                          : ""}
                      </p>
                    )}
                    {entregador && entrega.status === "entregue" && (
                      <p>
                        <strong>Repasse:</strong>{" "}
                        {entrega.pagamento_entregador_status === "pago"
                          ? `registrado como pago via ${
                            entrega.pagamento_entregador_metodo === "pix" ? "Pix" : "dinheiro"
                          }`
                          : "ainda pendente de acerto com o estabelecimento"}
                      </p>
                    )}
                    {usuario.tipo === "estabelecimento" &&
                      entrega.status === "entregue" &&
                      entrega.pagamento_entregador_status !== "pago" && (
                        <div className={styles.settlementActions}>
                          <span>
                            Depois de pagar o entregador fora da plataforma, registre o acerto:
                          </span>
                          <button
                            className={styles.primaryButton}
                            disabled={ocupado === `pagamento-${entrega.id}`}
                            onClick={() => registrarPagamento(entrega, "pix")}
                            type="button"
                          >
                            Registrar Pix pago
                          </button>
                          <button
                            className={styles.secondaryButton}
                            disabled={ocupado === `pagamento-${entrega.id}`}
                            onClick={() => registrarPagamento(entrega, "dinheiro")}
                            type="button"
                          >
                            Registrar dinheiro pago
                          </button>
                        </div>
                      )}
                    {entregador && entrega.status === "em_andamento" && (
                      <div className={styles.deliveryActions}>
                        <a
                          className={styles.navigationLink}
                          href={linkWaze(entrega.endereco_coleta)}
                          rel="noreferrer"
                          target="_blank"
                        >
                          Buscar coleta no Waze
                        </a>
                        <button
                          className={styles.primaryButton}
                          disabled={ocupado === `status-${entrega.id}`}
                          onClick={() => atualizarStatus(
                            entrega,
                            entrega.status === "em_andamento" ? "coletada" : "entregue"
                          )}
                          type="button"
                        >
                          Confirmar coleta
                        </button>
                      </div>
                    )}
                    {entregador && entrega.status === "coletada" && (() => {
                      const paradaAtual = (entrega.paradas || []).find(
                        (parada) => parada.status === "pendente"
                      );
                      return paradaAtual ? (
                        <div className={styles.deliveryActions}>
                          <label className={styles.codeInput}>
                            Código informado pelo cliente
                            <input
                              autoComplete="one-time-code"
                              inputMode="numeric"
                              maxLength={6}
                              onChange={(evento) => setCodigosInformados((atuais) => ({
                                ...atuais,
                                [paradaAtual.id]: evento.target.value.replace(/\D/g, "").slice(0, 6),
                              }))}
                              pattern="[0-9]{6}"
                              value={codigosInformados[paradaAtual.id] || ""}
                            />
                          </label>
                          <a
                            className={styles.navigationLink}
                            href={linkWaze(paradaAtual.endereco)}
                            rel="noreferrer"
                            target="_blank"
                          >
                            Buscar destino {paradaAtual.ordem} no Waze
                          </a>
                          <button
                            className={styles.primaryButton}
                            disabled={
                              ocupado === `parada-${paradaAtual.id}` ||
                              (codigosInformados[paradaAtual.id] || "").length !== 6
                            }
                            onClick={() => concluirParada(entrega, paradaAtual)}
                            type="button"
                          >
                            Confirmar entrega para {paradaAtual.cliente_nome}
                          </button>
                        </div>
                      ) : null;
                    })()}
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
