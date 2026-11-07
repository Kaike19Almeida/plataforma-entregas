USE rota_conecta;

ALTER TABLE entregas_paradas
  ADD COLUMN codigo_entrega_hash CHAR(64) DEFAULT NULL,
  ADD COLUMN codigo_entrega_falhas TINYINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN codigo_entrega_bloqueado TINYINT(1) NOT NULL DEFAULT 0;

ALTER TABLE entregas
  ADD COLUMN pagamento_entregador_status ENUM('pendente', 'pago')
    NOT NULL DEFAULT 'pendente',
  ADD COLUMN pagamento_entregador_metodo ENUM('pix', 'dinheiro') DEFAULT NULL,
  ADD COLUMN pagamento_entregador_pago_em TIMESTAMP NULL DEFAULT NULL;
