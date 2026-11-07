USE rota_conecta;

CREATE TABLE IF NOT EXISTS entregas_paradas (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  entrega_id INT UNSIGNED NOT NULL,
  ordem TINYINT UNSIGNED NOT NULL,
  cliente_nome VARCHAR(120) NOT NULL,
  cliente_telefone VARCHAR(20) DEFAULT NULL,
  endereco VARCHAR(255) NOT NULL,
  status ENUM('pendente', 'entregue') NOT NULL DEFAULT 'pendente',
  entregue_em TIMESTAMP NULL DEFAULT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY parada_por_ordem (entrega_id, ordem),
  CONSTRAINT fk_paradas_entrega
    FOREIGN KEY (entrega_id) REFERENCES entregas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO entregas_paradas
  (entrega_id, ordem, cliente_nome, cliente_telefone, endereco, status, entregue_em)
SELECT d.id,
       1,
       d.cliente_nome,
       d.cliente_telefone,
       d.endereco_entrega,
       IF(d.status = 'entregue', 'entregue', 'pendente'),
       IF(d.status = 'entregue', d.atualizado_em, NULL)
FROM entregas d
WHERE NOT EXISTS (
  SELECT 1 FROM entregas_paradas p WHERE p.entrega_id = d.id
);

CREATE TABLE IF NOT EXISTS notificacoes_push (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  usuario_id INT UNSIGNED NOT NULL,
  endpoint_hash CHAR(64) NOT NULL,
  endpoint TEXT NOT NULL,
  chave_publica VARCHAR(255) NOT NULL,
  chave_autenticacao VARCHAR(255) NOT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY endpoint_hash (endpoint_hash),
  KEY idx_push_usuario (usuario_id),
  CONSTRAINT fk_push_usuario
    FOREIGN KEY (usuario_id) REFERENCES usuarios (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
