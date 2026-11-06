const TIPOS_VALIDOS = ["estabelecimento", "entregador", "admin"];

function autorizarTipo(...tiposPermitidos) {
  const tiposInvalidos = tiposPermitidos.filter(
    (tipo) => !TIPOS_VALIDOS.includes(tipo)
  );

  if (tiposPermitidos.length === 0 || tiposInvalidos.length > 0) {
    throw new Error(
      "autorizarTipo precisa receber ao menos um tipo válido: estabelecimento, entregador ou admin."
    );
  }

  return function (req, res, next) {
    const tipo = req.usuario && req.usuario.tipo;

    if (!tipo) {
      return res.status(401).json({
        mensagem: "Usuário não autenticado.",
      });
    }

    if (!tiposPermitidos.includes(tipo)) {
      return res.status(403).json({
        mensagem: "Você não tem permissão para acessar este recurso.",
      });
    }

    return next();
  };
}

module.exports = autorizarTipo;
