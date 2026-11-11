USE rota_conecta;

CREATE TABLE IF NOT EXISTS auditoria_administracao (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  administrador_usuario_id INT UNSIGNED DEFAULT NULL,
  administrador_email_snapshot VARCHAR(150) NOT NULL,
  usuario_id INT UNSIGNED DEFAULT NULL,
  usuario_email_snapshot VARCHAR(150) NOT NULL,
  usuario_nome_snapshot VARCHAR(120) NOT NULL,
  tipo_usuario ENUM('estabelecimento', 'entregador') NOT NULL,
  acao ENUM('bloqueio', 'reativacao') NOT NULL,
  motivo VARCHAR(300) NOT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_auditoria_administracao_criado (criado_em),
  KEY idx_auditoria_administracao_usuario (usuario_id, criado_em),
  CONSTRAINT fk_auditoria_administracao_admin
    FOREIGN KEY (administrador_usuario_id) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT fk_auditoria_administracao_usuario
    FOREIGN KEY (usuario_id) REFERENCES usuarios (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
