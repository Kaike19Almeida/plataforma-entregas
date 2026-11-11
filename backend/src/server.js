const express = require("express");
const cors = require("cors");
const conexao = require("./database");
const usuariosRoutes = require("./routes/usuarios");
const authRoutes = require("./routes/auth");
const estabelecimentosRoutes = require("./routes/estabelecimentos");
const entregadoresRoutes = require("./routes/entregadores");
const entregasRoutes = require("./routes/entregas");
const notificacoesRoutes = require("./routes/notificacoes");
const suporteRoutes = require("./routes/suporte");
const administracaoRoutes = require("./routes/administracao");
const authMiddleware = require("./middlewares/authMiddleware");
const autorizarTipo = require("./middlewares/autorizarTipo");

const app = express();

const origensPadrao =
  process.env.NODE_ENV === "production"
    ? []
    : ["http://localhost:3000", "http://127.0.0.1:3000"];
const origensPermitidas = (
  process.env.CORS_ORIGINS || origensPadrao.join(",")
)
  .split(",")
  .map((origem) => origem.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origem, callback) {
      if (!origem || origensPermitidas.includes(origem)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
  })
);
app.use(express.json({ limit: "1mb" }));
app.use("/api/usuarios", usuariosRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/estabelecimentos", estabelecimentosRoutes);
app.use("/api/entregadores", entregadoresRoutes);
app.use("/api/entregas", entregasRoutes);
app.use("/api/notificacoes", notificacoesRoutes);
app.use("/api/suporte", suporteRoutes);
app.use("/api/admin", administracaoRoutes);

app.get("/api/health", (req, res) => {
  res.status(200).json({ status: "ok" });
});

app.get("/api/rota-protegida", authMiddleware, (req, res) => {
  res.status(200).json({
    mensagem: "Acesso autorizado! Você está autenticado.",
    usuario: req.usuario,
  });
});

app.get(
  "/api/acesso/estabelecimento",
  authMiddleware,
  autorizarTipo("estabelecimento"),
  (req, res) => {
    res.status(200).json({
      mensagem: "Acesso permitido para estabelecimento.",
      usuario: req.usuario,
    });
  }
);

app.get(
  "/api/acesso/entregador",
  authMiddleware,
  autorizarTipo("entregador"),
  (req, res) => {
    res.status(200).json({
      mensagem: "Acesso permitido para entregador.",
      usuario: req.usuario,
    });
  }
);

app.get(
  "/api/acesso/admin",
  authMiddleware,
  autorizarTipo("admin"),
  (req, res) => {
    res.status(200).json({
      mensagem: "Acesso permitido para administrador.",
      usuario: req.usuario,
    });
  }
);

// Testar a comunicação com o banco
app.get("/api/teste-banco", async (req, res) => {
  try {
    const [resultado] = await conexao.query(
      "SELECT NOW() AS horario"
    );

    res.json({
      mensagem: "Conexão com o banco funcionando!",
      horario: resultado[0].horario,
    });
  } catch (erro) {
    console.error(erro);

    res.status(500).json({
      mensagem: "Erro ao conectar com o banco.",
    });
  }
});

app.use((req, res) => {
  res.status(404).json({ mensagem: "Rota não encontrada." });
});

app.use((erro, req, res, next) => {
  if (res.headersSent) {
    return next(erro);
  }
  if (erro && erro.type === "entity.parse.failed") {
    return res.status(400).json({ mensagem: "O corpo da requisição não contém JSON válido." });
  }
  if (erro && erro.type === "entity.too.large") {
    return res.status(413).json({ mensagem: "O corpo da requisição excede o limite permitido." });
  }
  console.error("Erro não tratado na API:", erro);
  return res.status(500).json({ mensagem: "Erro interno do servidor." });
});

const PORT = process.env.PORT || 3001;

app.listen(PORT, () => {
  console.log(`Servidor rodando na porta ${PORT}`);
});
