const crypto = require("node:crypto");

const FORMATO_CODIGO = /^\d{6}$/;

function gerarCodigoEntrega() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashCodigoEntrega(codigo) {
  if (typeof codigo !== "string" || !FORMATO_CODIGO.test(codigo)) {
    throw new Error("O código de entrega deve conter seis dígitos.");
  }
  return crypto.createHash("sha256").update(codigo).digest("hex");
}

function codigoEntregaValido(codigo, hashSalvo) {
  if (
    typeof codigo !== "string" ||
    !FORMATO_CODIGO.test(codigo) ||
    typeof hashSalvo !== "string" ||
    !/^[a-f0-9]{64}$/i.test(hashSalvo)
  ) {
    return false;
  }
  const hashInformado = Buffer.from(hashCodigoEntrega(codigo), "hex");
  const hashEsperado = Buffer.from(hashSalvo, "hex");
  return crypto.timingSafeEqual(hashInformado, hashEsperado);
}

module.exports = {
  gerarCodigoEntrega,
  hashCodigoEntrega,
  codigoEntregaValido,
};
