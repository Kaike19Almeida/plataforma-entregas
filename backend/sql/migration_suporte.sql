USE rota_conecta;

CREATE TABLE IF NOT EXISTS conversas_suporte (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  usuario_id INT UNSIGNED NOT NULL,
  entrega_id INT UNSIGNED DEFAULT NULL,
  assunto VARCHAR(120) NOT NULL,
  status ENUM('aberta', 'respondida', 'encerrada') NOT NULL DEFAULT 'aberta',
  criada_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizada_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_suporte_usuario_atualizada (usuario_id, atualizada_em),
  KEY idx_suporte_status_atualizada (status, atualizada_em),
  CONSTRAINT fk_suporte_usuario
    FOREIGN KEY (usuario_id) REFERENCES usuarios (id) ON DELETE CASCADE,
  CONSTRAINT fk_suporte_entrega
    FOREIGN KEY (entrega_id) REFERENCES entregas (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS mensagens_suporte (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  conversa_id INT UNSIGNED NOT NULL,
  remetente_usuario_id INT UNSIGNED DEFAULT NULL,
  mensagem VARCHAR(2000) NOT NULL,
  criada_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_mensagens_suporte_conversa (conversa_id, criada_em),
  CONSTRAINT fk_mensagens_suporte_conversa
    FOREIGN KEY (conversa_id) REFERENCES conversas_suporte (id) ON DELETE CASCADE,
  CONSTRAINT fk_mensagens_suporte_usuario
    FOREIGN KEY (remetente_usuario_id) REFERENCES usuarios (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
