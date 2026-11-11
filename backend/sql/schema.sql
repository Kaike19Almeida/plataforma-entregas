CREATE DATABASE IF NOT EXISTS rota_conecta
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_general_ci;

USE rota_conecta;

CREATE TABLE IF NOT EXISTS usuarios (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nome VARCHAR(120) NOT NULL,
  email VARCHAR(150) NOT NULL,
  senha_hash VARCHAR(255) NOT NULL,
  telefone VARCHAR(20) DEFAULT NULL,
  tipo ENUM('estabelecimento', 'entregador', 'admin') NOT NULL,
  ativo TINYINT(1) DEFAULT 1,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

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

CREATE TABLE IF NOT EXISTS estabelecimentos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  usuario_id INT UNSIGNED NOT NULL,
  nome_fantasia VARCHAR(150) NOT NULL,
  cnpj VARCHAR(18) DEFAULT NULL,
  endereco VARCHAR(255) NOT NULL,
  latitude DECIMAL(10,7) DEFAULT NULL,
  longitude DECIMAL(10,7) DEFAULT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY usuario_id (usuario_id),
  CONSTRAINT fk_estabelecimentos_usuario
    FOREIGN KEY (usuario_id) REFERENCES usuarios (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS entregadores (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  usuario_id INT UNSIGNED NOT NULL,
  tipo_veiculo VARCHAR(40) NOT NULL,
  placa VARCHAR(10) DEFAULT NULL,
  disponivel TINYINT(1) DEFAULT 0,
  latitude DECIMAL(10,7) DEFAULT NULL,
  longitude DECIMAL(10,7) DEFAULT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY usuario_id (usuario_id),
  CONSTRAINT fk_entregadores_usuario
    FOREIGN KEY (usuario_id) REFERENCES usuarios (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS entregas (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  estabelecimento_id INT UNSIGNED NOT NULL,
  entregador_id INT UNSIGNED DEFAULT NULL,
  cliente_nome VARCHAR(120) NOT NULL,
  cliente_telefone VARCHAR(20) DEFAULT NULL,
  endereco_coleta VARCHAR(255) NOT NULL,
  coleta_latitude DECIMAL(10,7) DEFAULT NULL,
  coleta_longitude DECIMAL(10,7) DEFAULT NULL,
  endereco_entrega VARCHAR(255) NOT NULL,
  entrega_latitude DECIMAL(10,7) DEFAULT NULL,
  entrega_longitude DECIMAL(10,7) DEFAULT NULL,
  distancia_km DECIMAL(8,2) DEFAULT NULL,
  valor_total DECIMAL(10,2) NOT NULL,
  valor_entregador DECIMAL(10,2) NOT NULL,
  pagamento_entregador_status ENUM('pendente', 'pago') NOT NULL DEFAULT 'pendente',
  pagamento_entregador_metodo ENUM('pix', 'dinheiro') DEFAULT NULL,
  pagamento_entregador_pago_em TIMESTAMP NULL DEFAULT NULL,
  status ENUM(
    'pendente',
    'procurando_entregador',
    'em_andamento',
    'coletada',
    'entregue',
    'cancelada'
  ) DEFAULT 'pendente',
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  concluida_em TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_entregas_estabelecimento (estabelecimento_id),
  KEY idx_entregas_entregador (entregador_id),
  KEY idx_entregas_status (status),
  CONSTRAINT fk_entregas_estabelecimento
    FOREIGN KEY (estabelecimento_id) REFERENCES estabelecimentos (id),
  CONSTRAINT fk_entregas_entregador
    FOREIGN KEY (entregador_id) REFERENCES entregadores (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS ofertas_entrega (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  entrega_id INT UNSIGNED NOT NULL,
  entregador_id INT UNSIGNED NOT NULL,
  status ENUM('enviada', 'aceita', 'recusada', 'expirada') DEFAULT 'enviada',
  enviada_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expira_em TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY oferta_unica (entrega_id, entregador_id),
  KEY idx_ofertas_entregador (entregador_id),
  CONSTRAINT fk_ofertas_entrega
    FOREIGN KEY (entrega_id) REFERENCES entregas (id) ON DELETE CASCADE,
  CONSTRAINT fk_ofertas_entregador
    FOREIGN KEY (entregador_id) REFERENCES entregadores (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS entregas_paradas (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  entrega_id INT UNSIGNED NOT NULL,
  ordem TINYINT UNSIGNED NOT NULL,
  cliente_nome VARCHAR(120) NOT NULL,
  cliente_telefone VARCHAR(20) DEFAULT NULL,
  endereco VARCHAR(255) NOT NULL,
  status ENUM('pendente', 'entregue') NOT NULL DEFAULT 'pendente',
  codigo_entrega_hash CHAR(64) DEFAULT NULL,
  codigo_entrega_falhas TINYINT UNSIGNED NOT NULL DEFAULT 0,
  codigo_entrega_bloqueado TINYINT(1) NOT NULL DEFAULT 0,
  entregue_em TIMESTAMP NULL DEFAULT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY parada_por_ordem (entrega_id, ordem),
  CONSTRAINT fk_paradas_entrega
    FOREIGN KEY (entrega_id) REFERENCES entregas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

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
