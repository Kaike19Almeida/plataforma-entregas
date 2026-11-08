USE rota_conecta;

ALTER TABLE entregas
  ADD COLUMN concluida_em TIMESTAMP NULL DEFAULT NULL;

CREATE TABLE IF NOT EXISTS historico_entregas (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  entrega_id INT UNSIGNED NOT NULL,
  usuario_id INT UNSIGNED DEFAULT NULL,
  evento VARCHAR(40) NOT NULL,
  descricao VARCHAR(200) NOT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_historico_entrega_data (entrega_id, criado_em),
  CONSTRAINT fk_historico_entrega
    FOREIGN KEY (entrega_id) REFERENCES entregas (id) ON DELETE CASCADE,
  CONSTRAINT fk_historico_usuario
    FOREIGN KEY (usuario_id) REFERENCES usuarios (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS ocorrencias_entrega (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  entrega_id INT UNSIGNED NOT NULL,
  autor_usuario_id INT UNSIGNED DEFAULT NULL,
  tipo ENUM(
    'cliente_ausente',
    'endereco_incorreto',
    'pedido_danificado',
    'problema_codigo',
    'problema_pagamento',
    'outro'
  ) NOT NULL,
  descricao VARCHAR(500) NOT NULL,
  status ENUM('aberta', 'em_analise', 'resolvida') NOT NULL DEFAULT 'aberta',
  resolucao VARCHAR(500) DEFAULT NULL,
  responsavel_admin_id INT UNSIGNED DEFAULT NULL,
  criada_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizada_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  resolvida_em TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_ocorrencias_status_data (status, criada_em),
  KEY idx_ocorrencias_autor_data (autor_usuario_id, criada_em),
  CONSTRAINT fk_ocorrencias_entrega
    FOREIGN KEY (entrega_id) REFERENCES entregas (id) ON DELETE CASCADE,
  CONSTRAINT fk_ocorrencias_autor
    FOREIGN KEY (autor_usuario_id) REFERENCES usuarios (id) ON DELETE SET NULL,
  CONSTRAINT fk_ocorrencias_admin
    FOREIGN KEY (responsavel_admin_id) REFERENCES usuarios (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
