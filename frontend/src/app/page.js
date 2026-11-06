"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Dashboard from "./dashboard";
import styles from "./page.module.css";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

export default function Home() {
  const [modo, setModo] = useState("login");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [tipo, setTipo] = useState("estabelecimento");
  const [carregando, setCarregando] = useState(false);
  const [restaurando, setRestaurando] = useState(true);
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [usuario, setUsuario] = useState(null);
  const [perfil, setPerfil] = useState(null);
  const [perfilAusente, setPerfilAusente] = useState(false);
  const [salvandoPerfil, setSalvandoPerfil] = useState(false);
  const [erroPerfil, setErroPerfil] = useState("");
  const [tentativaPerfil, setTentativaPerfil] = useState(0);

  useEffect(() => {
    let cancelado = false;

    async function restaurarSessao() {
      const token = window.localStorage.getItem("token");

      if (!token) {
        setRestaurando(false);
        return;
      }

      try {
        const resposta = await fetch(`${API_URL}/api/usuarios/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (resposta.status === 401) {
          window.localStorage.removeItem("token");
          window.localStorage.removeItem("usuario");
          return;
        }

        if (!resposta.ok) {
          throw new Error("Não foi possível validar sua sessão.");
        }

        const dados = await resposta.json();
        if (!cancelado) {
          setUsuario(dados.usuario);
          window.localStorage.setItem(
            "usuario",
            JSON.stringify(dados.usuario)
          );
        }
      } catch {
        if (!cancelado) {
          setErro(
            "Não foi possível validar sua sessão. Confira se o backend e o banco estão ativos."
          );
        }
      } finally {
        if (!cancelado) {
          setRestaurando(false);
        }
      }
    }

    restaurarSessao();
    return () => {
      cancelado = true;
    };
  }, []);

  useEffect(() => {
    if (!usuario || usuario.tipo === "admin") return;

    let cancelado = false;
    const recurso =
      usuario.tipo === "estabelecimento" ? "estabelecimentos" : "entregadores";

    async function carregarPerfil() {
      try {
        const token = window.localStorage.getItem("token");
        const resposta = await fetch(`${API_URL}/api/${recurso}/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (resposta.status === 404) {
          if (!cancelado) {
            setPerfil(null);
            setPerfilAusente(true);
            setErroPerfil("");
          }
          return;
        }

        const dados = await resposta.json();
        if (!resposta.ok) {
          throw new Error(dados.mensagem || "Não foi possível carregar seu perfil.");
        }

        const perfilCarregado =
          usuario.tipo === "estabelecimento"
            ? dados.estabelecimento
            : dados.entregador;
        if (!perfilCarregado) {
          throw new Error("A resposta do servidor não contém os dados do perfil.");
        }

        if (!cancelado) {
          setPerfil(perfilCarregado);
          setPerfilAusente(false);
          setErroPerfil("");
        }
      } catch (erroCarregamento) {
        if (!cancelado) {
          setErroPerfil(
            erroCarregamento.message ||
              "Não foi possível conectar ao servidor para carregar seu perfil."
          );
        }
      }
    }

    carregarPerfil();
    return () => {
      cancelado = true;
    };
  }, [usuario, tentativaPerfil]);

  async function enviarFormulario(evento) {
    evento.preventDefault();
    setErro("");
    setMensagem("");
    setCarregando(true);

    try {
      const cadastro = modo === "cadastro";
      const resposta = await fetch(
        cadastro ? `${API_URL}/api/usuarios` : `${API_URL}/api/auth/login`,
        {
        method: "POST",
        headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            cadastro
              ? { nome, email, telefone, senha, tipo }
              : { email, senha }
          ),
        }
      );
      const dados = await resposta.json();

      if (!resposta.ok) {
        setErro(
          dados.mensagem ||
            (cadastro
              ? "Não foi possível criar sua conta. Tente novamente."
              : "Não foi possível entrar. Tente novamente.")
        );
        return;
      }

      if (cadastro) {
        setModo("login");
        setSenha("");
        setMensagem("Conta criada com sucesso. Agora entre com seu e-mail e senha.");
        return;
      }

      window.localStorage.setItem("token", dados.token);
      window.localStorage.setItem("usuario", JSON.stringify(dados.usuario));
      setUsuario(dados.usuario);
      setSenha("");
    } catch {
      setErro(
        "Não foi possível conectar à plataforma. Verifique se o backend está em execução."
      );
    } finally {
      setCarregando(false);
    }
  }

  async function cadastrarPerfil(evento) {
    evento.preventDefault();
    setErroPerfil("");
    setSalvandoPerfil(true);

    const recurso =
      usuario.tipo === "estabelecimento" ? "estabelecimentos" : "entregadores";
    const formulario = new FormData(evento.currentTarget);
    const corpo =
      usuario.tipo === "estabelecimento"
        ? {
            nome_fantasia: formulario.get("nome_fantasia"),
            cnpj: formulario.get("cnpj"),
            endereco: formulario.get("endereco"),
          }
        : {
            tipo_veiculo: formulario.get("tipo_veiculo"),
            placa: formulario.get("placa"),
          };

    try {
      const token = window.localStorage.getItem("token");
      const resposta = await fetch(`${API_URL}/api/${recurso}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(corpo),
      });
      const dados = await resposta.json();

      if (!resposta.ok) {
        throw new Error(dados.mensagem || "Não foi possível cadastrar seu perfil.");
      }

      setPerfil(
        usuario.tipo === "estabelecimento"
          ? dados.estabelecimento
          : dados.entregador
      );
      setPerfilAusente(false);
    } catch (erroCadastro) {
      setErroPerfil(
        erroCadastro.message ||
          "Não foi possível conectar ao servidor para cadastrar seu perfil."
      );
    } finally {
      setSalvandoPerfil(false);
    }
  }

  function sair() {
    window.localStorage.removeItem("token");
    window.localStorage.removeItem("usuario");
    setUsuario(null);
    setPerfil(null);
    setPerfilAusente(false);
    setErroPerfil("");
    setEmail("");
  }

  const temArea = Boolean(usuario && (perfil || usuario.tipo === "admin"));

  return (
    <main className={styles.page}>
      {!temArea && (
        <header className={styles.header}>
          <Link className={styles.brand} href="/" aria-label="Página inicial">
            <span className={styles.brandMark} aria-hidden="true">
              RC
            </span>
            <span>Rota Conecta</span>
          </Link>
          <span className={styles.headerNote}>Conexões que movem a cidade</span>
        </header>
      )}

      <section className={styles.content}>
        {temArea ? (
          <Dashboard usuario={usuario} perfilInicial={perfil} onSair={sair} />
        ) : (
          <>
            <div className={styles.intro}>
          <span className={styles.eyebrow}>SIMPLES. LOCAL. CONECTADO.</span>
          <h1>
            A próxima entrega começa <span>por aqui.</span>
          </h1>
          <p>
            Acesse sua conta para acompanhar as entregas da sua operação ou
            receber novas oportunidades por perto.
          </p>

          <div className={styles.highlights}>
            <div className={styles.highlight}>
              <span className={styles.highlightIcon} aria-hidden="true">
                01
              </span>
              <div>
                <strong>Para estabelecimentos</strong>
                <span>Solicite e acompanhe suas entregas.</span>
              </div>
            </div>
            <div className={styles.highlight}>
              <span className={styles.highlightIcon} aria-hidden="true">
                02
              </span>
              <div>
                <strong>Para entregadores</strong>
                <span>Encontre ofertas e gerencie seu perfil.</span>
              </div>
            </div>
          </div>
            </div>

            <div className={styles.card}>
          {usuario ? (
            !perfil && !perfilAusente && !erroPerfil && usuario.tipo !== "admin" ? (
              <div className={styles.sessionLoading} role="status">
                Carregando seu perfil...
              </div>
            ) : erroPerfil ? (
              <div className={styles.success}>
                <p className={styles.eyebrow}>NÃO FOI POSSÍVEL CARREGAR</p>
                <h2>Olá, {usuario.nome}.</h2>
                <p className={styles.error} role="alert">{erroPerfil}</p>
                <button
                  className={styles.submitButton}
                  onClick={() => setTentativaPerfil((tentativa) => tentativa + 1)}
                  type="button"
                >
                  Tentar novamente
                </button>
                <button className={styles.secondaryButton} onClick={sair}>
                  Sair da conta
                </button>
              </div>
            ) : perfilAusente ? (
              <>
                <div className={styles.cardHeading}>
                  <p className={styles.eyebrow}>SÓ MAIS UMA ETAPA</p>
                  <h2>Complete seu perfil</h2>
                  <p>
                    Esses dados ajudam a preparar sua conta para usar a
                    plataforma.
                  </p>
                </div>
                <form className={styles.form} onSubmit={cadastrarPerfil}>
                  {usuario.tipo === "estabelecimento" ? (
                    <>
                      <label htmlFor="nome_fantasia">Nome do estabelecimento</label>
                      <input
                        autoComplete="organization"
                        id="nome_fantasia"
                        maxLength={150}
                        name="nome_fantasia"
                        placeholder="Ex.: Restaurante do Centro"
                        required
                      />
                      <label className={styles.extraLabel} htmlFor="cnpj">
                        CNPJ <span>(opcional)</span>
                      </label>
                      <input
                        autoComplete="off"
                        id="cnpj"
                        maxLength={18}
                        name="cnpj"
                        placeholder="00.000.000/0000-00"
                      />
                      <label className={styles.extraLabel} htmlFor="endereco">
                        Endereço do estabelecimento
                      </label>
                      <input
                        autoComplete="street-address"
                        id="endereco"
                        maxLength={255}
                        name="endereco"
                        placeholder="Rua, número, bairro e cidade"
                        required
                      />
                    </>
                  ) : (
                    <>
                      <label htmlFor="tipo_veiculo">Tipo de veículo</label>
                      <input
                        autoComplete="off"
                        id="tipo_veiculo"
                        maxLength={40}
                        name="tipo_veiculo"
                        placeholder="Ex.: bicicleta, moto ou carro"
                        required
                      />
                      <label className={styles.extraLabel} htmlFor="placa">
                        Placa <span>(opcional)</span>
                      </label>
                      <input
                        autoComplete="off"
                        id="placa"
                        maxLength={10}
                        name="placa"
                        placeholder="ABC1D23"
                      />
                    </>
                  )}

                  {erroPerfil && (
                    <p className={styles.error} role="alert">{erroPerfil}</p>
                  )}
                  <button
                    className={styles.submitButton}
                    disabled={salvandoPerfil}
                    type="submit"
                  >
                    {salvandoPerfil ? "Salvando..." : "Salvar perfil"}
                    {!salvandoPerfil && <span aria-hidden="true">→</span>}
                  </button>
                  <button
                    className={styles.secondaryButton}
                    onClick={sair}
                    type="button"
                  >
                    Sair da conta
                  </button>
                </form>
              </>
            ) : (
              <div className={styles.sessionLoading} role="status">
                Abrindo sua área de trabalho...
              </div>
            )
          ) : restaurando ? (
            <div className={styles.sessionLoading} role="status">
              Verificando sua sessão...
            </div>
          ) : (
            <>
              <div className={styles.cardHeading}>
                <p className={styles.eyebrow}>
                  {modo === "login" ? "BEM-VINDO DE VOLTA" : "VAMOS COMEÇAR"}
                </p>
                <h2>
                  {modo === "login"
                    ? "Entrar na plataforma"
                    : "Criar sua conta"}
                </h2>
                <p>
                  {modo === "login"
                    ? "Use o e-mail e a senha da sua conta."
                    : "Preencha os dados para se cadastrar."}
                </p>
              </div>

              <form className={styles.form} onSubmit={enviarFormulario}>
                {modo === "cadastro" && (
                  <>
                    <label htmlFor="nome">Nome completo</label>
                    <input
                      autoComplete="name"
                      id="nome"
                      maxLength={120}
                      onChange={(evento) => setNome(evento.target.value)}
                      placeholder="Seu nome"
                      required
                      type="text"
                      value={nome}
                    />
                  </>
                )}

                <label htmlFor="email">E-mail</label>
                <input
                  autoComplete="email"
                  id="email"
                  name="email"
                  onChange={(evento) => setEmail(evento.target.value)}
                  placeholder="voce@exemplo.com"
                  required
                  type="email"
                  value={email}
                />

                {modo === "cadastro" && (
                  <>
                    <label className={styles.extraLabel} htmlFor="telefone">
                      Telefone <span>(opcional)</span>
                    </label>
                    <input
                      autoComplete="tel"
                      id="telefone"
                      maxLength={20}
                      onChange={(evento) => setTelefone(evento.target.value)}
                      placeholder="(00) 00000-0000"
                      type="tel"
                      value={telefone}
                    />

                    <label className={styles.extraLabel} htmlFor="tipo">
                      Quero me cadastrar como
                    </label>
                    <select
                      id="tipo"
                      onChange={(evento) => setTipo(evento.target.value)}
                      value={tipo}
                    >
                      <option value="estabelecimento">Estabelecimento</option>
                      <option value="entregador">Entregador</option>
                    </select>
                  </>
                )}

                <div className={styles.passwordLabel}>
                  <label htmlFor="senha">Senha</label>
                </div>
                <input
                  autoComplete="current-password"
                  id="senha"
                  name="senha"
                  onChange={(evento) => setSenha(evento.target.value)}
                  minLength={modo === "cadastro" ? 8 : undefined}
                  maxLength={72}
                  placeholder={
                    modo === "cadastro"
                      ? "Pelo menos 8 caracteres"
                      : "Digite sua senha"
                  }
                  required
                  type="password"
                  value={senha}
                />

                {mensagem && (
                  <p className={styles.successMessage} role="status">
                    {mensagem}
                  </p>
                )}
                {erro && (
                  <p className={styles.error} role="alert">
                    {erro}
                  </p>
                )}

                <button
                  className={styles.submitButton}
                  disabled={carregando}
                  type="submit"
                >
                  {carregando
                    ? modo === "login"
                      ? "Entrando..."
                      : "Criando conta..."
                    : modo === "login"
                      ? "Entrar"
                      : "Criar conta"}
                  {!carregando && <span aria-hidden="true">→</span>}
                </button>
              </form>

              <p className={styles.formNote}>
                {modo === "login"
                  ? "Ainda não tem uma conta?"
                  : "Já tem uma conta?"}{" "}
                <button
                  className={styles.modeButton}
                  onClick={() => {
                    setModo(modo === "login" ? "cadastro" : "login");
                    setErro("");
                    setMensagem("");
                  }}
                  type="button"
                >
                  {modo === "login" ? "Cadastre-se" : "Fazer login"}
                </button>
              </p>
            </>
          )}
            </div>
          </>
        )}
      </section>

      {!temArea && (
        <footer className={styles.footer}>
          <span>Uma plataforma para conectar negócios e entregadores.</span>
          <span>Rota Conecta</span>
        </footer>
      )}
    </main>
  );
}
