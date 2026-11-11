function validarConversa(assuntoValor, mensagemValor) {
  const assunto = typeof assuntoValor === "string" ? assuntoValor.trim() : "";
  const mensagem = typeof mensagemValor === "string" ? mensagemValor.trim() : "";
  if (!assunto || assunto.length > 120) {
    return { erro: "O assunto é obrigatório e deve ter até 120 caracteres." };
  }
  if (!mensagem || mensagem.length > 2000) {
    return { erro: "A mensagem é obrigatória e deve ter até 2.000 caracteres." };
  }
  return { assunto, mensagem };
}

function validarMensagem(mensagemValor) {
  if (typeof mensagemValor !== "string") {
    return { erro: "Informe uma mensagem." };
  }
  const mensagem = mensagemValor.trim();
  if (!mensagem || mensagem.length > 2000) {
    return { erro: "A mensagem é obrigatória e deve ter até 2.000 caracteres." };
  }
  return { mensagem };
}

module.exports = {
  validarConversa,
  validarMensagem,
};
