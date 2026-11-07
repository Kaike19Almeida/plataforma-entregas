function texto(valor, limite, obrigatorio = false) {
  if (typeof valor !== "string") {
    return obrigatorio ? null : undefined;
  }
  const normalizado = valor.trim();
  if ((!normalizado && obrigatorio) || normalizado.length > limite) {
    return null;
  }
  return normalizado || null;
}

function normalizarParadas(entradas) {
  if (!Array.isArray(entradas) || !entradas.length || entradas.length > 5) {
    return { erro: "Informe entre 1 e 5 destinos para a corrida." };
  }

  const paradas = [];
  for (const entrada of entradas) {
    const clienteNome = texto(entrada && entrada.cliente_nome, 120, true);
    const clienteTelefone =
      !entrada || entrada.cliente_telefone === undefined || entrada.cliente_telefone === null
        ? null
        : texto(entrada.cliente_telefone, 20, true);
    const endereco = texto(entrada && entrada.endereco, 255, true);
    if (
      !clienteNome ||
      !endereco ||
      (clienteTelefone === null &&
        entrada &&
        entrada.cliente_telefone !== undefined &&
        entrada.cliente_telefone !== null)
    ) {
      return {
        erro: "Cada destino precisa de nome e endereço válidos; telefone é opcional.",
      };
    }
    paradas.push({ cliente_nome: clienteNome, cliente_telefone: clienteTelefone, endereco });
  }
  return { paradas };
}

module.exports = { normalizarParadas };
