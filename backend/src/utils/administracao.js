function validarAlteracaoConta(ativo, motivo) {
  const estadoValido = ativo === true || ativo === false || ativo === 1 || ativo === 0;
  if (!estadoValido) {
    return { erro: "Informe se a conta deve ficar ativa ou bloqueada." };
  }
  if (typeof motivo !== "string" || motivo.trim().length < 5 || motivo.trim().length > 300) {
    return { erro: "Informe o motivo da alteração (de 5 a 300 caracteres)." };
  }
  return {
    ativo: ativo === true || ativo === 1,
    motivo: motivo.trim(),
  };
}

module.exports = { validarAlteracaoConta };
